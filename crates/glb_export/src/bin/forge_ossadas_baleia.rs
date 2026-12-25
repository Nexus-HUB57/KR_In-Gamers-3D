//! Forge3D — ossadas de baleia do cemitério de Arukheea (correção EVA/Ben3).
//!
//! Veredito de Lucas (2026-12-24/25): "ossadas reais e muitas, de vários
//! tamanhos" — a ossada anterior lia como brinquedo ("do Roblox"). Esta
//! receita forja uma família de 5 variantes anatômicas, determinísticas
//! com seed 57, sob governança Ben57 e nomeação oficial da EVA:
//!
//! 1. `SM_Ossada_Toracica_Arukheea` — caixa torácica completa (hero):
//!    coluna com processos espinhosos/transversos, 11 pares de costelas
//!    curvas afiladas em espaçamento decrescente, esterno decomposto.
//! 2. `SM_Ossada_Cranio_Arukheea` — crânio com rostrum alongado, órbitas,
//!    placas de barbatana e mandíbula curva separada ao lado.
//! 3. `SM_Ossada_Coluna_Arukheea` — coluna parcial em arco com costelas
//!    quebradas em alturas distintas.
//! 4. `SM_Ossada_Escapula_Arukheea` — escápula/pélvis em lâmina com borda
//!    irregular + úmero/rádio curtos (nadadeira).
//! 5. `SM_Ossos_Soltos_Arukheea` — vértebras, costelas e ossos longos
//!    espalhados e semi-enterrados para densidade do cemitério.
//!
//! Realismo, não tubo branco: seção transversal oval variável (nunca
//! cilindro perfeito), afilamento e curvatura por osso com variação
//! seedada, pontas fraturadas, atlas baseColor 512² de osso envelhecido
//! (off-white acinzentado, manchas de areia/alga, rugosidade alta),
//! assentamento semi-enterrado com pivô na base (y=0, nada flutuando).
//!
//! Orçamento G100 declarado: hero (torácica) LOD0 <= 3.500 tris;
//! demais variantes prop LOD0 <= 1.500 tris; 1 material PBR por asset.
//! Uso: `cargo run -p glb_export --bin forge_ossadas_baleia -- [--out assets]`

use dag_core::MeshSoA;
use glb_export::{
    decode_glb_multi, encode_glb_asset, fnv1a, lod_chain, optimize_for_gpu, AssetMaterial,
    DEFAULT_LOD_RATIOS,
};
use std::path::PathBuf;
use std::process::exit;

const SEED: u64 = 57;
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
    sum
}

/// Variação seedada em [-1, 1] por índice de osso.
fn var(i: i64, salt: i64) -> f32 {
    (hash2(i, salt, SEED) * 2.0 - 1.0) as f32
}

// ---------------------------------------------------------------------------
// Construtor de malha: tubos de seção oval, elipsoides, caixas afiladas,
// lâminas extrudadas. Normais suaves por acumulação de faces.
// ---------------------------------------------------------------------------

type V3 = [f32; 3];

fn add(a: V3, b: V3) -> V3 {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}
fn sub(a: V3, b: V3) -> V3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
fn scale(a: V3, s: f32) -> V3 {
    [a[0] * s, a[1] * s, a[2] * s]
}
fn dot(a: V3, b: V3) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn cross(a: V3, b: V3) -> V3 {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
fn norm(a: V3) -> V3 {
    let l = dot(a, a).sqrt();
    if l < 1e-9 {
        [0.0, 1.0, 0.0]
    } else {
        scale(a, 1.0 / l)
    }
}

struct Builder {
    pos: Vec<V3>,
    uv: Vec<[f32; 2]>,
    idx: Vec<u32>,
}

impl Builder {
    fn new() -> Self {
        Self {
            pos: Vec::new(),
            uv: Vec::new(),
            idx: Vec::new(),
        }
    }
    fn vert(&mut self, p: V3, uv: [f32; 2]) -> u32 {
        self.pos.push(p);
        self.uv.push(uv);
        (self.pos.len() - 1) as u32
    }
    fn tri(&mut self, a: u32, b: u32, c: u32) {
        self.idx.extend_from_slice(&[a, b, c]);
    }
    fn quad(&mut self, a: u32, b: u32, c: u32, d: u32) {
        self.tri(a, b, c);
        self.tri(a, c, d);
    }

    /// Tubo ao longo de um caminho com seção transversal oval variável:
    /// `radii[i] = (raio no eixo u, raio no eixo v)` por ponto do caminho.
    /// `flat_bottom` achata a seção na parte inferior (osso assentado).
    fn tube(&mut self, path: &[V3], radii: &[(f32, f32)], radial: usize, v_scale: f32) {
        assert_eq!(path.len(), radii.len());
        assert!(path.len() >= 2 && radial >= 5);
        let start = self.pos.len();
        let cols = radial + 1;
        // Transporte paralelo simples: eixo u inicial perpendicular à tangente.
        let mut u_axis = {
            let t = norm(sub(path[1], path[0]));
            let refv = if t[1].abs() < 0.9 { [0.0, 1.0, 0.0] } else { [1.0, 0.0, 0.0] };
            norm(cross(refv, t))
        };
        let mut arc = 0.0f32;
        for i in 0..path.len() {
            if i > 0 {
                arc += dot(sub(path[i], path[i - 1]), sub(path[i], path[i - 1])).sqrt();
            }
            let tangent = if i + 1 < path.len() {
                norm(sub(path[i + 1], path[i]))
            } else {
                norm(sub(path[i], path[i - 1]))
            };
            // Re-ortogonaliza u contra a tangente (sem torção brusca).
            u_axis = norm(sub(u_axis, scale(tangent, dot(u_axis, tangent))));
            let v_axis = norm(cross(tangent, u_axis));
            let (ru, rv) = radii[i];
            for j in 0..cols {
                let a = (j as f32 / radial as f32) * std::f32::consts::TAU;
                // Oval irregular: modulação seedada por ângulo e estação,
                // nunca círculo perfeito de tubo industrial.
                let wob = 1.0
                    + 0.035 * (a * 3.0 + i as f32 * 1.7).sin()
                    + 0.025 * var(i as i64 * 31 + j as i64, 41);
                let off = add(
                    scale(u_axis, a.cos() * ru * wob),
                    scale(v_axis, a.sin() * rv * wob),
                );
                let p = add(path[i], off);
                self.vert(p, [j as f32 / radial as f32, (arc * v_scale) % 1.0]);
            }
        }
        for i in 0..path.len() - 1 {
            for j in 0..radial {
                let a = (start + i * cols + j) as u32;
                let b = a + 1;
                let c = a + cols as u32;
                let d = c + 1;
                self.quad(a, c, b, d);
            }
        }
        // Tampas em leque (ponta fraturada/fechada, nunca tubo aberto).
        for &(ring, flip) in &[(0usize, true), (path.len() - 1, false)] {
            let center = self.vert(path[ring], [0.5, 0.5]);
            let base = start + ring * cols;
            for j in 0..radial {
                let a = (base + j) as u32;
                if flip {
                    self.tri(a + 1, a, center);
                } else {
                    self.tri(a, a + 1, center);
                }
            }
        }
    }

    /// Elipsoide orientado por yaw (cabeça de osso, caixa craniana, órbita).
    fn ellipsoid(&mut self, center: V3, radii: V3, yaw: f32, seg: usize, rings: usize) {
        let start = self.pos.len();
        let (sy, cy) = (yaw.sin(), yaw.cos());
        for r in 0..=rings {
            let phi = (r as f32 / rings as f32) * std::f32::consts::PI;
            for s in 0..=seg {
                let theta = (s as f32 / seg as f32) * std::f32::consts::TAU;
                let local = [
                    radii[0] * phi.sin() * theta.cos(),
                    radii[1] * phi.cos(),
                    radii[2] * phi.sin() * theta.sin(),
                ];
                let p = [
                    center[0] + local[0] * cy + local[2] * sy,
                    center[1] + local[1],
                    center[2] - local[0] * sy + local[2] * cy,
                ];
                self.vert(p, [s as f32 / seg as f32, r as f32 / rings as f32]);
            }
        }
        let cols = seg + 1;
        for r in 0..rings {
            for s in 0..seg {
                let a = (start + r * cols + s) as u32;
                let b = a + 1;
                let c = a + cols as u32;
                let d = c + 1;
                self.quad(a, c, b, d);
            }
        }
    }

    /// Caixa afilada orientada (processo espinhoso/transverso, barbatana).
    fn tapered_box(&mut self, base: V3, dir: V3, len: f32, w0: f32, h0: f32, w1: f32, h1: f32) {
        let d = norm(dir);
        let refv = if d[1].abs() < 0.9 { [0.0, 1.0, 0.0] } else { [1.0, 0.0, 0.0] };
        let u = norm(cross(refv, d));
        let v = norm(cross(d, u));
        let tip = add(base, scale(d, len));
        let corner = |c: V3, su: f32, sv: f32, w: f32, h: f32| {
            add(c, add(scale(u, su * w * 0.5), scale(v, sv * h * 0.5)))
        };
        let b = [
            corner(base, -1.0, -1.0, w0, h0),
            corner(base, 1.0, -1.0, w0, h0),
            corner(base, 1.0, 1.0, w0, h0),
            corner(base, -1.0, 1.0, w0, h0),
        ];
        let t = [
            corner(tip, -1.0, -1.0, w1, h1),
            corner(tip, 1.0, -1.0, w1, h1),
            corner(tip, 1.0, 1.0, w1, h1),
            corner(tip, -1.0, 1.0, w1, h1),
        ];
        let mut ids = [0u32; 8];
        for (i, p) in b.iter().chain(t.iter()).enumerate() {
            ids[i] = self.vert(*p, [0.15 + 0.2 * (i % 4) as f32, 0.3 + 0.4 * (i / 4) as f32]);
        }
        for i in 0..4 {
            let j = (i + 1) % 4;
            self.quad(ids[i], ids[j], ids[4 + j], ids[4 + i]);
        }
        self.quad(ids[4], ids[5], ids[6], ids[7]); // ponta
        self.quad(ids[1], ids[0], ids[3], ids[2]); // base
    }

    /// Lâmina plana extrudada (escápula/pélvis): contorno 2D irregular com
    /// espessura, inclinada por yaw/pitch e assentada na origem dada.
    fn blade(&mut self, outline: &[(f32, f32)], thick: f32, origin: V3, yaw: f32, pitch: f32) {
        let (sy, cy) = (yaw.sin(), yaw.cos());
        let (sp, cp) = (pitch.sin(), pitch.cos());
        let xf = |x: f32, y: f32, z: f32| -> V3 {
            // pitch em torno de X, depois yaw em torno de Y
            let (y1, z1) = (y * cp - z * sp, y * sp + z * cp);
            [
                origin[0] + x * cy + z1 * sy,
                origin[1] + y1,
                origin[2] - x * sy + z1 * cy,
            ]
        };
        let n = outline.len();
        let mut front = Vec::with_capacity(n);
        let mut back = Vec::with_capacity(n);
        for &(x, y) in outline {
            front.push(self.vert(xf(x, y, thick * 0.5), [0.5 + x * 0.13, 0.42 + y * 0.13]));
            back.push(self.vert(xf(x, y, -thick * 0.5), [0.5 + x * 0.13, 0.42 + y * 0.13]));
        }
        // Leque a partir do centroide (contorno convexo o bastante).
        let cx = outline.iter().map(|p| p.0).sum::<f32>() / n as f32;
        let cy2 = outline.iter().map(|p| p.1).sum::<f32>() / n as f32;
        let cf = self.vert(xf(cx, cy2, thick * 0.5), [0.5, 0.5]);
        let cb = self.vert(xf(cx, cy2, -thick * 0.5), [0.5, 0.5]);
        for i in 0..n {
            let j = (i + 1) % n;
            self.tri(cf, front[i], front[j]);
            self.tri(cb, back[j], back[i]);
            self.quad(front[i], front[j], back[j], back[i]);
        }
    }

    /// Fecha a malha: semi-enterrado (y >= 0, base achatada na areia),
    /// normais suaves por acumulação de faces.
    fn finish(mut self) -> MeshSoA {
        for p in self.pos.iter_mut() {
            if p[1] < 0.0 {
                p[1] = 0.0;
            }
        }
        let mut normals = vec![[0.0f32; 3]; self.pos.len()];
        for tri in self.idx.chunks_exact(3) {
            let (a, b, c) = (
                self.pos[tri[0] as usize],
                self.pos[tri[1] as usize],
                self.pos[tri[2] as usize],
            );
            let n = cross(sub(b, a), sub(c, a));
            for &i in tri {
                let acc = &mut normals[i as usize];
                acc[0] += n[0];
                acc[1] += n[1];
                acc[2] += n[2];
            }
        }
        for n in normals.iter_mut() {
            *n = norm(*n);
        }
        MeshSoA {
            positions: self.pos,
            normals,
            uvs: self.uv,
            indices: self.idx,
        }
    }
}

// ---------------------------------------------------------------------------
// Ossos anatômicos
// ---------------------------------------------------------------------------

/// Vértebra: corpo oval curto + processo espinhoso + transversos.
/// `axis` é a direção da coluna; `up` aponta para o processo espinhoso.
fn vertebra(b: &mut Builder, center: V3, axis: V3, up: V3, size: f32, seed_i: i64) {
    let a = norm(axis);
    let half = scale(a, size * 0.42);
    let body_r = size * (0.58 + 0.05 * var(seed_i, 7));
    b.tube(
        &[sub(center, half), add(center, half)],
        &[(body_r, body_r * 0.88), (body_r * 0.96, body_r * 0.84)],
        8,
        0.35,
    );
    // Processo espinhoso: lâmina afilada para cima e levemente para trás.
    let spin_dir = norm(add(up, scale(a, -0.35)));
    b.tapered_box(
        add(center, scale(up, body_r * 0.7)),
        spin_dir,
        size * (0.78 + 0.15 * var(seed_i, 11)),
        size * 0.22,
        size * 0.36,
        size * 0.08,
        size * 0.20,
    );
    // Transversos: para os lados, levemente para baixo.
    let side = norm(cross(up, a));
    for s in [-1.0f32, 1.0] {
        let dir = norm(add(scale(side, s), scale(up, -0.25)));
        b.tapered_box(
            add(center, scale(side, s * body_r * 0.8)),
            dir,
            size * (0.72 + 0.12 * var(seed_i + s as i64, 13)),
            size * 0.26,
            size * 0.34,
            size * 0.09,
            size * 0.16,
        );
    }
}

/// Costela: arco curvo afilado da coluna para fora, para baixo e para
/// dentro. `frac` < 1 = costela quebrada (ponta fraturada no ar).
fn rib(b: &mut Builder, origin: V3, side: f32, width: f32, height: f32, frac: f32, seed_i: i64) {
    let steps = 7usize;
    let mut path = Vec::with_capacity(steps + 1);
    let mut radii = Vec::with_capacity(steps + 1);
    let lean = 0.12 * var(seed_i, 17); // inclinação seedada ao longo da coluna
    for i in 0..=steps {
        let t = (i as f32 / steps as f32) * frac;
        // Arco: sai lateral, desce e recolhe — silhueta de caixa torácica.
        let ang = t * std::f32::consts::PI * 0.92;
        let x = side * (0.25 + (width * 0.5) * ang.sin().powf(0.85));
        let y = origin[1] + height * 0.18 - height * (1.0 - ang.cos()) * 0.62;
        let z = origin[2] + lean * t + 0.35 * t * t;
        path.push([origin[0] + x, y.max(0.06), z]);
        let r = 0.15 * (1.0 - 0.5 * t) * (1.0 + 0.12 * var(seed_i + i as i64, 19));
        radii.push((r * 1.15, r * 0.82)); // seção oval achatada de costela
    }
    b.tube(&path, &radii, 6, 0.22);
}

/// Osso longo (úmero/rádio/fêmur reduzido): haste oval com cabeças
/// elipsoidais nas extremidades.
fn long_bone(b: &mut Builder, p0: V3, p1: V3, r: f32, seed_i: i64) {
    let mid = scale(add(p0, p1), 0.5);
    let bow = var(seed_i, 23) * 0.06;
    let mid = [mid[0] + bow, mid[1] + r * 0.4, mid[2] + bow * 0.5];
    b.tube(
        &[p0, mid, p1],
        &[(r * 1.35, r * 1.1), (r * 0.82, r * 0.72), (r * 1.25, r * 1.05)],
        7,
        0.4,
    );
    let yaw = var(seed_i, 29) * 0.6;
    b.ellipsoid(p0, [r * 1.7, r * 1.35, r * 1.45], yaw, 8, 5);
    b.ellipsoid(p1, [r * 1.55, r * 1.25, r * 1.6], yaw + 0.4, 8, 5);
}

// ---------------------------------------------------------------------------
// As 5 variantes (escalas reais de baleia jubarte/franca encalhada)
// ---------------------------------------------------------------------------

/// 1. Caixa torácica completa — hero, ~15 m de coluna, costelas até
/// ~3,4 m de altura. Semi-enterrada: pontas das costelas na areia.
fn build_toracica() -> MeshSoA {
    let mut b = Builder::new();
    let n_vert = 12usize;
    let spine_y = 2.55f32;
    for i in 0..n_vert {
        let t = i as f32 / (n_vert - 1) as f32;
        let z = -7.0 + t * 14.0;
        // Coluna arqueada: dorso sobe no meio, cai nas extremidades.
        let y = spine_y - 0.55 * (2.0 * t - 1.0).powi(2) + 0.05 * var(i as i64, 3);
        let size = 0.62 + 0.30 * (1.0 - (2.0 * t - 1.0).abs());
        vertebra(&mut b, [0.04 * var(i as i64, 5), y, z], [0.0, 0.0, 1.0], [0.0, 1.0, 0.0], size, i as i64);
    }
    // 11 pares de costelas, espaçamento e tamanho decrescentes nas pontas.
    for i in 0..11usize {
        let t = i as f32 / 10.0;
        let z = -5.9 + t * 11.8;
        let belly = 1.0 - (2.0 * t - 1.0).abs().powf(1.6);
        let width = 2.6 + 2.3 * belly;
        let height = 2.2 + 1.5 * belly;
        let y = spine_y - 0.45 * (2.0 * t - 1.0).powi(2);
        for side in [-1.0f32, 1.0] {
            // Uma costela quebrada de cada lado, em alturas distintas.
            let frac = if (i == 3 && side > 0.0) || (i == 8 && side < 0.0) {
                0.62
            } else {
                1.0
            };
            rib(&mut b, [0.0, y, z], side, width, height, frac, 100 + i as i64 * 2 + (side > 0.0) as i64);
        }
    }
    // Fragmentos de esterno decomposto entre as pontas inferiores.
    for i in 0..3i64 {
        let z = -2.4 + i as f32 * 2.4;
        b.ellipsoid(
            [0.3 * var(i, 31), 0.16, z],
            [0.55, 0.20, 0.85],
            var(i, 33) * 0.5,
            8,
            5,
        );
    }
    b.finish()
}

/// 2. Crânio + mandíbula — rostrum alongado de baleia de barbatana,
/// caixa craniana, órbitas, placas de barbatana, mandíbula ao lado.
fn build_cranio() -> MeshSoA {
    let mut b = Builder::new();
    // Rostrum: loft afilado e achatado, ponta levemente caída na areia.
    let path: Vec<V3> = (0..7)
        .map(|i| {
            let t = i as f32 / 6.0;
            [0.05 * var(i as i64, 37), 0.95 - 0.55 * t * t, 2.3 - t * 3.6]
        })
        .collect();
    let radii: Vec<(f32, f32)> = (0..7)
        .map(|i| {
            let t = i as f32 / 6.0;
            (0.86 * (1.0 - 0.70 * t) + 0.06, 0.46 * (1.0 - 0.60 * t) + 0.05)
        })
        .collect();
    b.tube(&path, &radii, 10, 0.3);
    // Caixa craniana + côndilos occipitais.
    b.ellipsoid([0.0, 0.98, 2.55], [0.84, 0.64, 0.80], 0.1, 16, 10);
    for s in [-1.0f32, 1.0] {
        b.ellipsoid([s * 0.42, 0.72, 3.25], [0.30, 0.34, 0.28], s * 0.3, 8, 5);
        // Órbita: anel ósseo lateral (tubo em círculo achatado).
        let mut ring = Vec::new();
        let mut rr = Vec::new();
        for i in 0..=8 {
            let a = (i as f32 / 8.0) * std::f32::consts::TAU;
            ring.push([s * 0.88, 0.92 + 0.30 * a.sin(), 1.95 + 0.34 * a.cos()]);
            rr.push((0.075, 0.06));
        }
        b.tube(&ring, &rr, 5, 0.5);
    }
    // Placas de barbatana penduradas sob o rostrum (lâminas finas).
    for i in 0..8i64 {
        let t = i as f32 / 7.0;
        let z = 0.9 - t * 1.9;
        let y = 0.72 - 0.30 * t;
        for s in [-1.0f32, 1.0] {
            b.tapered_box(
                [s * (0.52 - 0.30 * t), y, z],
                [s * 0.25, -1.0, 0.08 * var(i, 39)],
                0.55 - 0.22 * t,
                0.16,
                0.035,
                0.05,
                0.02,
            );
        }
    }
    // Mandíbula curva separada, tombada ao lado do crânio.
    let jaw: Vec<V3> = (0..7)
        .map(|i| {
            let t = i as f32 / 6.0;
            [
                1.85 + 0.55 * (t * std::f32::consts::PI).sin(),
                0.30 + 0.38 * t * t,
                2.6 - t * 4.3,
            ]
        })
        .collect();
    let jr: Vec<(f32, f32)> = (0..7)
        .map(|i| {
            let t = i as f32 / 6.0;
            let r = 0.20 * (1.0 - 0.55 * t) + 0.05;
            (r * 0.72, r * 1.3) // lâmina mandibular alta e fina
        })
        .collect();
    b.tube(&jaw, &jr, 9, 0.3);
    b.ellipsoid([1.85, 0.72, 2.75], [0.30, 0.42, 0.34], 0.4, 8, 5);
    b.finish()
}

/// 3. Coluna parcial em arco — vértebras soltas em curva no plano,
/// costelas quebradas em alturas distintas dos dois lados.
fn build_coluna() -> MeshSoA {
    let mut b = Builder::new();
    let n = 7usize;
    for i in 0..n {
        let t = i as f32 / (n - 1) as f32;
        let z = -3.6 + t * 7.2;
        let x = 1.1 * (t * std::f32::consts::PI).sin() - 0.55;
        let y = 1.55 - 0.85 * (2.0 * t - 1.0).powi(2);
        let size = 0.58 + 0.22 * (1.0 - (2.0 * t - 1.0).abs());
        // Últimas vértebras tombadas: eixo inclinado, processo caído.
        let tilt = if i >= 5 { 0.55 } else { 0.08 * var(i as i64, 43) };
        vertebra(
            &mut b,
            [x, y.max(0.55), z],
            [0.22, 0.0, 1.0],
            norm([tilt, 1.0, 0.0]),
            size,
            200 + i as i64,
        );
        if i >= 1 && i <= 5 {
            for side in [-1.0f32, 1.0] {
                if i == 5 && side < 0.0 {
                    continue; // costela decomposta por completo: só o coto some na areia
                }
                let frac = match (i, side > 0.0) {
                    (2, true) => 0.45,
                    (4, false) => 0.58,
                    (5, true) => 0.72,
                    _ => 1.0,
                };
                rib(&mut b, [x, y.max(0.55), z], side, 3.4, 2.5, frac, 220 + i as i64 * 2 + (side > 0.0) as i64);
            }
        }
    }
    // Vértebra solta semi-enterrada à frente do arco.
    vertebra(&mut b, [1.7, 0.42, 4.6], [0.7, 0.0, 0.7], [0.5, 0.85, 0.0], 0.55, 240);
    b.finish()
}

/// 4. Escápula/pélvis + ossos da nadadeira — lâminas planas de borda
/// irregular apoiadas na areia, úmero e rádio curtos ao lado.
fn build_escapula() -> MeshSoA {
    let mut b = Builder::new();
    // Escápula: leque largo com borda superior irregular (seedada).
    let mut outline: Vec<(f32, f32)> = vec![(-0.28, 0.0), (0.30, 0.0), (0.52, 0.55)];
    for i in 0..6 {
        let t = i as f32 / 5.0;
        let x = 0.95 - t * 1.9;
        let y = 1.55 + 0.55 * (t * std::f32::consts::PI).sin() + 0.09 * var(i, 47);
        outline.push((x, y));
    }
    outline.push((-0.62, 0.55));
    b.blade(&outline, 0.09, [-0.7, -0.18, 0.0], 0.35, -0.45);
    // Pélvis: lâmina menor e mais estreita, tombada.
    let pelvis: Vec<(f32, f32)> = vec![
        (-0.16, 0.0),
        (0.20, 0.0),
        (0.34, 0.42),
        (0.30, 0.95),
        (0.02, 1.22),
        (-0.30, 1.02),
        (-0.38, 0.45),
    ];
    b.blade(&pelvis, 0.08, [1.15, -0.14, -0.7], -0.7, -0.62);
    // Úmero curto e grosso + rádio/ulna da nadadeira, semi-enterrados.
    long_bone(&mut b, [0.55, 0.30, 0.95], [1.55, 0.22, 1.55], 0.17, 301);
    long_bone(&mut b, [1.55, 0.20, 1.55], [2.35, 0.16, 1.15], 0.11, 302);
    long_bone(&mut b, [1.60, 0.18, 1.70], [2.42, 0.14, 1.42], 0.10, 303);
    // Falanges da nadadeira em leque.
    for i in 0..4i64 {
        let a = -0.5 + i as f32 * 0.33;
        long_bone(
            &mut b,
            [2.38, 0.14, 1.28],
            [2.38 + 0.75 * a.cos(), 0.10, 1.28 + 0.75 * a.sin()],
            0.055,
            310 + i,
        );
    }
    b.finish()
}

/// 5. Ossos soltos espalhados — densidade do cemitério: vértebras e
/// costelas isoladas semi-enterradas, instanciáveis em vários tamanhos.
fn build_soltos() -> MeshSoA {
    let mut b = Builder::new();
    vertebra(&mut b, [-1.6, 0.40, -0.9], [0.8, 0.0, 0.6], [0.35, 0.94, 0.0], 0.52, 401);
    vertebra(&mut b, [0.4, 0.34, 1.15], [0.2, 0.0, 1.0], [-0.45, 0.89, 0.0], 0.46, 402);
    vertebra(&mut b, [1.85, 0.30, -1.35], [1.0, 0.0, -0.3], [0.6, 0.8, 0.0], 0.42, 403);
    // Costelas isoladas deitadas, arco para cima saindo da areia.
    for (i, &(ox, oz, yaw, len)) in [
        (-0.9f32, 0.9f32, 0.5f32, 2.6f32),
        (1.2, 0.2, -0.9, 2.1),
        (-1.9, -1.8, 1.9, 1.7),
    ]
    .iter()
    .enumerate()
    {
        let mut path = Vec::new();
        let mut radii = Vec::new();
        for s in 0..=6 {
            let t = s as f32 / 6.0;
            let along = (t - 0.5) * len;
            let lift = 0.55 * (t * std::f32::consts::PI).sin();
            path.push([
                ox + along * yaw.cos() - 0.3 * lift * yaw.sin(),
                0.05 + lift,
                oz + along * yaw.sin() + 0.3 * lift * yaw.cos(),
            ]);
            let r = 0.075 * (1.0 - 0.5 * (2.0 * t - 1.0).abs());
            radii.push((r * 1.3, r * 0.7));
        }
        let _ = i;
        b.tube(&path, &radii, 6, 0.25);
    }
    long_bone(&mut b, [-0.4, 0.18, -1.7], [0.9, 0.14, -2.15], 0.13, 410);
    long_bone(&mut b, [2.1, 0.16, 1.7], [1.15, 0.13, 2.35], 0.11, 411);
    // Fragmentos menores semi-enterrados.
    for i in 0..5i64 {
        b.ellipsoid(
            [
                -2.2 + hash2(i, 51, SEED) as f32 * 4.4,
                0.10,
                -2.2 + hash2(i, 53, SEED) as f32 * 4.4,
            ],
            [0.30 + 0.12 * var(i, 55), 0.16, 0.22],
            var(i, 57) * 1.2,
            7,
            4,
        );
    }
    b.finish()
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
// Textura baseColor 512²: osso envelhecido, areia, alga, rachaduras
// ---------------------------------------------------------------------------

fn lerp3(a: [f64; 3], b: [f64; 3], t: f64) -> [f64; 3] {
    [
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
    ]
}

fn paint_texture() -> Vec<u8> {
    let mut px = vec![0u8; TEX * TEX * 3];
    let bone_light = [216.0, 204.0, 178.0]; // off-white de osso lavado
    let bone_grey = [184.0, 172.0, 148.0]; // acinzentado de intempérie
    let sand = [186.0, 160.0, 118.0];
    let algae = [104.0, 120.0, 92.0];
    let crack = [96.0, 88.0, 74.0];

    for y in 0..TEX {
        let v = y as f64 / TEX as f64;
        for x in 0..TEX {
            let u = x as f64 / TEX as f64;
            // Wrap horizontal: ruído amostrado em círculo (costura invisível).
            let ang = u * std::f64::consts::TAU;
            let (cx, cy) = (ang.cos() * 2.4 + 5.0, ang.sin() * 2.4 + 5.0);
            let n_big = fbm(cx + v * 2.0, cy + v * 3.5, SEED + 61);
            let n_fine = fbm(u * 56.0, v * 56.0, SEED + 563);
            let streak = fbm(u * 110.0, v * 5.0, SEED + 961);

            let mut col = lerp3(bone_grey, bone_light, (n_big * 1.7).clamp(0.0, 1.0));
            // Manchas de areia incrustada.
            let sand_t = ((n_big - 0.55) * 3.5).clamp(0.0, 1.0);
            col = lerp3(col, sand, sand_t * 0.4);
            // Alga esverdeada em manchas baixas (v perto da base do osso).
            let algae_t = ((fbm(cx * 1.4, cy * 1.4 + v * 2.0, SEED + 71) - 0.58) * 4.0)
                .clamp(0.0, 1.0)
                * (0.35 + v * 0.65);
            col = lerp3(col, algae, algae_t * 0.35);
            // Rachaduras longitudinais finas.
            let crack_t = ((streak - 0.70) * 5.0).clamp(0.0, 1.0);
            col = lerp3(col, crack, crack_t * 0.4);
            // Porosidade: grão fino quantizado (PNG enxuto, sem leitura pintada).
            let grain = (n_fine - 0.47) * 6.0;
            let i = (y * TEX + x) * 3;
            for c in 0..3 {
                px[i + c] = (((col[c] + grain).clamp(0.0, 255.0) / 6.0).round() * 6.0) as u8;
            }
        }
    }
    px
}

// ---------------------------------------------------------------------------
// Forja das 5 variantes + checks end to end
// ---------------------------------------------------------------------------

fn check(cond: bool, label: &str, detail: impl std::fmt::Display) {
    if cond {
        println!("FORGE {label} PASS {detail}");
    } else {
        eprintln!("FORGE {label} FAIL {detail}");
        exit(1);
    }
}

struct Variant {
    name: &'static str,
    budget_tris: usize,
    build: fn() -> MeshSoA,
    /// (comprimento mínimo, altura máxima) esperados em metros.
    min_len: f32,
    max_height: f32,
}

const VARIANTS: &[Variant] = &[
    Variant {
        name: "SM_Ossada_Toracica_Arukheea",
        budget_tris: 3500, // hero declarado
        build: build_toracica,
        min_len: 13.0,
        max_height: 4.2,
    },
    Variant {
        name: "SM_Ossada_Cranio_Arukheea",
        budget_tris: 1500,
        build: build_cranio,
        min_len: 5.0,
        max_height: 2.2,
    },
    Variant {
        name: "SM_Ossada_Coluna_Arukheea",
        budget_tris: 1500,
        build: build_coluna,
        min_len: 7.0,
        max_height: 3.0,
    },
    Variant {
        name: "SM_Ossada_Escapula_Arukheea",
        budget_tris: 1500,
        build: build_escapula,
        min_len: 3.5,
        max_height: 2.6,
    },
    Variant {
        name: "SM_Ossos_Soltos_Arukheea",
        budget_tris: 1500,
        build: build_soltos,
        min_len: 4.0,
        max_height: 1.6,
    },
];

fn forge_variant(v: &Variant, png: &[u8]) -> (Vec<u8>, Vec<usize>) {
    let mesh = optimize_for_gpu(&(v.build)());
    let lods = lod_chain(&mesh, v.name, DEFAULT_LOD_RATIOS, 48).expect("lod_chain");
    let tris: Vec<usize> = lods.iter().map(|l| l.mesh.tri_count()).collect();
    let entries: Vec<(&str, &MeshSoA)> = lods.iter().map(|l| (l.name.as_str(), &l.mesh)).collect();
    let material = AssetMaterial {
        name: "M_Ossada_Arukheea",
        base_color_png: png,
        metallic: 0.0,
        roughness: 0.92,
    };
    let glb = encode_glb_asset(&entries, &material).expect("encode_glb_asset");
    (glb, tris)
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
    std::fs::write(out_dir.join("SM_Ossadas_Arukheea_basecolor.png"), &png)
        .expect("escrever basecolor");
    println!("FORGE TEXTURA SM_Ossadas_Arukheea_basecolor.png {}x{} PNG {} bytes", TEX, TEX, png.len());

    for v in VARIANTS {
        let (glb, tris) = forge_variant(v, &png);
        let (glb2, _) = forge_variant(v, &png);
        check(
            glb == glb2,
            &format!("{}_determinismo", v.name),
            format!("fnv1a {:#018x}", fnv1a(&glb)),
        );
        check(
            tris[0] <= v.budget_tris,
            &format!("{}_orcamento_lod0", v.name),
            format!("{} tris (teto {})", tris[0], v.budget_tris),
        );
        check(
            tris.windows(2).all(|w| w[1] < w[0]),
            &format!("{}_lod_monotonico", v.name),
            format!("{tris:?}"),
        );
        let (doc, meshes) = decode_glb_multi(&glb).expect("decode round-trip");
        check(meshes.len() == 4, &format!("{}_roundtrip_lods", v.name), "4 meshes");
        check(
            doc["materials"].as_array().map(|a| a.len()) == Some(1),
            &format!("{}_um_material", v.name),
            "1 material PBR",
        );
        check(
            doc["scenes"][0]["nodes"].as_array().map(|a| a.len()) == Some(1),
            &format!("{}_cena_so_lod0", v.name),
            "1 node na cena",
        );
        let (min_p, max_p) = meshes[0].1.bounds().expect("bounds");
        let len = (max_p[0] - min_p[0]).max(max_p[2] - min_p[2]);
        check(
            min_p[1].abs() < 0.02,
            &format!("{}_pivo_base", v.name),
            format!("y min {:.3} m (semi-enterrado, sem flutuar)", min_p[1]),
        );
        check(
            len >= v.min_len && max_p[1] <= v.max_height,
            &format!("{}_escala", v.name),
            format!("comprimento {:.2} m, altura {:.2} m", len, max_p[1]),
        );
        std::fs::write(out_dir.join(format!("{}.glb", v.name)), &glb).expect("escrever .glb");
        println!(
            "FORGE ASSET {}.glb {} bytes | tris LOD {:?} | {:.2} x {:.2} x {:.2} m",
            v.name,
            glb.len(),
            tris,
            max_p[0] - min_p[0],
            max_p[1] - min_p[1],
            max_p[2] - min_p[2]
        );
    }
    println!("FORGE ALL PASS");
}
