//! Otimização de malha para o pipeline de GPU (camada 4 do blueprint).
//!
//! Duas implementações sob a mesma API, ambas preservando a geometria exata
//! (apenas reordenam triângulos/vértices):
//!
//! - **feature `meshopt` (default)**: biblioteca eshopt] (MIT) — a mesma
//!   família de rotinas usada por engines de produção e pelo glTF pipeline
//!   oficial: `optimize_vertex_cache` (tipsify/FIFO real de GPU) +
//!   `optimize_vertex_fetch_remap` (compacção por primeira referência).
//! - **fallback puro**: varredura BFS determinística por adjacência de
//!   triângulos + compacção por primeira referência — O(V + E), sem deps.
//!
//! eshopt]: https://github.com/zeux/meshoptimizer

use dag_core::MeshSoA;

/// Otimiza a malha para o cache de vértices da GPU.
pub fn optimize_for_gpu(mesh: &MeshSoA) -> MeshSoA {
    #[cfg(feature = "meshopt")]
    {
        meshopt_impl(mesh)
    }
    #[cfg(not(feature = "meshopt"))]
    {
        pure_fallback(mesh)
    }
}

/// Reordena atributos e índices por um remap antigo→novo.
///
/// `indices` referencia vértices ORIGINAIS (apenas reordenados por
/// triângulo); `remap[old] = new` (vértices não referenciados recebem
/// `u32::MAX` e são descartados — deduplicação de vértices órfãos).
pub(crate) fn remap_mesh(mesh: &MeshSoA, indices: &[u32], remap: &[u32]) -> MeshSoA {
    const UNREFERENCED: u32 = u32::MAX;
    let new_count = remap
        .iter()
        .copied()
        .filter(|&r| r != UNREFERENCED)
        .map(|r| r as usize + 1)
        .max()
        .unwrap_or(0);
    let mut positions = vec![[0.0f32; 3]; new_count];
    let mut normals = vec![[0.0f32; 3]; new_count];
    let mut uvs = vec![[0.0f32; 2]; new_count];
    for (old, &r) in remap.iter().enumerate() {
        if r != UNREFERENCED {
            let new = r as usize;
            positions[new] = mesh.positions[old];
            normals[new] = mesh.normals[old];
            uvs[new] = mesh.uvs[old];
        }
    }
    let indices: Vec<u32> = indices
        .iter()
        .map(|&i| remap[i as usize])
        .collect();
    MeshSoA {
        positions,
        normals,
        uvs,
        indices,
    }
}

// ---------------------------------------------------------------------------
// Integração meshopt (feature default)
// ---------------------------------------------------------------------------

/// Pipeline meshopt para uma malha SoA:
/// 1) `optimize_vertex_cache` reordena triângulos (tipsify/FIFO real de GPU);
/// 2) `optimize_vertex_fetch` reordena cada stream de vértices. A 1ª chamada
///    remapeia `indices` para a ordem canônica de primeira referência; as
///    chamadas seguintes são idempotentes (permutação identidade) e produzem
///    exatamente a mesma ordem — consistente entre streams. Vértices não
///    referenciados são descartados de todos os streams de forma coerente.
#[cfg(feature = "meshopt")]
pub(crate) fn reorder_streams(mesh: &MeshSoA, indices: &[u32]) -> MeshSoA {
    let mut indices = meshopt::optimize::optimize_vertex_cache(indices, mesh.positions.len());
    let positions = meshopt::optimize::optimize_vertex_fetch(&mut indices, &mesh.positions);
    let normals = meshopt::optimize::optimize_vertex_fetch(&mut indices, &mesh.normals);
    let uvs = meshopt::optimize::optimize_vertex_fetch(&mut indices, &mesh.uvs);
    MeshSoA {
        positions,
        normals,
        uvs,
        indices,
    }
}

#[cfg(feature = "meshopt")]
fn meshopt_impl(mesh: &MeshSoA) -> MeshSoA {
    if mesh.indices.is_empty() || mesh.positions.is_empty() {
        return mesh.clone();
    }
    reorder_streams(mesh, &mesh.indices)
}

// ---------------------------------------------------------------------------
// Fallback puro em Rust (determinístico, linear)
// ---------------------------------------------------------------------------

/// Fallback sem a feature `meshopt` — mantido compilado como referência
/// determinística (BFS por adjacência + compacção por primeira referência).
#[allow(dead_code)]
fn pure_fallback(mesh: &MeshSoA) -> MeshSoA {
    use std::collections::VecDeque;

    let tri_count = mesh.indices.len() / 3;
    if tri_count == 0 {
        return mesh.clone();
    }

    // Adjacência vértice -> triângulos
    let mut vert_tris: Vec<Vec<u32>> = vec![Vec::new(); mesh.positions.len()];
    for t in 0..tri_count {
        for k in 0..3 {
            let v = mesh.indices[3 * t + k] as usize;
            vert_tris[v].push(t as u32);
        }
    }

    // Ordem de emissão: BFS a partir do triângulo de menor índice não
    // visitado — aproxima o tipsify com localidade de cache.
    let mut visited = vec![false; tri_count];
    let mut order: Vec<u32> = Vec::with_capacity(tri_count);
    let mut queue: VecDeque<u32> = VecDeque::new();
    for seed in 0..tri_count as u32 {
        if visited[seed as usize] {
            continue;
        }
        visited[seed as usize] = true;
        queue.push_back(seed);
        while let Some(t) = queue.pop_front() {
            order.push(t);
            for k in 0..3 {
                let v = mesh.indices[3 * t as usize + k] as usize;
                for &nb in &vert_tris[v] {
                    if !visited[nb as usize] {
                        visited[nb as usize] = true;
                        queue.push_back(nb);
                    }
                }
            }
        }
    }

    let mut ordered_indices = Vec::with_capacity(mesh.indices.len());
    for &t in &order {
        ordered_indices.extend_from_slice(&mesh.indices[3 * t as usize..3 * t as usize + 3]);
    }

    // Remap por primeira referência (mesma semântica do meshopt).
    let mut remap = vec![u32::MAX; mesh.positions.len()];
    let mut next = 0u32;
    for &i in &ordered_indices {
        if remap[i as usize] == u32::MAX {
            remap[i as usize] = next;
            next += 1;
        }
    }
    remap_mesh(mesh, &ordered_indices, &remap)
}
