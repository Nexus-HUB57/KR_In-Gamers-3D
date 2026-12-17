//! Forge3D — segundo ciclo: tanque e Hummer velhos/apodrecidos do CIGKV.
//!
//! Receita procedural determinística (seed fixa, sem aleatoriedade), caminho
//! nativo dag_core -> glb_export: caixas chanfradas/frustums/cilindros com
//! sombreamento flat, atlas baseColor 512² pintado por ruído (oliva militar
//! desbotado, ferrugem, borracha gasta, vidro quebrado, metal exposto,
//! stencil KR), 1 material PBR por asset, cadeia LOD0..LOD3, `.glb` via
//! `encode_glb_asset`. Escala real, pivô na base (y=0), frente = +Z.
//!
//! Orçamento G100 declarado: LOD0 <= 2.000 tris por veículo (mesmo teto
//! hero provado no barril), 1 material, textura 512². Veículo é carcaça
//! estática de cenário: 1 draw call por placement.
//! Uso: `cargo run -p glb_export --bin forge_vehicles -- [--out assets]`

use dag_core::MeshSoA;
use glb_export::{
    decode_glb_multi, encode_glb_asset, fnv1a, lod_chain, optimize_for_gpu, AssetMaterial,
    DEFAULT_LOD_RATIOS,
};
use std::path::PathBuf;
use std::process::exit;

const SEED: u64 = 57;
const TEX: usize = 512;

// Zonas do atlas (u0,v0,u1,v1), v=0 no topo (convenção glTF).
const Z_BODY: [f32; 4] = [0.02, 0.02, 0.48, 0.48]; // oliva enferrujado
const Z_DARK: [f32; 4] = [0.52, 0.02, 0.98, 0.30]; // ferrugem escura / esteiras
const Z_RUBBER: [f32; 4] = [0.52, 0.34, 0.74, 0.58]; // borracha gasta
const Z_GLASS: [f32; 4] = [0.78, 0.34, 0.98, 0.58]; // vidro quebrado
const Z_METAL: [f32; 4] = [0.02, 0.52, 0.48, 0.78]; // metal exposto / cano
const Z_CANVAS: [f32; 4] = [0.52, 0.62, 0.98, 0.98]; // lona / poeira
const Z_MUD: [f32; 4] = [0.02, 0.82, 0.48, 0.98]; // lama seca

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
    sum
}

// ---------------------------------------------------------------------------
// Builder flat-shaded: quad / caixa / frustum / cilindro / cunha
// ---------------------------------------------------------------------------

struct Builder {
    positions: Vec<[f32; 3]>,
    normals: Vec<[f32; 3]>,
    uvs: Vec<[f32; 2]>,
    indices: Vec<u32>,
}

impl Builder {
    fn new() -> Self {
        Self { positions: vec![], normals: vec![], uvs: vec![], indices: vec![] }
    }

    fn quad(&mut self, p: [[f32; 3]; 4], zone: [f32; 4]) {
        let u = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]];
        let v = [p[3][0] - p[0][0], p[3][1] - p[0][1], p[3][2] - p[0][2]];
        let mut n = [
            u[1] * v[2] - u[2] * v[1],
            u[2] * v[0] - u[0] * v[2],
            u[0] * v[1] - u[1] * v[0],
        ];
        let len = (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt().max(1e-9);
        n = [n[0] / len, n[1] / len, n[2] / len];
        let base = self.positions.len() as u32;
        let uv = [
            [zone[0], zone[3]],
            [zone[2], zone[3]],
            [zone[2], zone[1]],
            [zone[0], zone[1]],
        ];
        for i in 0..4 {
            self.positions.push(p[i]);
            self.normals.push(n);
            self.uvs.push(uv[i]);
        }
        self.indices.extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
    }

    fn tri(&mut self, p: [[f32; 3]; 3], zone: [f32; 4]) {
        let u = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]];
        let v = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
        let mut n = [u[1]*v[2]-u[2]*v[1], u[2]*v[0]-u[0]*v[2], u[0]*v[1]-u[1]*v[0]];
        let len = (n[0]*n[0]+n[1]*n[1]+n[2]*n[2]).sqrt().max(1e-9);
        n = [n[0]/len, n[1]/len, n[2]/len];
        let base = self.positions.len() as u32;
        let c=[(zone[0]+zone[2])/2.0,(zone[1]+zone[3])/2.0]; let uv=[c,c,c];
        for i in 0..3 { self.positions.push(p[i]); self.normals.push(n); self.uvs.push(uv[i]); }
        self.indices.extend_from_slice(&[base, base+1, base+2]);
    }

    /// Caixa alinhada: centro (cx,cy,cz), tamanhos (sx,sy,sz).
    fn box3(&mut self, c: [f32; 3], s: [f32; 3], zone: [f32; 4]) {
        self.frustum(c, s, s, zone);
    }

    /// Caixa com topo menor (torre, cabine): base s_bot, topo s_top.
    fn frustum(&mut self, c: [f32; 3], s_bot: [f32; 3], s_top: [f32; 3], zone: [f32; 4]) {
        let (y0, y1) = (c[1] - s_bot[1] / 2.0, c[1] + s_bot[1] / 2.0);
        let b = |dx: f32, dz: f32| [c[0] + dx * s_bot[0] / 2.0, y0, c[2] + dz * s_bot[2] / 2.0];
        let t = |dx: f32, dz: f32| [c[0] + dx * s_top[0] / 2.0, y1, c[2] + dz * s_top[2] / 2.0];
        // frente +Z, trás -Z, direita +X, esquerda -X, topo, fundo
        self.quad([b(-1., 1.), b(1., 1.), t(1., 1.), t(-1., 1.)], zone);
        self.quad([b(1., -1.), b(-1., -1.), t(-1., -1.), t(1., -1.)], zone);
        self.quad([b(1., 1.), b(1., -1.), t(1., -1.), t(1., 1.)], zone);
        self.quad([b(-1., -1.), b(-1., 1.), t(-1., 1.), t(-1., -1.)], zone);
        self.quad([t(-1., 1.), t(1., 1.), t(1., -1.), t(-1., -1.)], zone);
        self.quad([b(-1., -1.), b(1., -1.), b(1., 1.), b(-1., 1.)], zone);
    }

    /// Cunha: caixa cuja frente (+Z) desce em rampa (glacis, capô).
    /// y_front é a altura da aresta frontal superior.
    fn wedge(&mut self, c: [f32; 3], s: [f32; 3], y_front: f32, zone: [f32; 4]) {
        let (x0, x1) = (c[0] - s[0] / 2.0, c[0] + s[0] / 2.0);
        let (y0, y1) = (c[1] - s[1] / 2.0, c[1] + s[1] / 2.0);
        let (z0, z1) = (c[2] - s[2] / 2.0, c[2] + s[2] / 2.0);
        // rampa frontal, topo, trás, laterais, fundo
        self.quad([[x0, y_front, z1], [x1, y_front, z1], [x1, y1, z0], [x0, y1, z0]], zone);
        self.quad([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], zone);
        self.quad(
            [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y_front, z1]],
            zone,
        );
        self.quad(
            [[x0, y0, z0], [x0, y0, z1], [x0, y_front, z1], [x0, y1, z0]],
            zone,
        );
        self.quad([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], zone);
        self.quad([[x0, y0, z1], [x1, y0, z1], [x1, y_front, z1], [x0, y_front, z1]], zone);
    }

    /// Cilindro eixo X (rodas) ou Z (cano): centro, raio, comprimento.
    fn cyl(&mut self, c: [f32; 3], r: f32, len: f32, axis_x: bool, zone: [f32; 4]) {
        let seg = 10usize;
        let pt = |side: f32, a: f32| -> [f32; 3] {
            if axis_x {
                [c[0] + side * len / 2.0, c[1] + r * a.sin(), c[2] + r * a.cos()]
            } else {
                [c[0] + r * a.cos(), c[1] + r * a.sin(), c[2] + side * len / 2.0]
            }
        };
        for i in 0..seg {
            let a0 = i as f32 / seg as f32 * std::f32::consts::TAU;
            let a1 = (i + 1) as f32 / seg as f32 * std::f32::consts::TAU;
            if axis_x {
                self.quad([pt(-1., a0), pt(-1., a1), pt(1., a1), pt(1., a0)], zone);
            } else {
                self.quad([pt(1., a0), pt(1., a1), pt(-1., a1), pt(-1., a0)], zone);
            }
        }
        // tampas (leque via quads degenerados em triângulos do quad)
        for side in [-1.0f32, 1.0] {
            for i in 0..seg {
                let a0 = i as f32 / seg as f32 * std::f32::consts::TAU;
                let a1 = (i + 1) as f32 / seg as f32 * std::f32::consts::TAU;
                if side > 0.0 {
                    self.tri([c_side(c, len, axis_x, side), pt(side, a1), pt(side, a0)], zone);
                } else {
                    self.tri([c_side(c, len, axis_x, side), pt(side, a0), pt(side, a1)], zone);
                }
            }
        }
    }

    fn build(self) -> MeshSoA {
        MeshSoA {
            positions: self.positions,
            normals: self.normals,
            uvs: self.uvs,
            indices: self.indices,
        }
    }
}

fn c_side(c: [f32; 3], len: f32, axis_x: bool, side: f32) -> [f32; 3] {
    if axis_x {
        [c[0] + side * len / 2.0, c[1], c[2]]
    } else {
        [c[0], c[1], c[2] + side * len / 2.0]
    }
}

// ---------------------------------------------------------------------------
// Tanque velho (carcaça de campo de instrução): ~7,6 m casco, 3,3 m largura,
// 2,45 m altura, cano 4,2 m. Esteiras caídas, torre enferrujada.
// ---------------------------------------------------------------------------

fn build_tank() -> MeshSoA {
    let mut b = Builder::new();
    // Esteiras (caixas escuras) + rodas de apoio visíveis
    for sx in [-1.32f32, 1.32] {
        b.box3([sx, 0.52, 0.0], [0.62, 1.04, 7.3], Z_DARK);
        b.box3([sx, 0.98, 0.0], [0.66, 0.14, 7.4], Z_MUD); // saia de lama
        for i in 0..6 {
            let z = -2.9 + i as f32 * 1.16;
            b.cyl([sx + sx.signum() * 0.30, 0.46, z], 0.40, 0.10, true, Z_METAL);
            b.cyl([sx + sx.signum() * 0.36, 0.46, z], 0.16, 0.06, true, Z_DARK);
        }
        // roda motriz/traseira e tensora/frente maiores
        b.cyl([sx + sx.signum() * 0.30, 0.58, -3.35], 0.46, 0.10, true, Z_DARK);
        b.cyl([sx + sx.signum() * 0.30, 0.58, 3.35], 0.46, 0.10, true, Z_DARK);
    }
    // Casco inferior + glacis frontal em rampa + convés
    b.box3([0.0, 0.95, -0.2], [2.5, 0.75, 6.9], Z_BODY);
    b.wedge([0.0, 1.28, 2.95], [2.5, 0.72, 1.7], 0.92, Z_BODY);
    b.box3([0.0, 1.42, -0.55], [2.6, 0.28, 5.6], Z_BODY);
    // para-lamas sobre esteiras com caixas de arrumação apodrecidas
    for sx in [-1.32f32, 1.32] {
        b.box3([sx, 1.22, 0.0], [0.72, 0.10, 7.2], Z_BODY);
        b.box3([sx, 1.42, -2.5], [0.6, 0.32, 1.5], Z_CANVAS);
        b.box3([sx, 1.40, 1.9], [0.6, 0.28, 1.1], Z_DARK);
    }
    // grade do motor traseira + escapamento
    b.box3([0.0, 1.58, -3.15], [2.0, 0.10, 1.1], Z_DARK);
    b.cyl([-0.95, 1.30, -3.55], 0.11, 0.7, false, Z_DARK);
    // Torre (frustum) levemente girada não é possível sem rotação: reta,
    // com cesto traseiro, escotilhas e mantlet.
    b.frustum([0.0, 1.98, -0.15], [2.15, 0.85, 3.1], [1.75, 0.85, 2.6], Z_BODY);
    b.box3([0.0, 1.92, -1.95], [1.7, 0.55, 0.65], Z_CANVAS); // cesto/lona
    b.box3([0.0, 2.02, 1.42], [0.85, 0.62, 0.42], Z_DARK); // mantlet
    b.box3([-0.48, 2.44, -0.55], [0.72, 0.08, 0.72], Z_BODY);
    b.box3([0.45, 2.44, -0.35], [0.6, 0.08, 0.6], Z_DARK);
    b.box3([0.0, 2.50, 0.55], [0.5, 0.14, 0.7], Z_DARK); // mira/optics quebrada
    // Cano longo com extrator e freio de boca, leve caimento de carcaça
    b.cyl([0.0, 2.04, 3.55], 0.105, 4.3, false, Z_METAL);
    b.cyl([0.0, 2.04, 4.35], 0.16, 0.85, false, Z_BODY);
    b.cyl([0.0, 2.04, 5.78], 0.15, 0.42, false, Z_DARK);
    // farol quebrado + cabo de reboque frontal
    b.box3([-0.85, 1.52, 3.62], [0.34, 0.26, 0.18], Z_GLASS);
    b.box3([0.0, 0.98, 3.86], [1.7, 0.09, 0.09], Z_DARK);
    b.build()
}

// ---------------------------------------------------------------------------
// Hummer velho: 4,6 m, 2,2 m largura, 1,85 m altura. Capô em rampa, cabine
// com vidros quebrados, caçamba com lona rasgada, pneus murchos (centro baixo).
// ---------------------------------------------------------------------------

fn build_hummer() -> MeshSoA {
    let mut b = Builder::new();
    // Rodas murchas: centro a 0,42 m, raio 0,47 (achatadas no chão)
    for (wx, wz) in [(-0.98f32, 1.55f32), (0.98, 1.55), (-0.98, -1.55), (0.98, -1.55)] {
        b.cyl([wx, 0.42, wz], 0.47, 0.34, true, Z_RUBBER);
        b.cyl([wx + wx.signum() * 0.16, 0.42, wz], 0.24, 0.06, true, Z_METAL);
        b.cyl([wx + wx.signum() * 0.20, 0.42, wz], 0.09, 0.05, true, Z_DARK);
    }
    // Chassi / assoalho alto típico Humvee
    b.box3([0.0, 0.62, 0.0], [2.05, 0.42, 4.55], Z_DARK);
    // Capô em rampa + para-lamas dianteiros
    b.wedge([0.0, 1.06, 1.62], [2.1, 0.55, 1.55], 0.94, Z_BODY);
    for sx in [-0.98f32, 0.98] {
        b.box3([sx, 1.02, 1.55], [0.44, 0.34, 1.35], Z_BODY);
        b.box3([sx, 1.02, -1.55], [0.44, 0.34, 1.35], Z_BODY);
    }
    // Grade frontal + faróis (um quebrado) + para-choque torto
    b.box3([0.0, 0.92, 2.34], [1.55, 0.5, 0.12], Z_DARK);
    b.box3([-0.72, 1.02, 2.40], [0.34, 0.3, 0.08], Z_GLASS);
    b.box3([0.72, 1.02, 2.40], [0.34, 0.3, 0.08], Z_DARK);
    b.box3([0.0, 0.52, 2.42], [2.15, 0.24, 0.16], Z_METAL);
    // Cabine: base + teto + pilares via vidros laterais/frontal
    b.box3([0.0, 1.10, 0.28], [2.1, 0.62, 1.75], Z_BODY); // portas
    b.box3([0.0, 1.80, 0.28], [2.06, 0.12, 1.8], Z_BODY); // teto
    b.wedge([0.0, 1.58, 1.02], [1.92, 0.44, 0.42], 1.40, Z_GLASS); // para-brisa
    for sx in [-1.04f32, 1.04] {
        b.box3([sx, 1.58, 0.62], [0.06, 0.42, 0.62], Z_GLASS); // vidro dianteiro
        b.box3([sx, 1.58, -0.18], [0.06, 0.42, 0.58], Z_DARK); // vidro traseiro quebrado
        b.box3([sx + sx.signum() * 0.10, 1.52, 1.12], [0.07, 0.34, 0.20], Z_DARK); // espelho
        b.box3([sx, 0.78, 0.28], [0.08, 0.10, 1.5], Z_METAL); // estribo
    }
    b.box3([0.0, 1.58, -0.62], [1.9, 0.44, 0.08], Z_BODY); // parede traseira cabine
    // Caçamba com laterais baixas + lona rasgada (caixa de lona afundada)
    b.box3([0.0, 0.98, -1.62], [2.05, 0.18, 1.55], Z_BODY);
    for sx in [-1.0f32, 1.0] {
        b.box3([sx, 1.28, -1.62], [0.10, 0.62, 1.55], Z_BODY);
    }
    b.box3([0.0, 1.28, -2.36], [2.05, 0.62, 0.10], Z_BODY); // tampa traseira
    b.frustum([0.0, 1.38, -1.62], [1.85, 0.42, 1.4], [1.55, 0.42, 1.15], Z_CANVAS);
    // estepe na traseira + galão enferrujado na lateral
    b.cyl([0.55, 1.05, -2.52], 0.44, 0.28, false, Z_RUBBER);
    b.box3([-1.12, 1.05, -0.95], [0.16, 0.5, 0.36], Z_DARK);
    // escapamento lateral
    b.cyl([0.95, 0.45, -1.9], 0.07, 1.1, false, Z_DARK);
    b.build()
}

// ---------------------------------------------------------------------------
// Atlas baseColor 512² por zonas: ruído + ferrugem + stencil KR
// ---------------------------------------------------------------------------

fn lerp3(a: [f64; 3], b: [f64; 3], t: f64) -> [f64; 3] {
    [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
}

fn zone_at(u: f64, v: f64) -> usize {
    let zones = [Z_BODY, Z_DARK, Z_RUBBER, Z_GLASS, Z_METAL, Z_CANVAS, Z_MUD];
    for (i, z) in zones.iter().enumerate() {
        if u >= z[0] as f64 && u <= z[2] as f64 && v >= z[1] as f64 && v <= z[3] as f64 {
            return i;
        }
    }
    0
}

fn paint_texture() -> Vec<u8> {
    let mut px = vec![0u8; TEX * TEX * 3];
    let olive = [104.0, 108.0, 74.0];
    let olive_dark = [70.0, 74.0, 50.0];
    let rust = [150.0, 88.0, 48.0];
    let rust_dark = [80.0, 46.0, 28.0];
    for y in 0..TEX {
        let v = y as f64 / TEX as f64;
        for x in 0..TEX {
            let u = x as f64 / TEX as f64;
            let n_big = fbm(u * 9.0, v * 9.0, SEED);
            let n_fine = fbm(u * 64.0, v * 64.0, SEED + 500);
            let streak = fbm(u * 120.0, v * 6.0, SEED + 900);
            let mut col = match zone_at(u, v) {
                0 => {
                    let mut c = lerp3(olive_dark, olive, (n_big * 1.7).clamp(0.0, 1.0));
                    let rust_t = ((n_big - 0.50) * 4.2).clamp(0.0, 1.0);
                    c = lerp3(c, lerp3(rust_dark, rust, n_fine), rust_t * 0.92);
                    let drip = ((streak - 0.56) * 3.0).clamp(0.0, 1.0);
                    lerp3(c, rust_dark, drip * 0.4)
                }
                1 => lerp3([38.0, 34.0, 30.0], lerp3(rust_dark, rust, n_fine), (n_big * 1.4).clamp(0.0, 1.0)),
                2 => {
                    let tread = ((u * 220.0).sin() * 0.5 + 0.5) * 14.0;
                    let g = 26.0 + n_fine * 26.0 + tread;
                    [g, g * 0.97, g * 0.92]
                }
                3 => {
                    // vidro quebrado: base azulada escura + trincas claras
                    let crack = if (fbm(u * 90.0, v * 90.0, SEED + 31) - 0.5).abs() < 0.012 {
                        0.75
                    } else {
                        0.0
                    };
                    lerp3([52.0, 68.0, 74.0], [196.0, 214.0, 218.0], crack + n_fine * 0.12)
                }
                4 => {
                    let mut c = lerp3([96.0, 94.0, 88.0], [150.0, 146.0, 136.0], n_fine);
                    let rust_t = ((n_big - 0.55) * 4.0).clamp(0.0, 1.0);
                    c = lerp3(c, rust, rust_t * 0.8);
                    c
                }
                5 => {
                    let weave = ((u * 300.0).sin() * (v * 300.0).sin()) * 7.0;
                    let mut c = lerp3([92.0, 94.0, 66.0], [128.0, 126.0, 92.0], n_big);
                    c = lerp3(c, rust_dark, ((n_big - 0.58) * 3.4).clamp(0.0, 1.0) * 0.55);
                    [c[0] + weave, c[1] + weave, c[2] + weave]
                }
                _ => lerp3([62.0, 50.0, 36.0], [104.0, 86.0, 58.0], n_big),
            };
            let grain = (n_fine - 0.47) * 10.0;
            let i = (y * TEX + x) * 3;
            for c in 0..3 {
                col[c] = (col[c] + grain).clamp(0.0, 255.0);
                px[i + c] = ((col[c] / 6.0).round() * 6.0) as u8;
            }
        }
    }
    draw_stencil(&mut px, "KR-57", 40, 120, 6);
    px
}

const GLYPH: &[(&str, [&str; 5])] = &[
    ("K", ["#..#", "#.#.", "##..", "#.#.", "#..#"]),
    ("R", ["##..", "#..#", "##..", "#.#.", "#..#"]),
    ("-", ["....", "....", "###.", "....", "...."]),
    ("5", ["####", "#...", "###.", "...#", "###."]),
    ("7", ["####", "...#", "..#.", ".#..", ".#.."]),
];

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
                        if x >= TEX || y >= TEX || hash2(x as i64, y as i64, SEED + 77) < 0.55 {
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

// PNG mínimo (mesmo caminho do forge_barrel: Sub + DEFLATE Huffman fixo)
fn crc32(bytes: &[u8]) -> u32 {
    let mut crc = 0xFFFF_FFFFu32;
    for &b in bytes {
        crc ^= b as u32;
        for _ in 0..8 {
            crc = if crc & 1 != 0 { (crc >> 1) ^ 0xEDB8_8320 } else { crc >> 1 };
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
        Self { out: Vec::new(), acc: 0, nbits: 0 }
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
    fn huff(&mut self, code: u32, count: u32) {
        self.bits(code.reverse_bits() >> (32 - count), count);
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
    w.bits(1, 1);
    w.bits(0b01, 2);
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
            let mut cand = head[hash3(i)];
            let mut tries = 0;
            while cand >= 0 && tries < 32 {
                let c = cand as usize;
                if i - c > 32768 {
                    break;
                }
                let max_len = (data.len() - i).min(258);
                let mut len = 0;
                while len < max_len && data[c + len] == data[i + len] {
                    len += 1;
                }
                if len > best_len {
                    best_len = len;
                    best_dist = i - c;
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
    let stride = width * 3;
    let mut filtered = Vec::with_capacity((stride + 1) * height);
    for y in 0..height {
        filtered.push(1u8);
        for x in 0..stride {
            let left = if x >= 3 { px[y * stride + x - 3] } else { 0 };
            filtered.push(px[y * stride + x].wrapping_sub(left));
        }
    }
    let (mut a, mut b) = (1u32, 0u32);
    for &byte in &filtered {
        a = (a + byte as u32) % 65521;
        b = (b + a) % 65521;
    }
    let mut idat = vec![0x78, 0x9C];
    idat.extend_from_slice(&deflate_fixed(&filtered));
    idat.extend_from_slice(&((b << 16) | a).to_be_bytes());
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
    ihdr.extend_from_slice(&[8, 2, 0, 0, 0]);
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

fn forge(name: &str, mesh: MeshSoA, png: &[u8]) -> (Vec<u8>, Vec<usize>) {
    let mesh = optimize_for_gpu(&mesh);
    let lods = lod_chain(&mesh, name, DEFAULT_LOD_RATIOS, 32).expect("lod_chain");
    let tris: Vec<usize> = lods.iter().map(|l| l.mesh.tri_count()).collect();
    let entries: Vec<(&str, &MeshSoA)> = lods.iter().map(|l| (l.name.as_str(), &l.mesh)).collect();
    let material = AssetMaterial {
        name: "M_Veiculo_CIGKV",
        base_color_png: png,
        metallic: 0.30,
        roughness: 0.86,
    };
    (encode_glb_asset(&entries, &material).expect("encode_glb_asset"), tris)
}

fn emit(out: &PathBuf, name: &str, mesh: MeshSoA, png: &[u8], max_h: f32) {
    let (glb, tris) = forge(name, mesh.clone(), png);
    let (glb2, _) = forge(name, mesh, png);
    check(glb == glb2, &format!("{name}_determinismo"), format!("fnv1a {:#018x}", fnv1a(&glb)));
    check(tris[0] <= 2000, &format!("{name}_orcamento_tris_lod0"), format!("{} tris", tris[0]));
    check(
        tris.windows(2).all(|w| w[1] <= w[0]),
        &format!("{name}_lod_monotonico"),
        format!("{tris:?}"),
    );
    let (doc, meshes) = decode_glb_multi(&glb).expect("decode round-trip");
    check(meshes.len() == 4, &format!("{name}_roundtrip_lods"), format!("{} meshes", meshes.len()));
    check(
        doc["materials"].as_array().map(|a| a.len()) == Some(1),
        &format!("{name}_um_material"),
        "1 material PBR",
    );
    let (min_p, max_p) = meshes[0].1.bounds().expect("bounds");
    check(
        min_p[1].abs() < 0.06 && max_p[1] <= max_h + 0.01,
        &format!("{name}_pivo_base_altura"),
        format!(
            "x {:.2}..{:.2} y {:.3}..{:.3} z {:.2}..{:.2} m",
            min_p[0], max_p[0], min_p[1], max_p[1], min_p[2], max_p[2]
        ),
    );
    std::fs::write(out.join(format!("{name}.glb")), &glb).expect("escrever .glb");
    println!(
        "FORGE ASSET {name}.glb {} bytes | tris LOD {:?} | textura {}x{} PNG {} bytes",
        glb.len(),
        tris,
        TEX,
        TEX,
        png.len()
    );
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
    let png = encode_png_rgb(&paint_texture(), TEX, TEX);
    std::fs::write(out_dir.join("SM_Veiculo_CIGKV_basecolor.png"), &png).expect("escrever .png");
    emit(&out_dir, "SM_Tanque_CIGKV", build_tank(), &png, 2.60);
    emit(&out_dir, "SM_Hummer_CIGKV", build_hummer(), &png, 1.95);
    println!("FORGE ALL PASS");
}
