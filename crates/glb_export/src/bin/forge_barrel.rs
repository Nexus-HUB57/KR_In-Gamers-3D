//! Forge3D — primeiro asset: barril de combustível enferrujado do CIGKV.
//!
//! Receita procedural determinística (seed fixa, sem aleatoriedade):
//! corpo lathe com nervuras reais, amassados por gaussianas seedadas,
//! tampa com dois bujões, textura baseColor 512x512 pintada por ruído
//! (oliva militar desbotado + ferrugem + stencil KR-57), 1 material PBR,
//! cadeia LOD0..LOD3 via `lod_chain`, export `.glb` via `encode_glb_asset`.
//!
//! Orçamento G100: LOD0 <= 2.000 tris, 1 material, textura 512².
//! Uso: `cargo run -p glb_export --bin forge_barrel -- [--out assets]`

use dag_core::MeshSoA;
use glb_export::{
    decode_glb_multi, encode_glb_asset, fnv1a, lod_chain, optimize_for_gpu, AssetMaterial,
    DEFAULT_LOD_RATIOS,
};
use std::path::PathBuf;
use std::process::exit;

const SEED: u64 = 57;
const SEG: usize = 40;
const HEIGHT: f32 = 0.88;
const TEX: usize = 512;

// ---------------------------------------------------------------------------
// Ruído determinístico (hash inteiro, sem RNG de sistema)
// ---------------------------------------------------------------------------

fn hash2(x: i64, y: i64, seed: u64) -> f64 {
    let mut h = seed ^ 0x9E37_79B9_7F4A_7C15;
    h ^= (x as u64).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    h = h.rotate_left(27);
    h ^= (y as u64).wrapping_mul(0x94D0_49BB_1331_11EB);
    h ^= h >> 31;
    h = h.wrapping_mul(0xFF51_AFD7_ED55_8CCD);
    h ^= h >> 32;
    (h % 100_000) as f64 / 100_000.0
}

fn smooth(t: f64) -> f64 {
    t * t * (3.0 - 2.0 * t)
}

fn value_noise(x: f64, y: f64, seed: u64) -> f64 {
    let (xi, yi) = (x.floor() as i64, y.floor() as i64);
    let (xf, yf) = (x - xi as f64, y - yi as f64);
    let a = hash2(xi, yi, seed);
    let b = hash2(xi + 1, yi, seed);
    let c = hash2(xi, yi + 1, seed);
    let d = hash2(xi + 1, yi + 1, seed);
    let (u, v) = (smooth(xf), smooth(yf));
    a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
}

fn fbm(x: f64, y: f64, seed: u64) -> f64 {
    let mut sum = 0.0;
    let mut amp = 0.5;
    let mut freq = 1.0;
    for o in 0..4 {
        sum += amp * value_noise(x * freq, y * freq, seed + o as u64 * 101);
        amp *= 0.5;
        freq *= 2.03;
    }
    sum // ~0..0.94
}

// ---------------------------------------------------------------------------
// Geometria: lathe com nervuras + amassados + tampa + bujões
// ---------------------------------------------------------------------------

/// Perfil lateral (y, raio) de um tambor de 200 L: bordas (chimes),
/// duas nervuras de reforço e corpo levemente bojudo.
const PROFILE: &[(f32, f32)] = &[
    (0.000, 0.260),
    (0.015, 0.285),
    (0.045, 0.290),
    (0.100, 0.292),
    (0.200, 0.292),
    (0.225, 0.306), // nervura inferior
    (0.250, 0.292),
    (0.350, 0.290),
    (0.450, 0.292),
    (0.550, 0.290),
    (0.630, 0.292),
    (0.655, 0.306), // nervura superior
    (0.680, 0.292),
    (0.780, 0.292),
    (0.835, 0.290),
    (0.855, 0.285),
    (0.880, 0.262),
];

fn dent(angle: f32, y: f32) -> f32 {
    // Amassados determinísticos: gaussianas em (ângulo, altura) seedadas.
    let mut d = 0.0f32;
    for i in 0..5u64 {
        let ca = hash2(i as i64, 7, SEED) as f32 * std::f32::consts::TAU;
        let cy = 0.12 + hash2(i as i64, 13, SEED) as f32 * 0.64;
        let depth = 0.004 + hash2(i as i64, 21, SEED) as f32 * 0.008;
        let mut da = (angle - ca).abs() % std::f32::consts::TAU;
        if da > std::f32::consts::PI {
            da = std::f32::consts::TAU - da;
        }
        let arc = da * 0.29; // distância de arco aproximada (m)
        let dy = y - cy;
        d -= depth * (-(arc * arc + dy * dy) / (2.0 * 0.09 * 0.09)).exp();
    }
    d
}

fn build_barrel() -> MeshSoA {
    let mut positions: Vec<[f32; 3]> = Vec::new();
    let mut uvs: Vec<[f32; 2]> = Vec::new();
    let mut indices: Vec<u32> = Vec::new();

    // Corpo: anéis do perfil, coluna extra na costura UV (u=1).
    let cols = SEG + 1;
    for &(y, r) in PROFILE {
        for i in 0..cols {
            let t = i as f32 / SEG as f32;
            let a = t * std::f32::consts::TAU;
            let rr = r + dent(a, y);
            positions.push([rr * a.cos(), y, rr * a.sin()]);
            // v: topo do corpo em 0.10, base em 0.98 (faixas pintadas casam)
            uvs.push([t, 0.98 - (y / HEIGHT) * 0.88]);
        }
    }
    for ring in 0..PROFILE.len() - 1 {
        for i in 0..SEG {
            let a = (ring * cols + i) as u32;
            let b = a + 1;
            let c = a + cols as u32;
            let d = c + 1;
            indices.extend_from_slice(&[a, c, b, b, c, d]);
        }
    }

    // Tampa rebaixada: anéis concêntricos + centro, UV planar em zona de ruído.
    let lid_rings: &[(f32, f32)] = &[(0.262, 0.880), (0.240, 0.868), (0.120, 0.862)];
    let lid_start = positions.len();
    for &(r, y) in lid_rings {
        for i in 0..cols {
            let a = (i as f32 / SEG as f32) * std::f32::consts::TAU;
            positions.push([r * a.cos(), y, r * a.sin()]);
            uvs.push([0.5 + r * a.cos() * 0.9, 0.5 + r * a.sin() * 0.9]);
        }
    }
    for ring in 0..lid_rings.len() - 1 {
        for i in 0..SEG {
            let a = (lid_start + ring * cols + i) as u32;
            let b = a + 1;
            let c = a + cols as u32;
            let d = c + 1;
            indices.extend_from_slice(&[a, b, c, b, d, c]);
        }
    }
    let lid_center = positions.len() as u32;
    positions.push([0.0, 0.862, 0.0]);
    uvs.push([0.5, 0.5]);
    let last_ring = lid_start + (lid_rings.len() - 1) * cols;
    for i in 0..SEG {
        let a = (last_ring + i) as u32;
        indices.extend_from_slice(&[a, a + 1, lid_center]);
    }

    // Fundo rebaixado: leque simples.
    let bot_center = positions.len() as u32;
    positions.push([0.0, 0.012, 0.0]);
    uvs.push([0.5, 0.5]);
    for i in 0..SEG {
        indices.extend_from_slice(&[(i + 1) as u32, i as u32, bot_center]);
    }

    // Bujões da tampa: dois cilindros curtos (grande e pequeno).
    for &(cx, cz, r, h) in &[(0.17f32, 0.05f32, 0.032f32, 0.022f32), (-0.17, -0.05, 0.020, 0.018)] {
        let base = positions.len();
        let bseg = 12usize;
        for ring in 0..2 {
            let y = 0.862 + ring as f32 * h;
            for i in 0..=bseg {
                let a = (i as f32 / bseg as f32) * std::f32::consts::TAU;
                positions.push([cx + r * a.cos(), y, cz + r * a.sin()]);
                uvs.push([0.85, 0.30]); // mancha de ferrugem sólida
            }
        }
        for i in 0..bseg {
            let a = (base + i) as u32;
            let b = a + 1;
            let c = a + (bseg + 1) as u32;
            let d = c + 1;
            indices.extend_from_slice(&[a, c, b, b, c, d]);
        }
        let center = positions.len() as u32;
        positions.push([cx, 0.862 + h, cz]);
        uvs.push([0.85, 0.30]);
        let top = base + bseg + 1;
        for i in 0..bseg {
            let a = (top + i) as u32;
            indices.extend_from_slice(&[a, a + 1, center]);
        }
    }

    // Normais suaves por acumulação de faces (área ponderada).
    let mut normals = vec![[0.0f32; 3]; positions.len()];
    for tri in indices.chunks_exact(3) {
        let (a, b, c) = (
            positions[tri[0] as usize],
            positions[tri[1] as usize],
            positions[tri[2] as usize],
        );
        let u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        let v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        let n = [
            u[1] * v[2] - u[2] * v[1],
            u[2] * v[0] - u[0] * v[2],
            u[0] * v[1] - u[1] * v[0],
        ];
        for &idx in tri {
            let acc = &mut normals[idx as usize];
            acc[0] += n[0];
            acc[1] += n[1];
            acc[2] += n[2];
        }
    }
    for n in normals.iter_mut() {
        let len = (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt();
        if len > 1e-9 {
            n[0] /= len;
            n[1] /= len;
            n[2] /= len;
        } else {
            *n = [0.0, 1.0, 0.0];
        }
    }
    // Costura UV: normal da última coluna = primeira (sem vinco de luz).
    for ring in 0..PROFILE.len() {
        let first = ring * cols;
        normals[first + SEG] = normals[first];
    }

    MeshSoA {
        positions,
        normals,
        uvs,
        indices,
    }
}

// ---------------------------------------------------------------------------
// Textura baseColor 512²: oliva desbotado, ferrugem, faixas, stencil
// ---------------------------------------------------------------------------

fn lerp3(a: [f64; 3], b: [f64; 3], t: f64) -> [f64; 3] {
    [
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
    ]
}

const GLYPH: &[(&str, [&str; 5])] = &[
    ("K", ["#..#", "#.#.", "##..", "#.#.", "#..#"]),
    ("R", ["##..", "#..#", "##..", "#.#.", "#..#"]),
    ("-", ["....", "....", "###.", "....", "...."]),
    ("5", ["####", "#...", "###.", "...#", "###."]),
    ("7", ["####", "...#", "..#.", ".#..", ".#.."]),
    ("C", [".###", "#...", "#...", "#...", ".###"]),
    ("I", ["###.", ".#..", ".#..", ".#..", "###."]),
    ("G", [".###", "#...", "#.##", "#..#", ".###"]),
    ("V", ["#..#", "#..#", "#..#", ".##.", ".#.."]),
];

fn paint_texture() -> Vec<u8> {
    let mut px = vec![0u8; TEX * TEX * 3];
    let olive = [108.0, 112.0, 78.0];
    let olive_dark = [74.0, 78.0, 54.0];
    let rust = [146.0, 86.0, 48.0];
    let rust_dark = [84.0, 48.0, 30.0];
    let metal = [150.0, 148.0, 140.0];

    for y in 0..TEX {
        let v = y as f64 / TEX as f64; // 0 = topo (convenção glTF)
        for x in 0..TEX {
            let u = x as f64 / TEX as f64;
            // Ruído com wrap horizontal (u periódico) via amostragem em círculo.
            let ang = u * std::f64::consts::TAU;
            let (cx, cy) = (ang.cos() * 2.2 + 4.0, ang.sin() * 2.2 + 4.0);
            let n_big = fbm(cx + v * 1.5, cy + v * 3.0, SEED);
            let n_fine = fbm(u * 48.0, v * 48.0, SEED + 500);
            let streak = fbm(u * 90.0, v * 4.0, SEED + 900);

            let mut col = lerp3(olive_dark, olive, (n_big * 1.6).clamp(0.0, 1.0));
            // Manchas de ferrugem onde o ruído grande passa do limiar.
            let rust_t = ((n_big - 0.52) * 4.0).clamp(0.0, 1.0);
            col = lerp3(col, lerp3(rust_dark, rust, n_fine), rust_t * 0.9);
            // Escorrido vertical de ferrugem.
            let drip = ((streak - 0.58) * 3.0).clamp(0.0, 1.0) * (0.25 + v * 0.75);
            col = lerp3(col, rust_dark, drip * 0.45);
            // Sujeira/lama na base, desbotado no topo.
            if v > 0.82 {
                col = lerp3(col, [52.0, 44.0, 34.0], (v - 0.82) * 3.2);
            }
            if v < 0.14 {
                col = lerp3(col, metal, (0.14 - v) * 1.6);
            }
            // Faixas das nervuras (v casado com o perfil: y 0.225/0.655).
            for rib_y in [0.225f64, 0.655] {
                let rib_v = 0.98 - (rib_y / HEIGHT as f64) * 0.88;
                let d = (v - rib_v).abs();
                if d < 0.012 {
                    col = lerp3(col, rust_dark, 0.55 * (1.0 - d / 0.012));
                }
            }
            // Grão fino.
            let grain = (n_fine - 0.47) * 10.0;
            let i = (y * TEX + x) * 3;
            for c in 0..3 {
                px[i + c] = (((col[c] + grain).clamp(0.0, 255.0) / 6.0).round() * 6.0) as u8;
            }
        }
    }

    // Stencil "KR-57" e "CIGKV" desbotados (tinta clara gasta).
    draw_stencil(&mut px, "KR-57", 56, 196, 7);
    draw_stencil(&mut px, "CIGKV", 56, 252, 5);
    px
}

fn draw_stencil(px: &mut [u8], text: &str, ox: usize, oy: usize, scale: usize) {
    for (gi, ch) in text.chars().enumerate() {
        let Some((_, rows)) = GLYPH.iter().find(|(g, _)| g.chars().next() == Some(ch)) else {
            continue;
        };
        for (ry, row) in rows.iter().enumerate() {
            for (rx, cell) in row.chars().enumerate() {
                if cell != '#' {
                    continue;
                }
                for dy in 0..scale {
                    for dx in 0..scale {
                        let x = ox + (gi * 5 + rx) * scale + dx;
                        let y = oy + ry * scale + dy;
                        if x >= TEX || y >= TEX {
                            continue;
                        }
                        // Tinta gasta: falha determinística por pixel.
                        if hash2(x as i64, y as i64, SEED + 77) < 0.28 {
                            continue;
                        }
                        let i = (y * TEX + x) * 3;
                        px[i] = (px[i] as f64 * 0.25 + 205.0 * 0.75) as u8;
                        px[i + 1] = (px[i + 1] as f64 * 0.25 + 200.0 * 0.75) as u8;
                        px[i + 2] = (px[i + 2] as f64 * 0.25 + 180.0 * 0.75) as u8;
                    }
                }
            }
        }
    }
}

// ---------------------------------------------------------------------------
// PNG mínimo sem dependências: filtro Sub + DEFLATE (Huffman fixo + LZ77)
// ---------------------------------------------------------------------------

fn crc32(bytes: &[u8]) -> u32 {
    let mut crc = 0xFFFF_FFFFu32;
    for &b in bytes {
        crc ^= b as u32;
        for _ in 0..8 {
            crc = if crc & 1 != 0 {
                (crc >> 1) ^ 0xEDB8_8320
            } else {
                crc >> 1
            };
        }
    }
    !crc
}

struct BitWriter {
    out: Vec<u8>,
    acc: u32,
    nbits: u32,
}

impl BitWriter {
    fn new() -> Self {
        Self {
            out: Vec::new(),
            acc: 0,
            nbits: 0,
        }
    }
    fn bits(&mut self, value: u32, count: u32) {
        self.acc |= value << self.nbits;
        self.nbits += count;
        while self.nbits >= 8 {
            self.out.push((self.acc & 0xFF) as u8);
            self.acc >>= 8;
            self.nbits -= 8;
        }
    }
    /// Código Huffman: bits emitidos do mais significativo para o menos.
    fn huff(&mut self, code: u32, count: u32) {
        let rev = code.reverse_bits() >> (32 - count);
        self.bits(rev, count);
    }
    fn finish(mut self) -> Vec<u8> {
        if self.nbits > 0 {
            self.out.push((self.acc & 0xFF) as u8);
        }
        self.out
    }
}

fn fixed_lit_code(sym: u16) -> (u32, u32) {
    match sym {
        0..=143 => (0x30 + sym as u32, 8),
        144..=255 => (0x190 + (sym as u32 - 144), 9),
        256..=279 => (sym as u32 - 256, 7),
        _ => (0xC0 + (sym as u32 - 280), 8),
    }
}

const LEN_BASE: [u16; 29] = [
    3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131,
    163, 195, 227, 258,
];
const LEN_EXTRA: [u32; 29] = [
    0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0,
];
const DIST_BASE: [u16; 30] = [
    1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537,
    2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577,
];
const DIST_EXTRA: [u32; 30] = [
    0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13,
    13,
];

fn deflate_fixed(data: &[u8]) -> Vec<u8> {
    let mut w = BitWriter::new();
    w.bits(1, 1); // BFINAL
    w.bits(0b01, 2); // BTYPE = Huffman fixo

    // LZ77 guloso com tabela hash de 3 bytes + cadeia curta.
    const HASH_SIZE: usize = 1 << 15;
    let mut head = vec![-1i64; HASH_SIZE];
    let mut prev = vec![-1i64; data.len()];
    let hash3 = |i: usize| -> usize {
        let v = (data[i] as u32) << 16 | (data[i + 1] as u32) << 8 | data[i + 2] as u32;
        ((v.wrapping_mul(0x9E37_79B1)) >> 17) as usize & (HASH_SIZE - 1)
    };

    let mut i = 0usize;
    while i < data.len() {
        let mut best_len = 0usize;
        let mut best_dist = 0usize;
        if i + 3 <= data.len() {
            let h = hash3(i);
            let mut cand = head[h];
            let mut tries = 0;
            while cand >= 0 && tries < 32 {
                let c = cand as usize;
                let dist = i - c;
                if dist > 32768 {
                    break;
                }
                let max_len = (data.len() - i).min(258);
                let mut len = 0;
                while len < max_len && data[c + len] == data[i + len] {
                    len += 1;
                }
                if len > best_len {
                    best_len = len;
                    best_dist = dist;
                    if len >= 258 {
                        break;
                    }
                }
                cand = prev[c];
                tries += 1;
            }
        }
        if best_len >= 3 {
            let len = best_len.min(258);
            let mut sym = 28usize;
            for s in 0..29 {
                if s == 28 || (len as u16) < LEN_BASE[s + 1] {
                    sym = s;
                    break;
                }
            }
            let (code, bits) = fixed_lit_code(257 + sym as u16);
            w.huff(code, bits);
            if LEN_EXTRA[sym] > 0 {
                w.bits(len as u32 - LEN_BASE[sym] as u32, LEN_EXTRA[sym]);
            }
            let mut dsym = 29usize;
            for s in 0..30 {
                if s == 29 || (best_dist as u16) < DIST_BASE[s + 1] {
                    dsym = s;
                    break;
                }
            }
            w.huff(dsym as u32, 5);
            if DIST_EXTRA[dsym] > 0 {
                w.bits(best_dist as u32 - DIST_BASE[dsym] as u32, DIST_EXTRA[dsym]);
            }
            // Registra posições cobertas pelo match na tabela.
            let end = i + len;
            while i < end {
                if i + 3 <= data.len() {
                    let h = hash3(i);
                    prev[i] = head[h];
                    head[h] = i as i64;
                }
                i += 1;
            }
        } else {
            let (code, bits) = fixed_lit_code(data[i] as u16);
            w.huff(code, bits);
            if i + 3 <= data.len() {
                let h = hash3(i);
                prev[i] = head[h];
                head[h] = i as i64;
            }
            i += 1;
        }
    }
    let (code, bits) = fixed_lit_code(256);
    w.huff(code, bits);
    w.finish()
}

fn encode_png_rgb(px: &[u8], width: usize, height: usize) -> Vec<u8> {
    // Filtro Sub por linha (bom para ruído suave) + zlib (DEFLATE fixo).
    let stride = width * 3;
    let mut filtered = Vec::with_capacity((stride + 1) * height);
    for y in 0..height {
        filtered.push(1u8); // Sub
        for x in 0..stride {
            let left = if x >= 3 { px[y * stride + x - 3] } else { 0 };
            filtered.push(px[y * stride + x].wrapping_sub(left));
        }
    }
    let mut adler_a = 1u32;
    let mut adler_b = 0u32;
    for &b in &filtered {
        adler_a = (adler_a + b as u32) % 65521;
        adler_b = (adler_b + adler_a) % 65521;
    }
    let mut idat = vec![0x78, 0x9C];
    idat.extend_from_slice(&deflate_fixed(&filtered));
    idat.extend_from_slice(&((adler_b << 16) | adler_a).to_be_bytes());

    let mut png = vec![137, 80, 78, 71, 13, 10, 26, 10];
    let chunk = |png: &mut Vec<u8>, kind: &[u8; 4], data: &[u8]| {
        png.extend_from_slice(&(data.len() as u32).to_be_bytes());
        png.extend_from_slice(kind);
        png.extend_from_slice(data);
        let mut crc_data = kind.to_vec();
        crc_data.extend_from_slice(data);
        png.extend_from_slice(&crc32(&crc_data).to_be_bytes());
    };
    let mut ihdr = Vec::new();
    ihdr.extend_from_slice(&(width as u32).to_be_bytes());
    ihdr.extend_from_slice(&(height as u32).to_be_bytes());
    ihdr.extend_from_slice(&[8, 2, 0, 0, 0]); // 8 bits, RGB
    chunk(&mut png, b"IHDR", &ihdr);
    chunk(&mut png, b"IDAT", &idat);
    chunk(&mut png, b"IEND", &[]);
    png
}

// ---------------------------------------------------------------------------

fn check(cond: bool, label: &str, detail: impl std::fmt::Display) {
    if cond {
        println!("FORGE {label} PASS {detail}");
    } else {
        eprintln!("FORGE {label} FAIL {detail}");
        exit(1);
    }
}

fn forge() -> (Vec<u8>, Vec<u8>, Vec<usize>) {
    let mesh = optimize_for_gpu(&build_barrel());
    let lods = lod_chain(&mesh, "SM_Barril_CIGKV", DEFAULT_LOD_RATIOS, 32).expect("lod_chain");
    let tris: Vec<usize> = lods.iter().map(|l| l.mesh.tri_count()).collect();
    let entries: Vec<(&str, &MeshSoA)> = lods.iter().map(|l| (l.name.as_str(), &l.mesh)).collect();
    let png = encode_png_rgb(&paint_texture(), TEX, TEX);
    let material = AssetMaterial {
        name: "M_Barril_CIGKV",
        base_color_png: &png,
        metallic: 0.35,
        roughness: 0.82,
    };
    let glb = encode_glb_asset(&entries, &material).expect("encode_glb_asset");
    (glb, png, tris)
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let mut out_dir = PathBuf::from("assets");
    if let Some(pos) = args.iter().position(|a| a == "--out") {
        if let Some(v) = args.get(pos + 1) {
            out_dir = PathBuf::from(v);
        }
    }
    std::fs::create_dir_all(&out_dir).expect("criar diretório de saída");

    let (glb, png, tris) = forge();
    let (glb2, _, _) = forge();
    check(glb == glb2, "determinismo", format!("fnv1a {:#018x}", fnv1a(&glb)));
    check(tris[0] <= 2000, "orcamento_tris_lod0", format!("{} tris", tris[0]));
    check(
        tris.windows(2).all(|w| w[1] <= w[0]),
        "lod_monotonico",
        format!("{tris:?}"),
    );

    let (doc, meshes) = decode_glb_multi(&glb).expect("decode round-trip");
    check(meshes.len() == 4, "roundtrip_lods", format!("{} meshes", meshes.len()));
    check(
        meshes[0].1.tri_count() == tris[0],
        "roundtrip_tris",
        format!("{} tris", meshes[0].1.tri_count()),
    );
    check(
        doc["materials"].as_array().map(|a| a.len()) == Some(1),
        "um_material",
        "1 material PBR",
    );
    check(
        doc["images"][0]["mimeType"] == "image/png",
        "textura_embutida",
        format!("PNG {} bytes", png.len()),
    );
    check(
        doc["scenes"][0]["nodes"].as_array().map(|a| a.len()) == Some(1),
        "cena_so_lod0",
        "1 node na cena",
    );
    let (min_p, max_p) = meshes[0].1.bounds().expect("bounds");
    check(
        max_p[1] - min_p[1] <= HEIGHT + 0.01 && min_p[1].abs() < 0.001,
        "pivo_base_altura",
        format!("y {:.3}..{:.3} m", min_p[1], max_p[1]),
    );

    std::fs::write(out_dir.join("SM_Barril_CIGKV.glb"), &glb).expect("escrever .glb");
    std::fs::write(out_dir.join("SM_Barril_CIGKV_basecolor.png"), &png).expect("escrever .png");
    println!(
        "FORGE ASSET SM_Barril_CIGKV.glb {} bytes | tris LOD {:?} | textura {}x{} PNG {} bytes",
        glb.len(),
        tris,
        TEX,
        TEX,
        png.len()
    );
    println!("FORGE ALL PASS");
}
