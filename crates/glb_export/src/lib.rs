//! # glb_export — Pipeline de I/O glTF 2.0 (.glb) do Forge3D
//!
//! Camada 4 do blueprint (`blueprint/04-pipeline-io-lods.md`):
//!
//! - **encode_glb / encode_glb_multi** — empacota POSITION (VEC3/FLOAT),
//!   NORMAL (VEC3/FLOAT), TEXCOORD_0 (VEC2/FLOAT) e indices
//!   (SCALAR/UNSIGNED_INT) em contêiner binário .glb válido segundo a
//!   especificação glTF 2.0: cabeçalho de 12 bytes, chunk JSON alinhado a
//!   4 bytes (padding 0x20) e chunk BIN alinhado a 4 bytes (padding 0x00).
//! - **decode_glb / decode_glb_multi** — parser de referência para
//!   round-trip bit a bit (usado pelos testes e pelo viewport_wgpu).
//! - **lod_chain** — geração determinística de cadeia LOD0..LOD3 por
//!   *vertex clustering* (Rossignac–Borrel) com grid por razão alvo.
//! - **optimize_for_gpu** — reordenação de triângulos/vértices para cache
//!   de vértices da GPU (meshopt quando a feature está ativa, fallback BFS
//!   determinístico em Rust puro).
//!
//! Todos os arithmetics float usados na LOD são IEEE-754 determinísticos
//! (mesmos bytes em qualquer máquina com o mesmo binário).

use dag_core::{FNV_OFFSET_BASIS, FNV_PRIME, MeshSoA};
use serde_json::{json, Value};

mod gpu_opt;

pub use gpu_opt::optimize_for_gpu;

/// Razões alvo da cadeia LOD padrão (LOD0 base, LOD3 mais agressivo).
pub const DEFAULT_LOD_RATIOS: &[f64] = &[1.0, 0.5, 0.25, 0.12];

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------

fn pad4(buf: &mut Vec<u8>, byte: u8) {
    while buf.len() % 4 != 0 {
        buf.push(byte);
    }
}

fn read_u32_le(bytes: &[u8], offset: usize) -> Result<u32, String> {
    let slice = bytes
        .get(offset..offset + 4)
        .ok_or("leitura fora dos limites no GLB")?;
    Ok(u32::from_le_bytes(slice.try_into().unwrap()))
}

fn read_f32_le(bytes: &[u8], offset: usize) -> Result<f32, String> {
    let slice = bytes
        .get(offset..offset + 4)
        .ok_or("leitura float fora dos limites no GLB")?;
    Ok(f32::from_le_bytes(slice.try_into().unwrap()))
}

/// FNV-1a 64 bits sobre bytes arbitrários (checksums de round-trip).
pub fn fnv1a(bytes: &[u8]) -> u64 {
    let mut hash = FNV_OFFSET_BASIS;
    for &b in bytes {
        hash ^= b as u64;
        hash = hash.wrapping_mul(FNV_PRIME);
    }
    hash
}

/// Malha de benchmark determinística: grade `n x n` no plano XZ (lado 2 m),
/// normais +Y e UVs lineares por célula. `n >= 2`.
pub fn grid_mesh(n: usize) -> MeshSoA {
    assert!(n >= 2, "grid_mesh requer n >= 2");
    let n_f = n as f32;
    let step = 1.0 / (n_f - 1.0);
    let mut positions = Vec::with_capacity(n * n);
    let mut uvs = Vec::with_capacity(n * n);
    for i in 0..n {
        for j in 0..n {
            let x = (i as f32) * step * 2.0 - 1.0;
            let z = (j as f32) * step * 2.0 - 1.0;
            positions.push([x, 0.0, z]);
            uvs.push([(i as f32) * step, (j as f32) * step]);
        }
    }
    let mut indices = Vec::with_capacity((n - 1) * (n - 1) * 6);
    for i in 0..n - 1 {
        for j in 0..n - 1 {
            let a = (i * n + j) as u32;
            let b = ((i + 1) * n + j) as u32;
            let c = ((i + 1) * n + (j + 1)) as u32;
            let d = (i * n + (j + 1)) as u32;
            indices.extend_from_slice(&[a, b, c, a, c, d]);
        }
    }
    MeshSoA {
        normals: vec![[0.0, 1.0, 0.0]; n * n],
        positions,
        uvs,
        indices,
    }
}

// ---------------------------------------------------------------------------
// Cadeia LOD por vertex clustering (Rossignac–Borrel determinístico)
// ---------------------------------------------------------------------------

/// Um nível de detalhe da cadeia.
pub struct LodLevel {
    pub name: String,
    pub ratio: f64,
    pub mesh: MeshSoA,
}

/// Gera a cadeia LOD0..LOD3 a partir da malha base.
///
/// `LOD0` é a própria malha (clone). Cada nível subsequente aplica
/// simplificação real (feature `meshopt`: quadric edge-collapse via
/// `simplify_sloppy`, sempre atinge a razão alvo) ou, sem a feature,
/// *vertex clustering* determinístico (Rossignac–Borrel) com
/// `cells = base_grid * cbrt(ratio)` células por eixo (mínimo 4).
///
/// Determinístico: mesmo input -> mesmo output byte a byte.
pub fn lod_chain(
    base: &MeshSoA,
    base_name: &str,
    ratios: &[f64],
    base_grid: u32,
) -> Result<Vec<LodLevel>, String> {
    if base.positions.is_empty() || base.indices.is_empty() {
        return Err("malha base vazia não gera cadeia LOD".into());
    }
    if base.normals.len() != base.positions.len() || base.uvs.len() != base.positions.len() {
        return Err("positions, normals e uvs devem ter o mesmo tamanho".into());
    }
    let mut out = Vec::with_capacity(ratios.len());
    for (i, &ratio) in ratios.iter().enumerate() {
        let name = format!("{base_name}_LOD{i}");
        let mesh = if i == 0 || ratio >= 1.0 {
            base.clone()
        } else {
            let cells = ((base_grid as f64) * ratio.cbrt()).round().max(4.0) as u32;
            simplify_lod(base, ratio, cells)
        };
        out.push(LodLevel { name, ratio, mesh });
    }
    Ok(out)
}

/// Simplificação de um nível de LOD. Com a feature `meshopt`, usa
/// `simplify_sloppy` (edge-collapse quadric, atinge a razão alvo quando o
/// orçamento de erro permite); o fallback é o vertex clustering determinístico.
///
/// `target_error` do meshopt é **relativo às extensões da malha**
/// (0.05 = 5% de deformação tolerada): LODs intermediários preservam mais
/// detalhe, o último é mais agressivo.
fn simplify_lod(base: &MeshSoA, ratio: f64, cells: u32) -> MeshSoA {
    #[cfg(feature = "meshopt")]
    {
        let base_tris = base.indices.len() / 3;
        let target_tris = ((base_tris as f64) * ratio).round().max(1.0) as usize;
        let target_indices = target_tris * 3;
        let target_error: f32 = if ratio >= 0.4 {
            0.05
        } else if ratio >= 0.2 {
            0.1
        } else {
            0.2
        };
        let simplified = meshopt::simplify::simplify_sloppy_decoder(
            &base.indices,
            &base.positions,
            target_indices,
            target_error,
            None,
        );
        if simplified.len() >= 3 && simplified.len() <= base.indices.len() {
            // Reordenação + compacção de vértices no nível reduzido (streams
            // coerentes via optimize_vertex_fetch idempotente).
            let mesh = crate::gpu_opt::reorder_streams(base, &simplified);
            if mesh.tri_count() > 0 {
                return mesh;
            }
        }
    }
    vertex_cluster(base, cells)
}

fn vertex_cluster(mesh: &MeshSoA, cells: u32) -> MeshSoA {
    let Some((min_p, max_p)) = mesh.bounds() else {
        return mesh.clone();
    };
    let mut cell_size = [0.0f32; 3];
    for i in 0..3 {
        cell_size[i] = ((max_p[i] - min_p[i]) / cells as f32).max(1e-6);
    }
    #[derive(Default)]
    struct Acc {
        pos: [f64; 3],
        norm: [f64; 3],
        uv: [f64; 2],
        count: u64,
    }
    // chave quantizada -> novo índice de célula (BTreeMap: ordem determinística)
    let mut cell_of_vertex: Vec<u32> = vec![0; mesh.positions.len()];
    let mut cells_map: std::collections::BTreeMap<[i64; 3], u32> = std::collections::BTreeMap::new();
    let mut accs: Vec<Acc> = Vec::new();
    for (vi, p) in mesh.positions.iter().enumerate() {
        let mut key = [0i64; 3];
        for i in 0..3 {
            let cell = (((p[i] - min_p[i]) / cell_size[i]).floor() as i64).clamp(0, cells as i64 - 1);
            key[i] = cell;
        }
        let next_id = cells_map.len() as u32;
        let &mut idx = cells_map.entry(key).or_insert(next_id);
        if idx as usize == accs.len() {
            accs.push(Acc::default());
        }
        cell_of_vertex[vi] = idx;
        let acc = &mut accs[idx as usize];
        for i in 0..3 {
            acc.pos[i] += p[i] as f64;
            acc.norm[i] += mesh.normals[vi][i] as f64;
        }
        for i in 0..2 {
            acc.uv[i] += mesh.uvs[vi][i] as f64;
        }
        acc.count += 1;
    }

    let vcount = accs.len();
    let mut positions = Vec::with_capacity(vcount);
    let mut normals = Vec::with_capacity(vcount);
    let mut uvs = Vec::with_capacity(vcount);
    for acc in &accs {
        let c = acc.count.max(1) as f64;
        positions.push([
            (acc.pos[0] / c) as f32,
            (acc.pos[1] / c) as f32,
            (acc.pos[2] / c) as f32,
        ]);
        let nx = (acc.norm[0] / c) as f32;
        let ny = (acc.norm[1] / c) as f32;
        let nz = (acc.norm[2] / c) as f32;
        let len = (nx * nx + ny * ny + nz * nz).sqrt();
        normals.push(if len < 1e-6 {
            [0.0, 1.0, 0.0]
        } else {
            [nx / len, ny / len, nz / len]
        });
        uvs.push([(acc.uv[0] / c) as f32, (acc.uv[1] / c) as f32]);
    }

    let mut indices = Vec::with_capacity(mesh.indices.len());
    for tri in mesh.indices.chunks_exact(3) {
        let a = cell_of_vertex[tri[0] as usize];
        let b = cell_of_vertex[tri[1] as usize];
        let c = cell_of_vertex[tri[2] as usize];
        if a == b || b == c || a == c {
            continue; // degenerado no nível mais grosseiro
        }
        indices.extend_from_slice(&[a, b, c]);
    }

    MeshSoA {
        positions,
        normals,
        uvs,
        indices,
    }
}

// ---------------------------------------------------------------------------
// Encode .glb
// ---------------------------------------------------------------------------

fn push_f32_block(bin: &mut Vec<u8>, values: &[[f32; 3]]) -> (usize, usize) {
    let offset = bin.len();
    for v in values {
        for c in 0..3 {
            bin.extend_from_slice(&v[c].to_le_bytes());
        }
    }
    (offset, bin.len() - offset)
}

fn push_uv_block(bin: &mut Vec<u8>, values: &[[f32; 2]]) -> (usize, usize) {
    let offset = bin.len();
    for v in values {
        for c in 0..2 {
            bin.extend_from_slice(&v[c].to_le_bytes());
        }
    }
    (offset, bin.len() - offset)
}

/// Material PBR metálico-rugosidade com textura baseColor embutida (PNG).
/// Um asset Forge3D = 1 material (orçamento G100: 1 draw call por instância).
pub struct AssetMaterial<'a> {
    pub name: &'a str,
    /// PNG completo (bytes) da textura baseColor, ex.: 512x512.
    pub base_color_png: &'a [u8],
    pub metallic: f32,
    pub roughness: f32,
}

/// Codifica uma única malha em .glb (contêiner binário glTF 2.0).
pub fn encode_glb(mesh: &MeshSoA, name: &str) -> Result<Vec<u8>, String> {
    encode_glb_multi(&[(name, mesh)])
}

/// Codifica um asset completo: malhas (ex.: cadeia LOD0..LOD3) compartilhando
/// 1 material PBR com textura PNG embutida no chunk BIN. Só o primeiro node
/// (LOD0) entra na cena; os demais LODs ficam como meshes nomeadas para o
/// runtime escolher por distância — nunca todos visíveis ao mesmo tempo.
pub fn encode_glb_asset(
    entries: &[(&str, &MeshSoA)],
    material: &AssetMaterial,
) -> Result<Vec<u8>, String> {
    encode_glb_inner(entries, Some(material), false)
}

/// Codifica múltiplas malhas (ex.: cadeia LOD0..LOD3) em um único .glb:
/// um node por malha, um buffer BIN compartilhado e uma accessor por bloco.
pub fn encode_glb_multi(entries: &[(&str, &MeshSoA)]) -> Result<Vec<u8>, String> {
    encode_glb_inner(entries, None, true)
}

fn encode_glb_inner(
    entries: &[(&str, &MeshSoA)],
    material: Option<&AssetMaterial>,
    scene_all_nodes: bool,
) -> Result<Vec<u8>, String> {
    if entries.is_empty() {
        return Err("nenhuma malha para exportar".into());
    }

    let mut buffer_views = Vec::new();
    let mut accessors = Vec::new();
    let mut meshes_json = Vec::new();
    let mut nodes_json = Vec::new();
    let mut bin: Vec<u8> = Vec::new();
    let mut next_accessor = 0usize;

    for (mi, (name, mesh)) in entries.iter().enumerate() {
        let vcount = mesh.positions.len();
        if vcount == 0 || mesh.indices.is_empty() {
            return Err(format!("malha {name} vazia não pode ser exportada"));
        }
        if mesh.normals.len() != vcount || mesh.uvs.len() != vcount {
            return Err(format!(
                "malha {name}: positions, normals e uvs devem ter o mesmo tamanho"
            ));
        }
        for &idx in &mesh.indices {
            if idx as usize >= vcount {
                return Err(format!("malha {name}: índice {idx} fora do intervalo"));
            }
        }

        let mut min_p = [f32::INFINITY; 3];
        let mut max_p = [f32::NEG_INFINITY; 3];
        for p in &mesh.positions {
            for i in 0..3 {
                min_p[i] = min_p[i].min(p[i]);
                max_p[i] = max_p[i].max(p[i]);
            }
        }

        let (pos_off, pos_len) = push_f32_block(&mut bin, &mesh.positions);
        let (norm_off, norm_len) = push_f32_block(&mut bin, &mesh.normals);
        let (uv_off, uv_len) = push_uv_block(&mut bin, &mesh.uvs);
        let idx_offset = bin.len();
        for &idx in &mesh.indices {
            bin.extend_from_slice(&idx.to_le_bytes());
        }
        let idx_len = bin.len() - idx_offset;

        let bv = |offset: usize, length: usize, target: u32| {
            json!({ "buffer": 0, "byteOffset": offset, "byteLength": length, "target": target })
        };
        buffer_views.push(bv(pos_off, pos_len, 34962));
        buffer_views.push(bv(norm_off, norm_len, 34962));
        buffer_views.push(bv(uv_off, uv_len, 34962));
        buffer_views.push(bv(idx_offset, idx_len, 34963));

        // accessors em ordem: POSITION, NORMAL, TEXCOORD_0, indices
        let pos_acc = next_accessor;
        accessors.push(json!({
            "bufferView": buffer_views.len() - 4,
            "componentType": 5126,
            "count": vcount,
            "type": "VEC3",
            "min": min_p,
            "max": max_p
        }));
        accessors.push(json!({
            "bufferView": buffer_views.len() - 3,
            "componentType": 5126,
            "count": vcount,
            "type": "VEC3"
        }));
        accessors.push(json!({
            "bufferView": buffer_views.len() - 2,
            "componentType": 5126,
            "count": vcount,
            "type": "VEC2"
        }));
        accessors.push(json!({
            "bufferView": buffer_views.len() - 1,
            "componentType": 5125,
            "count": mesh.indices.len(),
            "type": "SCALAR"
        }));
        next_accessor += 4;

        let mut primitive = json!({
            "attributes": {
                "POSITION": pos_acc,
                "NORMAL": pos_acc + 1,
                "TEXCOORD_0": pos_acc + 2
            },
            "indices": pos_acc + 3,
            "mode": 4
        });
        if material.is_some() {
            primitive["material"] = json!(0);
        }
        meshes_json.push(json!({
            "name": name,
            "primitives": [primitive]
        }));
        nodes_json.push(json!({ "mesh": mi, "name": name }));
    }

    // Textura embutida: bufferView própria (sem target), alinhada a 4 bytes.
    let mut material_json = Vec::new();
    let mut image_json = Vec::new();
    let mut texture_json = Vec::new();
    let mut sampler_json = Vec::new();
    if let Some(mat) = material {
        if mat.base_color_png.is_empty() {
            return Err("textura baseColor vazia".into());
        }
        pad4(&mut bin, 0x00);
        let img_offset = bin.len();
        bin.extend_from_slice(mat.base_color_png);
        buffer_views.push(json!({
            "buffer": 0,
            "byteOffset": img_offset,
            "byteLength": mat.base_color_png.len()
        }));
        image_json.push(json!({
            "name": mat.name,
            "mimeType": "image/png",
            "bufferView": buffer_views.len() - 1
        }));
        sampler_json.push(json!({
            "magFilter": 9729,
            "minFilter": 9987,
            "wrapS": 10497,
            "wrapT": 10497
        }));
        texture_json.push(json!({ "sampler": 0, "source": 0 }));
        material_json.push(json!({
            "name": mat.name,
            "pbrMetallicRoughness": {
                "baseColorTexture": { "index": 0 },
                "metallicFactor": mat.metallic,
                "roughnessFactor": mat.roughness
            }
        }));
    }

    pad4(&mut bin, 0x00);

    let scene_nodes: Vec<usize> = if scene_all_nodes {
        (0..entries.len()).collect()
    } else {
        vec![0]
    };
    let mut gltf = json!({
        "asset": { "version": "2.0", "generator": "forge3d-glb-export" },
        "scene": 0,
        "scenes": [{ "nodes": scene_nodes }],
        "nodes": nodes_json,
        "meshes": meshes_json,
        "buffers": [{ "byteLength": bin.len() }],
        "bufferViews": buffer_views,
        "accessors": accessors
    });
    if material.is_some() {
        gltf["materials"] = json!(material_json);
        gltf["images"] = json!(image_json);
        gltf["textures"] = json!(texture_json);
        gltf["samplers"] = json!(sampler_json);
    }

    let mut json_bytes = serde_json::to_vec(&gltf).map_err(|e| e.to_string())?;
    pad4(&mut json_bytes, 0x20);

    let total_len = 12 + 8 + json_bytes.len() + 8 + bin.len();
    let mut out = Vec::with_capacity(total_len);
    out.extend_from_slice(&0x46546C67u32.to_le_bytes()); // "glTF"
    out.extend_from_slice(&2u32.to_le_bytes()); // versão 2
    out.extend_from_slice(&(total_len as u32).to_le_bytes());

    out.extend_from_slice(&(json_bytes.len() as u32).to_le_bytes());
    out.extend_from_slice(&0x4E4F534Au32.to_le_bytes()); // "JSON"
    out.extend_from_slice(&json_bytes);

    out.extend_from_slice(&(bin.len() as u32).to_le_bytes());
    out.extend_from_slice(&0x004E4942u32.to_le_bytes()); // "BIN\0"
    out.extend_from_slice(&bin);
    Ok(out)
}

// ---------------------------------------------------------------------------
// Decode .glb
// ---------------------------------------------------------------------------

fn accessor_slice<'a>(
    doc: &Value,
    bin: &'a [u8],
    acc_idx: usize,
) -> Result<(&'a [u8], usize), String> {
    let acc = doc["accessors"]
        .get(acc_idx)
        .ok_or("accessor ausente no GLB")?;
    let bv_idx = acc["bufferView"].as_u64().ok_or("bufferView inválido")? as usize;
    let count = acc["count"].as_u64().ok_or("count inválido")? as usize;
    let bv = doc["bufferViews"]
        .get(bv_idx)
        .ok_or("bufferView ausente no GLB")?;
    let offset = bv["byteOffset"].as_u64().unwrap_or(0) as usize;
    let length = bv["byteLength"].as_u64().ok_or("byteLength inválido")? as usize;
    let slice = bin
        .get(offset..offset + length)
        .ok_or("bufferView fora do chunk BIN")?;
    Ok((slice, count))
}

fn read_mesh_by_index(doc: &Value, bin: &[u8], mesh_idx: usize) -> Result<(String, MeshSoA), String> {
    let mesh = doc["meshes"]
        .get(mesh_idx)
        .ok_or("mesh ausente no GLB")?;
    let name = mesh["name"].as_str().unwrap_or("mesh").to_string();
    let prim = mesh["primitives"]
        .get(0)
        .ok_or("primitive ausente no GLB")?;
    let attrs = &prim["attributes"];
    let pos_id = attrs["POSITION"].as_u64().ok_or("POSITION ausente")? as usize;
    let norm_id = attrs["NORMAL"].as_u64().ok_or("NORMAL ausente")? as usize;
    let uv_id = attrs["TEXCOORD_0"].as_u64().ok_or("TEXCOORD_0 ausente")? as usize;
    let idx_id = prim["indices"].as_u64().ok_or("indices ausente")? as usize;

    let (pos_bytes, vcount) = accessor_slice(doc, bin, pos_id)?;
    let (norm_bytes, _) = accessor_slice(doc, bin, norm_id)?;
    let (uv_bytes, _) = accessor_slice(doc, bin, uv_id)?;
    let (idx_bytes, icount) = accessor_slice(doc, bin, idx_id)?;

    let mut positions = Vec::with_capacity(vcount);
    let mut normals = Vec::with_capacity(vcount);
    let mut uvs = Vec::with_capacity(vcount);
    for i in 0..vcount {
        positions.push([
            read_f32_le(pos_bytes, i * 12)?,
            read_f32_le(pos_bytes, i * 12 + 4)?,
            read_f32_le(pos_bytes, i * 12 + 8)?,
        ]);
        normals.push([
            read_f32_le(norm_bytes, i * 12)?,
            read_f32_le(norm_bytes, i * 12 + 4)?,
            read_f32_le(norm_bytes, i * 12 + 8)?,
        ]);
        uvs.push([
            read_f32_le(uv_bytes, i * 8)?,
            read_f32_le(uv_bytes, i * 8 + 4)?,
        ]);
    }
    let mut indices = Vec::with_capacity(icount);
    for i in 0..icount {
        indices.push(read_u32_le(idx_bytes, i * 4)?);
    }
    Ok((
        name,
        MeshSoA {
            positions,
            normals,
            uvs,
            indices,
        },
    ))
}

fn split_glb_chunks(glb: &[u8]) -> Result<(Value, &[u8]), String> {
    if read_u32_le(glb, 0)? != 0x46546C67 {
        return Err("magic glTF inválido".into());
    }
    if read_u32_le(glb, 4)? != 2 {
        return Err("versão glTF deve ser 2".into());
    }
    if read_u32_le(glb, 8)? as usize != glb.len() {
        return Err("tamanho total divergente".into());
    }
    let json_len = read_u32_le(glb, 12)? as usize;
    if json_len % 4 != 0 || read_u32_le(glb, 16)? != 0x4E4F534A {
        return Err("chunk JSON inválido ou desalinhado".into());
    }
    let json_slice = glb.get(20..20 + json_len).ok_or("chunk JSON truncado")?;
    let doc: Value = serde_json::from_slice(json_slice).map_err(|e| e.to_string())?;
    let bin_hdr = 20 + json_len;
    let bin_len = read_u32_le(glb, bin_hdr)? as usize;
    if bin_len % 4 != 0 || read_u32_le(glb, bin_hdr + 4)? != 0x004E4942 {
        return Err("chunk BIN inválido ou desalinhado".into());
    }
    let bin = glb
        .get(bin_hdr + 8..bin_hdr + 8 + bin_len)
        .ok_or("chunk BIN truncado")?;
    Ok((doc, bin))
}

/// Decodifica o primeiro mesh do .glb (contrato do viewport e dos testes de
/// round-trip). Retorna o documento JSON completo + a malha reconstruída.
pub fn decode_glb(glb: &[u8]) -> Result<(Value, MeshSoA), String> {
    let (doc, bin) = split_glb_chunks(glb)?;
    let (_, mesh) = read_mesh_by_index(&doc, bin, 0)?;
    Ok((doc, mesh))
}

/// Decodifica todos os meshes do .glb (cadeia LOD) na ordem dos nodes.
pub fn decode_glb_multi(glb: &[u8]) -> Result<(Value, Vec<(String, MeshSoA)>), String> {
    let (doc, bin) = split_glb_chunks(glb)?;
    let mesh_count = doc["meshes"].as_array().map(|a| a.len()).unwrap_or(0);
    if mesh_count == 0 {
        return Err("GLB sem meshes".into());
    }
    let mut out = Vec::with_capacity(mesh_count);
    for mi in 0..mesh_count {
        out.push(read_mesh_by_index(&doc, bin, mi)?);
    }
    Ok((doc, out))
}
