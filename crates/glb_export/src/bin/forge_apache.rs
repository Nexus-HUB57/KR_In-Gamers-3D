//! Forge3D — família nova: helicóptero de ataque Apache (AH-64) de guerra.
//!
//! Veredito de Lucas (2026-12-24): o helicóptero anterior era "falso,
//! brinquedo"; ele quer Apaches de guerra realistas. Esta receita nasce
//! como família própria (não variação de veículo): fuselagem loftada por
//! estações com normais suaves (nada de caixas flat), cockpit tandem
//! escalonado com vidros e molduras, naceles de motor com admissão e
//! escape, stub wings com pods de foguetes (face com tubos) e mísseis
//! Hellfire em trilhos, canhão M230 de queixo, torre de sensores
//! TADS/PNVS no nariz, rotor principal de 4 pás afiladas com droop,
//! rotor de cauda em X, estabilizador, trem de pouso com sponsons,
//! cortadores de fio, antenas e dispensadores chaff/flare.
//!
//! Receita procedural determinística (seed fixa 57, sem aleatoriedade),
//! caminho nativo dag_core -> glb_export, atlas baseColor 512² pintado
//! por ruído (oliva de guerra desgastado, painéis/rebites, fuligem de
//! escape, poeira, stencil KR-57/DANGER), 1 material PBR, cadeia
//! LOD0..LOD3, `.glb` via `encode_glb_asset`. Escala real (rotor
//! Ø14,6 m, fuselagem ~15 m), pivô na base (y=0, rodas no chão),
//! frente = +Z.
//!
//! Orçamento G100 de aeronave hero (classe distinta dos props
//! barril/tanque/Hummer, cujo teto de 2.000 tris segue valendo para
//! props repetidos dezenas de vezes): no máximo 2 Apaches simultâneos
//! em cena, LOD0 <= 3.500 tris, 1 material, textura 512², 1 draw call
//! por instância, cadeia LOD 100/50/25/12%. Cortar para 2.000 tris
//! achataria tandem/pods/sensores — exatamente o "brinquedo" reprovado.
//! Uso: `cargo run -p glb_export --bin forge_apache -- [--out assets]`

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
const Z_BODY: [f32; 4] = [0.01, 0.01, 0.49, 0.49]; // oliva de guerra, painéis
const Z_DARK: [f32; 4] = [0.51, 0.01, 0.74, 0.24]; // preto fosco / molduras
const Z_GLASS: [f32; 4] = [0.76, 0.01, 0.99, 0.24]; // vidro tandem
const Z_ROTOR: [f32; 4] = [0.51, 0.26, 0.74, 0.49]; // pás + faixa de ponta
const Z_METAL: [f32; 4] = [0.76, 0.26, 0.99, 0.49]; // gunmetal / canhão
const Z_POD: [f32; 4] = [0.01, 0.51, 0.24, 0.74]; // corpo do pod de foguetes
const Z_PODFACE: [f32; 4] = [0.26, 0.51, 0.49, 0.74]; // face com 19 tubos
const Z_MISSILE: [f32; 4] = [0.51, 0.51, 0.74, 0.74]; // Hellfire
const Z_TIRE: [f32; 4] = [0.76, 0.51, 0.99, 0.74]; // pneu gasto
const Z_LENS: [f32; 4] = [0.01, 0.76, 0.24, 0.99]; // lentes TADS/PNVS
const Z_EXHAUST: [f32; 4] = [0.26, 0.76, 0.49, 0.99]; // escape / fuligem
const Z_CHAFF: [f32; 4] = [0.51, 0.76, 0.74, 0.99]; // dispensador chaff/flare
const Z_WARN: [f32; 4] = [0.76, 0.76, 0.99, 0.99]; // stencil cauda / DANGER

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
fn cross(a: V3, b: V3) -> V3 {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
fn dot(a: V3, b: V3) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn norm(a: V3) -> V3 {
    let l = dot(a, a).sqrt().max(1e-9);
    scale(a, 1.0 / l)
}
fn lerp(a: f32, b: f32, t: f32) -> f32 {
    a + (b - a) * t
}
fn zone_uv(zone: [f32; 4], u: f32, v: f32) -> [f32; 2] {
    [lerp(zone[0], zone[2], u), lerp(zone[1], zone[3], v)]
}

// ---------------------------------------------------------------------------
// Builder: malha indexada, normais suaves nos lofts/cilindros/esferas,
// flat nas caixas/prismas. UV sempre dentro de uma zona do atlas.
// ---------------------------------------------------------------------------

struct Builder {
    positions: Vec<V3>,
    normals: Vec<V3>,
    uvs: Vec<[f32; 2]>,
    indices: Vec<u32>,
    checkpoints: Vec<(&'static str, usize)>,
}

impl Builder {
    fn new() -> Self {
        Self {
            positions: vec![],
            normals: vec![],
            uvs: vec![],
            indices: vec![],
            checkpoints: vec![],
        }
    }

    fn checkpoint(&mut self, name: &'static str) {
        self.checkpoints.push((name, self.indices.len() / 3));
    }

    fn vert(&mut self, p: V3, n: V3, uv: [f32; 2]) -> u32 {
        self.positions.push(p);
        self.normals.push(norm(n));
        self.uvs.push(uv);
        (self.positions.len() - 1) as u32
    }

    fn tri_idx(&mut self, a: u32, b: u32, c: u32) {
        self.indices.extend_from_slice(&[a, b, c]);
    }

    /// Quad flat com UV explícito; winding p0->p1->p2->p3 define a normal.
    fn quad_uv(&mut self, p: [V3; 4], uv: [[f32; 2]; 4]) {
        let n = norm(cross(sub(p[1], p[0]), sub(p[2], p[0])));
        let base = self.positions.len() as u32;
        for i in 0..4 {
            self.vert(p[i], n, uv[i]);
        }
        self.indices
            .extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
    }

    fn quad_zone(&mut self, p: [V3; 4], zone: [f32; 4]) {
        let uv = [
            [zone[0], zone[3]],
            [zone[2], zone[3]],
            [zone[2], zone[1]],
            [zone[0], zone[1]],
        ];
        self.quad_uv(p, uv);
    }

    #[allow(dead_code)]
    fn tri_uv(&mut self, p: [V3; 3], uv: [[f32; 2]; 3]) {
        let n = norm(cross(sub(p[1], p[0]), sub(p[2], p[0])));
        let base = self.positions.len() as u32;
        for i in 0..3 {
            self.vert(p[i], n, uv[i]);
        }
        self.indices.extend_from_slice(&[base, base + 1, base + 2]);
    }

    /// Caixa orientada: centro + três semi-eixos (base destrorsa).
    fn box_basis(&mut self, c: V3, ax: V3, ay: V3, az: V3, zone: [f32; 4]) {
        let corner = |sx: f32, sy: f32, sz: f32| {
            add(add(add(c, scale(ax, sx)), scale(ay, sy)), scale(az, sz))
        };
        let p = [
            corner(-1., -1., -1.),
            corner(1., -1., -1.),
            corner(1., 1., -1.),
            corner(-1., 1., -1.),
            corner(-1., -1., 1.),
            corner(1., -1., 1.),
            corner(1., 1., 1.),
            corner(-1., 1., 1.),
        ];
        for f in [
            [4, 5, 6, 7],
            [1, 0, 3, 2],
            [5, 1, 2, 6],
            [0, 4, 7, 3],
            [7, 6, 2, 3],
            [0, 1, 5, 4],
        ] {
            self.quad_zone([p[f[0]], p[f[1]], p[f[2]], p[f[3]]], zone);
        }
    }

    fn box3(&mut self, c: V3, s: V3, zone: [f32; 4]) {
        self.box_basis(
            c,
            [s[0] / 2.0, 0.0, 0.0],
            [0.0, s[1] / 2.0, 0.0],
            [0.0, 0.0, s[2] / 2.0],
            zone,
        );
    }

    /// Superfície em grade (estações x anel) com normais suaves por
    /// diferenças finitas. `wrap` fecha o anel; `flip` inverte o lado.
    fn grid(
        &mut self,
        points: &[Vec<V3>],
        uvs: &[Vec<[f32; 2]>],
        wrap: bool,
        flip: bool,
        center_hint: V3,
    ) {
        let rows = points.len();
        let cols = points[0].len();
        let mut ids: Vec<Vec<u32>> = Vec::with_capacity(rows);
        for r in 0..rows {
            let mut row_ids = Vec::with_capacity(cols);
            for c in 0..cols {
                let p = points[r][c];
                let (rp, rn) = (
                    if r == 0 { r } else { r - 1 },
                    if r + 1 >= rows { r } else { r + 1 },
                );
                let (cp, cn) = if wrap {
                    ((c + cols - 1) % cols, (c + 1) % cols)
                } else {
                    (
                        if c == 0 { c } else { c - 1 },
                        if c + 1 >= cols { c } else { c + 1 },
                    )
                };
                let ts = sub(points[rn][c], points[rp][c]);
                let tc = sub(points[r][cn], points[r][cp]);
                let mut n = cross(ts, tc);
                if dot(n, n) < 1e-12 {
                    n = sub(p, center_hint);
                }
                if flip {
                    n = scale(n, -1.0);
                }
                row_ids.push(self.vert(p, n, uvs[r][c]));
            }
            ids.push(row_ids);
        }
        let last_c = if wrap { cols } else { cols - 1 };
        for r in 0..rows - 1 {
            for c in 0..last_c {
                let c1 = (c + 1) % cols;
                let (a, b, cc, d) = (ids[r][c], ids[r + 1][c], ids[r + 1][c1], ids[r][c1]);
                if flip {
                    self.tri_idx(a, cc, b);
                    self.tri_idx(a, d, cc);
                } else {
                    self.tri_idx(a, b, cc);
                    self.tri_idx(a, cc, d);
                }
            }
        }
    }

    /// Loft ao longo de Z: estações (z, cx, cy, meia-largura, meia-altura,
    /// expoente superelipse — menor = laterais mais planas/angulares).
    fn loft_z(
        &mut self,
        stations: &[(f32, f32, f32, f32, f32, f32)],
        seg: usize,
        zone: [f32; 4],
        cap_zone: Option<[f32; 4]>,
    ) {
        let z_first = stations[0].0;
        let z_span = (z_first - stations[stations.len() - 1].0).abs().max(1e-6);
        let mut points: Vec<Vec<V3>> = Vec::new();
        let mut uvs: Vec<Vec<[f32; 2]>> = Vec::new();
        for &(z, cx, cy, hw, hh, pow) in stations {
            let t = (z_first - z).abs() / z_span;
            let mut row = Vec::new();
            let mut urow = Vec::new();
            for i in 0..=seg {
                let th = i as f32 / seg as f32 * std::f32::consts::TAU;
                let (c, s) = (th.cos(), th.sin());
                let x = cx + hw * c.signum() * c.abs().powf(pow);
                let y = cy + hh * s.signum() * s.abs().powf(pow + 0.15);
                row.push([x, y, z]);
                urow.push(zone_uv(zone, i as f32 / seg as f32, t));
            }
            points.push(row);
            uvs.push(urow);
        }
        let hint = [stations[0].1, stations[0].2, stations[0].0];
        self.grid(&points, &uvs, false, false, hint);
        if let Some(cz) = cap_zone {
            self.cap_loft(stations[0], seg, cz, true);
            self.cap_loft(stations[stations.len() - 1], seg, cz, false);
        }
    }

    fn cap_loft(
        &mut self,
        st: (f32, f32, f32, f32, f32, f32),
        seg: usize,
        zone: [f32; 4],
        front: bool,
    ) {
        let (z, cx, cy, hw, hh, pow) = st;
        let n: V3 = if front { [0.0, 0.0, 1.0] } else { [0.0, 0.0, -1.0] };
        let center = self.vert([cx, cy, z], n, zone_uv(zone, 0.5, 0.5));
        let mut rim = Vec::new();
        for i in 0..=seg {
            let th = i as f32 / seg as f32 * std::f32::consts::TAU;
            let (c, s) = (th.cos(), th.sin());
            let x = cx + hw * c.signum() * c.abs().powf(pow);
            let y = cy + hh * s.signum() * s.abs().powf(pow + 0.15);
            let uv = zone_uv(zone, 0.5 + 0.48 * c, 0.5 + 0.48 * s);
            rim.push(self.vert([x, y, z], n, uv));
        }
        for i in 0..seg {
            if front {
                self.tri_idx(center, rim[i], rim[i + 1]);
            } else {
                self.tri_idx(center, rim[i + 1], rim[i]);
            }
        }
    }

    /// Casca de canopy: arco superior sobre estações (z, cx, cy, hw, hh),
    /// com molduras longitudinais e de extremidade em zona escura.
    fn canopy(&mut self, stations: &[(f32, f32, f32, f32, f32)], phi_max: f32) {
        let cols_glass = 7usize;
        let arc_point = |st: (f32, f32, f32, f32, f32), phi: f32, lift: f32| -> V3 {
            let (z, cx, cy, hw, hh) = st;
            let s = phi.sin();
            [
                cx + (hw + lift) * s.signum() * s.abs().powf(0.8),
                cy + (hh + lift) * phi.cos().powf(0.9),
                z,
            ]
        };
        let build = |b: &mut Builder,
                     sts: &[(f32, f32, f32, f32, f32)],
                     phi0: f32,
                     phi1: f32,
                     lift: f32,
                     zone: [f32; 4],
                     cols: usize| {
            let mut points = Vec::new();
            let mut uvs = Vec::new();
            for (ri, &st) in sts.iter().enumerate() {
                let mut row = Vec::new();
                let mut urow = Vec::new();
                for ci in 0..cols {
                    let t = ci as f32 / (cols - 1) as f32;
                    let phi = lerp(phi0, phi1, t);
                    row.push(arc_point(st, phi, lift));
                    urow.push(zone_uv(
                        zone,
                        t,
                        ri as f32 / (sts.len() - 1).max(1) as f32,
                    ));
                }
                points.push(row);
                uvs.push(urow);
            }
            b.grid(&points, &uvs, false, true, [0.0, 0.0, 0.0]);
        };
        build(self, stations, -phi_max, phi_max, 0.015, Z_GLASS, cols_glass);
        // Molduras: laterais, central e extremidades (faixas estreitas).
        for (p0, p1) in [
            (-phi_max, -phi_max + 0.10),
            (-0.05, 0.05),
            (phi_max - 0.10, phi_max),
        ] {
            build(self, stations, p0, p1, 0.03, Z_DARK, 2);
        }
        for &st in [stations[0], stations[stations.len() - 1]].iter() {
            let dz = 0.055;
            let pair = [
                (st.0 + dz, st.1, st.2, st.3, st.4),
                (st.0 - dz, st.1, st.2, st.3, st.4),
            ];
            build(self, &pair, -phi_max, phi_max, 0.03, Z_DARK, cols_glass);
        }
    }

    /// Cilindro/cônico entre dois pontos, normais suaves, tampas opcionais
    /// com UV em disco (face do pod, cubo da roda, admissão).
    fn cyl_between(
        &mut self,
        p0: V3,
        p1: V3,
        r0: f32,
        r1: f32,
        seg: usize,
        zone: [f32; 4],
        caps: Option<[f32; 4]>,
    ) {
        let axis = norm(sub(p1, p0));
        let helper: V3 = if axis[1].abs() > 0.9 {
            [1.0, 0.0, 0.0]
        } else {
            [0.0, 1.0, 0.0]
        };
        let u = norm(cross(axis, helper));
        let v = cross(u, axis);
        let ring = |c: V3, r: f32| -> Vec<V3> {
            (0..=seg)
                .map(|i| {
                    let th = i as f32 / seg as f32 * std::f32::consts::TAU;
                    add(c, add(scale(u, r * th.cos()), scale(v, r * th.sin())))
                })
                .collect()
        };
        let points = vec![ring(p0, r0), ring(p1, r1)];
        let uvs: Vec<Vec<[f32; 2]>> = (0..2)
            .map(|r| {
                (0..=seg)
                    .map(|i| zone_uv(zone, i as f32 / seg as f32, r as f32))
                    .collect()
            })
            .collect();
        self.grid(&points, &uvs, false, false, p0);
        if let Some(cz) = caps {
            self.disc(p0, scale(axis, -1.0), r0, seg, cz);
            self.disc(p1, axis, r1, seg, cz);
        }
    }

    /// Disco voltado para `axis`, UV em disco dentro da zona.
    fn disc(&mut self, c: V3, axis: V3, r: f32, seg: usize, zone: [f32; 4]) {
        let axis = norm(axis);
        let helper: V3 = if axis[1].abs() > 0.9 {
            [1.0, 0.0, 0.0]
        } else {
            [0.0, 1.0, 0.0]
        };
        let u = norm(cross(axis, helper));
        let v = cross(u, axis);
        let center = self.vert(c, axis, zone_uv(zone, 0.5, 0.5));
        let mut rim = Vec::new();
        for i in 0..=seg {
            let th = i as f32 / seg as f32 * std::f32::consts::TAU;
            let p = add(c, add(scale(u, r * th.cos()), scale(v, r * th.sin())));
            let uv = zone_uv(zone, 0.5 + 0.48 * th.cos(), 0.5 + 0.48 * th.sin());
            rim.push(self.vert(p, axis, uv));
        }
        for i in 0..seg {
            self.tri_idx(center, rim[i + 1], rim[i]);
        }
    }

    /// Esfera/elipsoide suave (torre de sensores, carenagens).
    fn ellipsoid(&mut self, c: V3, r: V3, seg: usize, rings: usize, zone: [f32; 4]) {
        let mut points = Vec::new();
        let mut uvs = Vec::new();
        for ri in 0..=rings {
            let phi = -std::f32::consts::FRAC_PI_2
                + ri as f32 / rings as f32 * std::f32::consts::PI;
            let mut row = Vec::new();
            let mut urow = Vec::new();
            for ci in 0..=seg {
                let th = ci as f32 / seg as f32 * std::f32::consts::TAU;
                row.push([
                    c[0] + r[0] * phi.cos() * th.cos(),
                    c[1] + r[1] * phi.sin(),
                    c[2] + r[2] * phi.cos() * th.sin(),
                ]);
                urow.push(zone_uv(
                    zone,
                    ci as f32 / seg as f32,
                    ri as f32 / rings as f32,
                ));
            }
            points.push(row);
            uvs.push(urow);
        }
        self.grid(&points, &uvs, false, false, c);
    }

    /// Loft de perfil aerodinâmico (pá de rotor, stub wing, estabilizador):
    /// estações (centro, dir_corda, dir_espessura, corda, espessura).
    fn airfoil(
        &mut self,
        stations: &[(V3, V3, V3, f32, f32)],
        zone: [f32; 4],
        flip: bool,
        cap_tip: bool,
    ) {
        // (fração da corda, fração da espessura) — bordo de ataque em +corda.
        const SECTION: [(f32, f32); 7] = [
            (0.50, 0.0),
            (0.28, 0.50),
            (-0.18, 0.42),
            (-0.50, 0.08),
            (-0.50, -0.08),
            (-0.05, -0.50),
            (0.30, -0.42),
        ];
        let mut points = Vec::new();
        let mut uvs = Vec::new();
        for (ri, &(c, chord_dir, thick_dir, chord, thick)) in stations.iter().enumerate() {
            let mut row = Vec::new();
            let mut urow = Vec::new();
            for (ci, &(cf, tf)) in SECTION.iter().enumerate() {
                row.push(add(
                    c,
                    add(scale(chord_dir, cf * chord), scale(thick_dir, tf * thick)),
                ));
                urow.push(zone_uv(
                    zone,
                    ci as f32 / SECTION.len() as f32,
                    ri as f32 / (stations.len() - 1).max(1) as f32,
                ));
            }
            points.push(row);
            uvs.push(urow);
        }
        let hint = stations[0].0;
        self.grid(&points, &uvs, true, flip, hint);
        if cap_tip {
            let last = points[points.len() - 1].clone();
            let c = stations[stations.len() - 1].0;
            let dir = norm(sub(c, stations[stations.len() - 2].0));
            let center = self.vert(c, dir, zone_uv(zone, 0.5, 0.98));
            let mut rim = Vec::new();
            for p in &last {
                rim.push(self.vert(*p, dir, zone_uv(zone, 0.5, 0.98)));
            }
            for i in 0..last.len() {
                let j = (i + 1) % last.len();
                if flip {
                    self.tri_idx(center, rim[i], rim[j]);
                } else {
                    self.tri_idx(center, rim[j], rim[i]);
                }
            }
        }
    }

    /// Prisma de perfil (z,y) extrudado em x (deriva vertical, cortador).
    /// UV lateral mapeia o bbox do perfil na zona — stencil legível dos
    /// dois lados (u invertido na face esquerda).
    fn prism_zy(
        &mut self,
        profile: &[(f32, f32)],
        x0: f32,
        x1: f32,
        zone_side: [f32; 4],
        zone_edge: [f32; 4],
    ) {
        let (mut zmin, mut zmax, mut ymin, mut ymax) = (f32::MAX, f32::MIN, f32::MAX, f32::MIN);
        for &(z, y) in profile {
            zmin = zmin.min(z);
            zmax = zmax.max(z);
            ymin = ymin.min(y);
            ymax = ymax.max(y);
        }
        let cz = profile.iter().map(|p| p.0).sum::<f32>() / profile.len() as f32;
        let cy = profile.iter().map(|p| p.1).sum::<f32>() / profile.len() as f32;
        let uv_of = |z: f32, y: f32, right: bool| -> [f32; 2] {
            let tz = (z - zmin) / (zmax - zmin).max(1e-6);
            let ty = (y - ymin) / (ymax - ymin).max(1e-6);
            // Face direita: leitura do nariz (+z) para a cauda (-z).
            let u = if right { 1.0 - tz } else { tz };
            zone_uv(zone_side, u, 1.0 - ty)
        };
        for (x, right) in [(x1, true), (x0, false)] {
            let n: V3 = if right { [1.0, 0.0, 0.0] } else { [-1.0, 0.0, 0.0] };
            let center = self.vert([x, cy, cz], n, uv_of(cz, cy, right));
            let mut rim = Vec::new();
            for &(z, y) in profile {
                rim.push(self.vert([x, y, z], n, uv_of(z, y, right)));
            }
            for i in 0..profile.len() {
                let j = (i + 1) % profile.len();
                if right {
                    self.tri_idx(center, rim[j], rim[i]);
                } else {
                    self.tri_idx(center, rim[i], rim[j]);
                }
            }
        }
        for i in 0..profile.len() {
            let j = (i + 1) % profile.len();
            let (z_a, y_a) = profile[i];
            let (z_b, y_b) = profile[j];
            self.quad_zone(
                [[x0, y_a, z_a], [x1, y_a, z_a], [x1, y_b, z_b], [x0, y_b, z_b]],
                zone_edge,
            );
        }
    }

    fn build(self) -> (MeshSoA, Vec<(&'static str, usize)>) {
        (
            MeshSoA {
                positions: self.positions,
                normals: self.normals,
                uvs: self.uvs,
                indices: self.indices,
            },
            self.checkpoints,
        )
    }
}

// ---------------------------------------------------------------------------
// Ruído determinístico (hash inteiro, sem RNG de sistema) — mesmo caminho
// provado em forge_barrel/forge_vehicles.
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
// Apache de guerra — montagem por sistemas (checkpoints de tris por sistema)
// ---------------------------------------------------------------------------

fn build_apache() -> (MeshSoA, Vec<(&'static str, usize)>) {
    let mut b = Builder::new();

    // --- Fuselagem loftada + cone de cauda (estações nariz -> cauda) ---
    // (z, cx, cy, meia-largura, meia-altura, expoente) — laterais planas
    // e dorso angular são a assinatura do AH-64, não tubo redondo.
    b.loft_z(
        &[
            (6.45, 0.0, 1.78, 0.16, 0.40, 0.75),
            (6.05, 0.0, 1.82, 0.52, 0.60, 0.68),
            (5.35, 0.0, 1.88, 0.76, 0.76, 0.62),
            (4.45, 0.0, 1.98, 0.87, 0.86, 0.60),
            (3.45, 0.0, 2.08, 0.94, 0.94, 0.60),
            (2.30, 0.0, 2.16, 1.01, 1.00, 0.62),
            (1.00, 0.0, 2.20, 1.04, 1.02, 0.64),
            (-0.60, 0.0, 2.16, 0.97, 0.96, 0.66),
            (-2.10, 0.0, 2.12, 0.80, 0.82, 0.70),
            (-3.60, 0.0, 2.18, 0.54, 0.62, 0.75),
            (-5.20, 0.0, 2.34, 0.35, 0.48, 0.80),
            (-6.80, 0.0, 2.54, 0.24, 0.42, 0.85),
            (-7.75, 0.0, 2.68, 0.15, 0.36, 0.90),
        ],
        14,
        Z_BODY,
        Some(Z_DARK),
    );
    b.checkpoint("fuselagem+cauda");

    // --- Cockpit tandem escalonado: artilheiro à frente/baixo, piloto
    // atrás/acima, vidros com molduras reais ---
    b.canopy(
        &[
            (5.62, 0.0, 1.88, 0.68, 0.68),
            (5.05, 0.0, 1.94, 0.80, 0.78),
            (4.55, 0.0, 2.00, 0.86, 0.84),
        ],
        1.12,
    );
    b.canopy(
        &[
            (4.42, 0.0, 2.12, 0.88, 0.96),
            (3.85, 0.0, 2.18, 0.92, 1.02),
            (3.28, 0.0, 2.22, 0.94, 1.04),
        ],
        1.12,
    );
    // Cortadores de fio (WSPS) acima e abaixo do cockpit.
    b.prism_zy(
        &[(4.95, 2.86), (4.55, 3.28), (4.38, 2.90)],
        -0.035,
        0.035,
        Z_DARK,
        Z_DARK,
    );
    b.prism_zy(
        &[(5.15, 1.18), (4.60, 1.20), (4.78, 0.82)],
        -0.035,
        0.035,
        Z_DARK,
        Z_DARK,
    );
    b.checkpoint("cockpit tandem");

    // --- Sensores do nariz: TADS (bola grande) + PNVS (torreta acima) ---
    b.ellipsoid([0.0, 1.62, 6.28], [0.34, 0.36, 0.38], 10, 6, Z_DARK);
    b.disc([0.13, 1.66, 6.62], [0.25, 0.05, 1.0], 0.13, 10, Z_LENS);
    b.disc([-0.15, 1.52, 6.60], [-0.3, -0.1, 1.0], 0.10, 10, Z_LENS);
    b.ellipsoid([0.0, 2.42, 5.95], [0.24, 0.22, 0.30], 8, 5, Z_BODY);
    b.disc([0.0, 2.44, 6.24], [0.0, 0.05, 1.0], 0.12, 10, Z_LENS);
    // Sondas de dados de ar nas laterais do nariz.
    for sx in [-1.0f32, 1.0] {
        b.cyl_between(
            [sx * 0.72, 2.05, 5.55],
            [sx * 0.92, 2.10, 6.05],
            0.025,
            0.012,
            6,
            Z_METAL,
            None,
        );
    }
    b.checkpoint("sensores nariz");

    // --- Canhão M230 de queixo: torre, berço, cano, calha de munição ---
    b.ellipsoid([0.0, 1.02, 5.30], [0.30, 0.26, 0.42], 8, 5, Z_DARK);
    b.box3([0.0, 1.06, 5.62], [0.30, 0.34, 0.55], Z_METAL);
    b.cyl_between(
        [0.0, 1.00, 5.80],
        [0.0, 0.88, 7.45],
        0.062,
        0.048,
        10,
        Z_METAL,
        Some(Z_DARK),
    );
    b.cyl_between(
        [0.0, 0.90, 7.18],
        [0.0, 0.88, 7.45],
        0.075,
        0.075,
        10,
        Z_DARK,
        None,
    );
    // Calha flexível de munição subindo pela lateral direita.
    b.cyl_between([0.28, 1.05, 5.25], [0.78, 1.45, 4.55], 0.09, 0.09, 8, Z_DARK, None);
    b.cyl_between([0.78, 1.45, 4.55], [0.88, 1.80, 3.90], 0.09, 0.09, 8, Z_DARK, None);
    b.checkpoint("canhao M230");

    // --- Naceles de motor: loft, admissão com lábio, escape lateral ---
    for sx in [-1.0f32, 1.0] {
        b.loft_z(
            &[
                (2.75, sx * 0.98, 2.92, 0.30, 0.34, 0.70),
                (2.30, sx * 1.02, 2.96, 0.44, 0.46, 0.65),
                (0.90, sx * 1.04, 2.98, 0.47, 0.48, 0.65),
                (-0.55, sx * 0.98, 2.94, 0.42, 0.44, 0.70),
                (-1.25, sx * 0.88, 2.88, 0.30, 0.34, 0.75),
            ],
            10,
            Z_BODY,
            Some(Z_EXHAUST),
        );
        // Admissão frontal escura com lábio metálico.
        b.disc([sx * 0.98, 2.92, 2.77], [0.0, 0.0, 1.0], 0.27, 12, Z_DARK);
        b.cyl_between(
            [sx * 0.98, 2.92, 2.72],
            [sx * 0.98, 2.92, 2.82],
            0.31,
            0.29,
            12,
            Z_METAL,
            None,
        );
        // Escape lateral inclinado (supressor IR) com boca fuliginosa.
        b.cyl_between(
            [sx * 1.38, 3.02, -0.55],
            [sx * 1.62, 3.22, -1.05],
            0.20,
            0.23,
            10,
            Z_EXHAUST,
            Some(Z_EXHAUST),
        );
    }
    // Doghouse / carenagem da transmissão e grade do cooler.
    b.loft_z(
        &[
            (2.55, 0.0, 3.02, 0.52, 0.30, 0.70),
            (1.55, 0.0, 3.12, 0.62, 0.36, 0.65),
            (0.35, 0.0, 3.10, 0.60, 0.36, 0.65),
            (-0.85, 0.0, 2.98, 0.46, 0.28, 0.72),
        ],
        12,
        Z_BODY,
        Some(Z_DARK),
    );
    b.box3([0.0, 3.42, -0.35], [0.72, 0.10, 0.85], Z_CHAFF);
    b.checkpoint("motores+transmissao");

    // --- Stub wings + armamento: pod de foguetes interno, Hellfire fora ---
    for sx in [-1.0f32, 1.0] {
        // Asa curta afilada com leve diedro.
        let wing = [
            ([sx * 0.75, 2.02, 0.55], [0.0, 0.0, 1.0], [0.0, 1.0, 0.0], 1.55, 0.20),
            ([sx * 1.85, 2.10, 0.52], [0.0, 0.0, 1.0], [0.0, 1.0, 0.0], 1.38, 0.16),
            ([sx * 2.85, 2.20, 0.48], [0.0, 0.0, 1.0], [0.0, 1.0, 0.0], 1.12, 0.12),
        ];
        b.airfoil(&wing, Z_BODY, sx < 0.0, true);
        // Pilone + pod M261 (19 tubos na face pintada, aro real).
        b.box3([sx * 1.62, 1.86, 0.55], [0.16, 0.34, 1.05], Z_DARK);
        b.cyl_between(
            [sx * 1.62, 1.52, -0.62],
            [sx * 1.62, 1.52, 1.72],
            0.30,
            0.30,
            14,
            Z_POD,
            Some(Z_PODFACE),
        );
        b.cyl_between(
            [sx * 1.62, 1.52, 1.66],
            [sx * 1.62, 1.52, 1.78],
            0.315,
            0.30,
            14,
            Z_DARK,
            None,
        );
        // Lançador Hellfire: trilho + 2 mísseis (buscador, corpo, aletas).
        b.box3([sx * 2.52, 1.92, 0.55], [0.52, 0.16, 1.55], Z_DARK);
        for dx in [-0.17f32, 0.17] {
            let mx = sx * 2.52 + dx;
            b.cyl_between(
                [mx, 1.66, -0.28],
                [mx, 1.66, 1.18],
                0.095,
                0.095,
                10,
                Z_MISSILE,
                Some(Z_DARK),
            );
            b.cyl_between(
                [mx, 1.66, 1.16],
                [mx, 1.66, 1.34],
                0.095,
                0.035,
                10,
                Z_LENS,
                Some(Z_LENS),
            );
            // Aletas traseiras em cruz (quads dupla-face) + asas médias.
            for (fx, fy) in [(1.0f32, 0.0f32), (-1.0, 0.0), (0.0, 1.0), (0.0, -1.0)] {
                let root = [mx + fx * 0.08, 1.66 + fy * 0.08, -0.10];
                let tip = [mx + fx * 0.24, 1.66 + fy * 0.24, -0.30];
                let tip2 = [mx + fx * 0.24, 1.66 + fy * 0.24, -0.02];
                let root2 = [mx + fx * 0.08, 1.66 + fy * 0.08, 0.16];
                b.quad_zone([root, tip, tip2, root2], Z_MISSILE);
                b.quad_zone([root2, tip2, tip, root], Z_MISSILE);
            }
        }
    }
    b.checkpoint("stub wings+armamento");

    // --- Trem de pouso: sponsons, pernas, rodas principais e de cauda ---
    for sx in [-1.0f32, 1.0] {
        b.loft_z(
            &[
                (3.55, sx * 0.90, 1.22, 0.20, 0.26, 0.75),
                (2.85, sx * 0.98, 1.18, 0.30, 0.34, 0.70),
                (1.85, sx * 0.98, 1.18, 0.30, 0.34, 0.70),
                (1.15, sx * 0.88, 1.24, 0.20, 0.26, 0.75),
            ],
            8,
            Z_BODY,
            Some(Z_DARK),
        );
        // Perna oleo inclinada + arrasto.
        b.cyl_between(
            [sx * 1.02, 1.28, 2.75],
            [sx * 1.28, 0.46, 2.62],
            0.075,
            0.06,
            8,
            Z_METAL,
            None,
        );
        b.cyl_between(
            [sx * 0.95, 1.05, 2.05],
            [sx * 1.26, 0.52, 2.58],
            0.045,
            0.045,
            8,
            Z_DARK,
            None,
        );
        // Roda: pneu + cubo (disco com UV de cubo metálico).
        b.cyl_between(
            [sx * 1.13, 0.44, 2.62],
            [sx * 1.43, 0.44, 2.62],
            0.44,
            0.44,
            14,
            Z_TIRE,
            Some(Z_METAL),
        );
        // Degrau e alça de acesso ao cockpit.
        b.box3([sx * 1.06, 0.92, 3.85], [0.30, 0.06, 0.42], Z_DARK);
    }
    // Roda de cauda com garfo.
    b.cyl_between([0.0, 2.05, -6.55], [0.0, 0.42, -6.85], 0.055, 0.045, 8, Z_METAL, None);
    b.cyl_between([-0.11, 0.28, -6.88], [0.11, 0.28, -6.88], 0.28, 0.28, 12, Z_TIRE, Some(Z_METAL));
    b.checkpoint("trem de pouso");

    // --- Cauda: deriva com stencil, estabilizador, rotor em X ---
    b.prism_zy(
        &[
            (-6.45, 2.42),
            (-7.02, 3.98),
            (-7.72, 3.92),
            (-7.88, 2.58),
            (-7.30, 2.38),
        ],
        -0.075,
        0.075,
        Z_WARN,
        Z_BODY,
    );
    // Estabilizador horizontal móvel no cone.
    for sx in [-1.0f32, 1.0] {
        let stab = [
            ([sx * 0.18, 2.62, -6.15], [0.0, 0.0, 1.0], [0.0, 1.0, 0.0], 0.95, 0.11),
            ([sx * 1.72, 2.66, -6.22], [0.0, 0.0, 1.0], [0.0, 1.0, 0.0], 0.72, 0.08),
        ];
        b.airfoil(&stab, Z_BODY, sx < 0.0, true);
    }
    // Rotor de cauda (lado esquerdo, 4 pás em X) + caixa de transmissão.
    b.ellipsoid([-0.20, 3.30, -7.42], [0.20, 0.30, 0.34], 8, 5, Z_BODY);
    b.cyl_between([-0.34, 3.30, -7.42], [-0.52, 3.30, -7.42], 0.11, 0.13, 10, Z_DARK, Some(Z_METAL));
    for k in 0..4 {
        let ang = std::f32::consts::FRAC_PI_4 + k as f32 * std::f32::consts::FRAC_PI_2;
        let dir: V3 = [0.0, ang.sin(), ang.cos()];
        let chord_dir: V3 = [0.0, ang.cos(), -ang.sin()];
        let hub: V3 = [-0.54, 3.30, -7.42];
        let blade = [
            (add(hub, scale(dir, 0.14)), chord_dir, [1.0, 0.0, 0.0], 0.30, 0.055),
            (add(hub, scale(dir, 1.38)), chord_dir, [1.0, 0.0, 0.0], 0.21, 0.035),
        ];
        // flip: corda x espessura aponta contra a direção da pá.
        b.airfoil(&blade, Z_ROTOR, false, true);
        b.box_basis(
            add(hub, scale(dir, 0.16)),
            scale(chord_dir, 0.16),
            [-0.055, 0.0, 0.0],
            scale(dir, 0.13),
            Z_DARK,
        );
    }
    b.checkpoint("cauda+rotor cauda");

    // --- Rotor principal: mastro, pratos, cubo, 4 pás com droop ---
    b.cyl_between([0.0, 3.30, 1.05], [0.0, 3.98, 1.05], 0.11, 0.10, 10, Z_METAL, None);
    b.cyl_between([0.0, 3.52, 1.05], [0.0, 3.60, 1.05], 0.34, 0.34, 12, Z_DARK, None);
    b.cyl_between([0.0, 3.68, 1.05], [0.0, 3.76, 1.05], 0.30, 0.30, 12, Z_METAL, Some(Z_DARK));
    b.ellipsoid([0.0, 4.02, 1.05], [0.34, 0.16, 0.34], 10, 5, Z_DARK);
    for k in 0..4 {
        // Pás a 25° do eixo para a silhueta clássica de preview (nenhuma
        // pá alinhada escondendo a fuselagem no primeiro quadro).
        let ang = 0.30 + k as f32 * std::f32::consts::FRAC_PI_2;
        let dir: V3 = [ang.cos(), 0.0, ang.sin()];
        let chord_dir: V3 = [-ang.sin(), 0.0, ang.cos()];
        let hub: V3 = [0.0, 4.04, 1.05];
        let blade = [
            (add(hub, scale(dir, 0.42)), chord_dir, [0.0, 1.0, 0.0], 0.54, 0.085),
            (
                add(add(hub, scale(dir, 2.60)), [0.0, -0.10, 0.0]),
                chord_dir,
                [0.0, 1.0, 0.0],
                0.53,
                0.070,
            ),
            (
                add(add(hub, scale(dir, 5.10)), [0.0, -0.26, 0.0]),
                chord_dir,
                [0.0, 1.0, 0.0],
                0.50,
                0.058,
            ),
            (
                add(add(hub, scale(dir, 7.30)), [0.0, -0.48, 0.0]),
                chord_dir,
                [0.0, 1.0, 0.0],
                0.42,
                0.045,
            ),
        ];
        b.airfoil(&blade, Z_ROTOR, false, true);
        // Punho da pá + link de passo.
        b.box_basis(
            add(hub, scale(dir, 0.38)),
            scale(chord_dir, 0.20),
            [0.0, -0.085, 0.0],
            scale(dir, 0.24),
            Z_DARK,
        );
        let link_top = add(add(hub, scale(dir, 0.34)), scale(chord_dir, 0.22));
        let link_bot = [
            link_top[0],
            3.72,
            link_top[2],
        ];
        b.cyl_between(link_bot, [link_top[0], 3.98, link_top[2]], 0.022, 0.022, 6, Z_METAL, None);
    }
    b.checkpoint("rotor principal");

    // --- Detalhes de guerra: chaff/flare, antenas, APU, luzes ---
    for sx in [-1.0f32, 1.0] {
        // Dispensadores na traseira da fuselagem (grade pintada).
        b.box3([sx * 0.92, 1.78, -1.85], [0.14, 0.52, 0.85], Z_CHAFF);
        b.box3([sx * 0.86, 2.52, -2.45], [0.12, 0.36, 0.62], Z_CHAFF);
        // Antena lâmina sob o cone + antena de fio na deriva.
        b.prism_zy(
            &[(-4.35, 1.78), (-4.85, 1.80), (-4.62, 1.42)],
            sx * 0.02 - 0.03,
            sx * 0.02 + 0.03,
            Z_DARK,
            Z_DARK,
        );
    }
    b.cyl_between([0.0, 3.95, -7.55], [0.0, 4.28, -7.72], 0.018, 0.008, 6, Z_DARK, None);
    // Escape da APU e grelha lateral esquerda.
    b.cyl_between([-0.82, 2.30, -1.55], [-1.02, 2.36, -1.85], 0.09, 0.10, 8, Z_EXHAUST, Some(Z_EXHAUST));
    // Farol de busca sob o nariz + luz de formação no cone.
    b.ellipsoid([0.42, 1.18, 5.72], [0.13, 0.13, 0.16], 8, 4, Z_DARK);
    b.disc([0.42, 1.16, 5.87], [0.1, -0.25, 1.0], 0.09, 8, Z_LENS);
    b.checkpoint("detalhes");

    b.build()
}


// ---------------------------------------------------------------------------
// Atlas baseColor 512² por zonas: oliva de guerra, painéis/rebites,
// desgaste, fuligem, vidro, tubos do pod, lentes, stencil KR-57/DANGER
// ---------------------------------------------------------------------------

fn lerp3(a: [f64; 3], b: [f64; 3], t: f64) -> [f64; 3] {
    [
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
    ]
}

const ZONES: [[f32; 4]; 13] = [
    Z_BODY, Z_DARK, Z_GLASS, Z_ROTOR, Z_METAL, Z_POD, Z_PODFACE, Z_MISSILE, Z_TIRE, Z_LENS,
    Z_EXHAUST, Z_CHAFF, Z_WARN,
];

fn zone_local(u: f64, v: f64) -> (usize, f64, f64) {
    for (i, z) in ZONES.iter().enumerate() {
        if u >= z[0] as f64 && u <= z[2] as f64 && v >= z[1] as f64 && v <= z[3] as f64 {
            return (
                i,
                (u - z[0] as f64) / (z[2] - z[0]) as f64,
                (v - z[1] as f64) / (z[3] - z[1]) as f64,
            );
        }
    }
    (0, u, v)
}

/// Linha de painel + rebites: grade regular dentro da zona.
fn panel_line(lu: f64, lv: f64, nu: f64, nv: f64) -> (f64, f64) {
    let du = (lu * nu).fract();
    let dv = (lv * nv).fract();
    let line_u: f64 = if du < 0.035 || du > 0.965 { 1.0 } else { 0.0 };
    let line_v: f64 = if dv < 0.035 || dv > 0.965 { 1.0 } else { 0.0 };
    // Rebites: pontos espaçados ao longo das linhas.
    let rivet_u: f64 = if line_u > 0.0 && (lv * nv * 14.0).fract() < 0.30 {
        1.0
    } else {
        0.0
    };
    let rivet_v: f64 = if line_v > 0.0 && (lu * nu * 14.0).fract() < 0.30 {
        1.0
    } else {
        0.0
    };
    (line_u.max(line_v), rivet_u.max(rivet_v))
}

fn paint_texture() -> Vec<u8> {
    let mut px = vec![0u8; TEX * TEX * 3];
    let olive = [94.0, 98.0, 68.0];
    let olive_dark = [58.0, 62.0, 44.0];
    let dust = [128.0, 116.0, 88.0];
    let rust = [138.0, 82.0, 46.0];
    for y in 0..TEX {
        let v = y as f64 / TEX as f64;
        for x in 0..TEX {
            let u = x as f64 / TEX as f64;
            let (zone, lu, lv) = zone_local(u, v);
            let n_big = fbm(u * 10.0, v * 10.0, SEED);
            let n_fine = fbm(u * 72.0, v * 72.0, SEED + 500);
            let streak = fbm(u * 140.0, v * 7.0, SEED + 900);
            let mut col = match zone {
                // Corpo: oliva de guerra desgastado, painéis e rebites,
                // poeira assentada, escorrido e ferrugem pontual.
                0 => {
                    let mut c = lerp3(olive_dark, olive, (n_big * 1.8).clamp(0.0, 1.0));
                    c = lerp3(c, dust, ((n_big - 0.52) * 2.6).clamp(0.0, 1.0) * 0.45);
                    c = lerp3(c, rust, ((n_fine - 0.62) * 3.4).clamp(0.0, 1.0) * 0.55);
                    let drip = ((streak - 0.58) * 3.2).clamp(0.0, 1.0);
                    c = lerp3(c, [38.0, 36.0, 28.0], drip * 0.38);
                    let (line, rivet) = panel_line(lu, lv, 14.0, 18.0);
                    c = lerp3(c, [30.0, 32.0, 24.0], line * 0.55);
                    lerp3(c, [150.0, 148.0, 128.0], rivet * 0.35)
                }
                // Preto fosco (molduras, cubos, trilhos) com desgaste.
                1 => {
                    let mut c = lerp3([24.0, 25.0, 24.0], [52.0, 54.0, 50.0], n_fine);
                    c = lerp3(c, dust, ((n_big - 0.55) * 2.4).clamp(0.0, 1.0) * 0.35);
                    let (line, _) = panel_line(lu, lv, 6.0, 6.0);
                    lerp3(c, [12.0, 12.0, 12.0], line * 0.5)
                }
                // Vidro tandem: azul-esverdeado profundo, reflexo diagonal.
                2 => {
                    let grad = (1.0 - lv) * 0.55 + lu * 0.25;
                    let mut c = lerp3([10.0, 20.0, 26.0], [46.0, 72.0, 80.0], grad);
                    let refl = ((lu * 1.4 + lv * 0.7 - 0.85).abs() < 0.10) as i32 as f64;
                    c = lerp3(c, [150.0, 184.0, 196.0], refl * 0.45);
                    let refl2 = ((lu * 1.4 + lv * 0.7 - 1.35).abs() < 0.05) as i32 as f64;
                    lerp3(c, [160.0, 196.0, 206.0], refl2 * 0.4)
                }
                // Pás: cinza-escuro erodido, faixa amarela de ponta (lv->1).
                3 => {
                    let mut c = lerp3([34.0, 36.0, 36.0], [66.0, 68.0, 64.0], n_fine);
                    c = lerp3(c, dust, ((n_big - 0.5) * 2.2).clamp(0.0, 1.0) * 0.3);
                    if lv > 0.965 {
                        c = lerp3([168.0, 138.0, 42.0], [196.0, 164.0, 60.0], n_fine);
                    }
                    if lv < 0.045 {
                        c = lerp3(c, [120.0, 44.0, 34.0], 0.75);
                    }
                    c
                }
                // Gunmetal: canhão, mastros, pernas — riscos de metal vivo.
                4 => {
                    let mut c = lerp3([52.0, 54.0, 56.0], [104.0, 106.0, 104.0], n_fine);
                    let scratch = if (fbm(u * 160.0, v * 22.0, SEED + 41) - 0.5).abs() < 0.014 {
                        0.8
                    } else {
                        0.0
                    };
                    c = lerp3(c, [186.0, 188.0, 182.0], scratch);
                    lerp3(c, rust, ((n_big - 0.6) * 3.0).clamp(0.0, 1.0) * 0.4)
                }
                // Pod de foguetes: oliva com faixas e desgaste de trilho.
                5 => {
                    let mut c = lerp3(olive_dark, olive, (n_big * 1.7).clamp(0.0, 1.0));
                    if (lv * 5.0).fract() < 0.07 {
                        c = lerp3(c, [34.0, 36.0, 28.0], 0.7);
                    }
                    c = lerp3(c, dust, ((n_fine - 0.55) * 2.6).clamp(0.0, 1.0) * 0.4);
                    let (line, rivet) = panel_line(lu, lv, 10.0, 5.0);
                    c = lerp3(c, [30.0, 32.0, 24.0], line * 0.5);
                    lerp3(c, [150.0, 148.0, 128.0], rivet * 0.3)
                }
                // Face do pod: 19 bocas de tubo (centro + anéis 6 + 12).
                6 => {
                    let mut c = lerp3([44.0, 46.0, 38.0], [70.0, 72.0, 56.0], n_fine);
                    let (dx, dy) = (lu - 0.5, lv - 0.5);
                    let r = (dx * dx + dy * dy).sqrt();
                    if r > 0.475 {
                        c = [26.0, 27.0, 24.0];
                    }
                    let mut tube = 0.0f64;
                    let mut rim = 0.0f64;
                    for ring in 0..3 {
                        let (count, rr) = [(1usize, 0.0f64), (6, 0.145), (12, 0.29)][ring];
                        for i in 0..count {
                            let a = i as f64 / count as f64 * std::f64::consts::TAU
                                + ring as f64 * 0.26;
                            let (cx, cy) = (0.5 + rr * a.cos(), 0.5 + rr * a.sin());
                            let d = ((lu - cx).powi(2) + (lv - cy).powi(2)).sqrt();
                            if d < 0.052 {
                                tube = 1.0;
                            } else if d < 0.068 {
                                rim = 1.0;
                            }
                        }
                    }
                    c = lerp3(c, [128.0, 126.0, 108.0], rim * 0.8);
                    lerp3(c, [8.0, 8.0, 8.0], tube)
                }
                // Hellfire: oliva claro, faixas de ogiva/motor, stencil.
                7 => {
                    let mut c = lerp3([96.0, 98.0, 72.0], [124.0, 124.0, 94.0], n_big);
                    if (0.78..0.84).contains(&lv) {
                        c = [172.0, 142.0, 44.0]; // faixa amarela (ogiva viva)
                    }
                    if (0.16..0.21).contains(&lv) {
                        c = [128.0, 84.0, 44.0]; // faixa marrom (motor)
                    }
                    if (lv * 8.0).fract() < 0.05 {
                        c = lerp3(c, [40.0, 42.0, 32.0], 0.65);
                    }
                    lerp3(c, dust, ((n_fine - 0.58) * 2.6).clamp(0.0, 1.0) * 0.35)
                }
                // Pneu: banda de rodagem gasta + poeira.
                8 => {
                    let tread = ((lu * 90.0 + (lv * 6.0).sin() * 2.0).sin() * 0.5 + 0.5) * 16.0;
                    let g = 24.0 + n_fine * 22.0 + tread;
                    let mut c = [g, g * 0.97, g * 0.92];
                    c = lerp3(c, dust, ((n_big - 0.52) * 2.4).clamp(0.0, 1.0) * 0.4);
                    c
                }
                // Lentes: vidro óptico com brilho deslocado e anéis.
                9 => {
                    let (dx, dy) = (lu - 0.5, lv - 0.5);
                    let r = (dx * dx + dy * dy).sqrt() * 2.0;
                    let mut c = lerp3([30.0, 58.0, 86.0], [6.0, 10.0, 18.0], r.clamp(0.0, 1.0));
                    if (r - 0.72).abs() < 0.05 || (r - 0.45).abs() < 0.04 {
                        c = lerp3(c, [120.0, 160.0, 190.0], 0.55);
                    }
                    let glint = ((lu - 0.36).powi(2) + (lv - 0.34).powi(2)).sqrt();
                    lerp3(c, [220.0, 240.0, 250.0], ((0.16 - glint) * 5.0).clamp(0.0, 1.0) * 0.9)
                }
                // Escape: fuligem central, têmpera azul/roxa, ferrugem.
                10 => {
                    let (dx, dy) = (lu - 0.5, lv - 0.5);
                    let r = (dx * dx + dy * dy).sqrt() * 2.0;
                    let mut c = lerp3([10.0, 10.0, 10.0], [66.0, 58.0, 52.0], r.clamp(0.0, 1.0));
                    c = lerp3(c, [84.0, 68.0, 74.0], ((r - 0.55).abs() < 0.14) as i32 as f64 * 0.35);
                    lerp3(c, rust, ((n_big - 0.55) * 2.8).clamp(0.0, 1.0) * 0.5)
                }
                // Chaff/flare + grelhas: células escuras com aro.
                11 => {
                    let mut c = lerp3([58.0, 60.0, 46.0], [84.0, 86.0, 64.0], n_big);
                    let cu = (lu * 6.0).fract();
                    let cv = (lv * 5.0).fract();
                    let cell = if (0.16..0.84).contains(&cu) && (0.16..0.84).contains(&cv) {
                        1.0
                    } else {
                        0.0
                    };
                    c = lerp3(c, [22.0, 22.0, 20.0], cell * 0.78);
                    lerp3(c, dust, ((n_fine - 0.6) * 2.6).clamp(0.0, 1.0) * 0.3)
                }
                // Cauda/stencil: oliva com painéis (texto desenhado depois).
                _ => {
                    let mut c = lerp3(olive_dark, olive, (n_big * 1.8).clamp(0.0, 1.0));
                    c = lerp3(c, dust, ((n_big - 0.52) * 2.6).clamp(0.0, 1.0) * 0.4);
                    let (line, rivet) = panel_line(lu, lv, 5.0, 5.0);
                    c = lerp3(c, [30.0, 32.0, 24.0], line * 0.55);
                    lerp3(c, [150.0, 148.0, 128.0], rivet * 0.35)
                }
            };
            let grain = (n_fine - 0.47) * 9.0;
            let i = (y * TEX + x) * 3;
            for ch in 0..3 {
                col[ch] = (col[ch] + grain).clamp(0.0, 255.0);
                px[i + ch] = ((col[ch] / 6.0).round() * 6.0) as u8;
            }
        }
    }
    // Stencils gastos: fuselagem (lado direito, u~0), cauda e rotor.
    // Fuselagem/míssil: UV u=circunferência, v=comprimento — stencil
    // rotacionado para ler do nariz para a cauda na lateral direita.
    let bx = (Z_BODY[0] * TEX as f32) as usize + 6;
    let by = ((Z_BODY[1] + (Z_BODY[3] - Z_BODY[1]) * 0.30) * TEX as f32) as usize;
    draw_stencil_along(&mut px, "KR-57", bx, by, 4, [206.0, 202.0, 182.0]);
    // Deriva: texto dentro da silhueta do perfil em UV (banda média).
    let wx = (Z_WARN[0] * TEX as f32) as usize;
    let wy = (Z_WARN[1] * TEX as f32) as usize;
    draw_stencil(&mut px, "KR-57", wx + 30, wy + 42, 3, [216.0, 212.0, 192.0]);
    draw_stencil(&mut px, "DANGER", wx + 38, wy + 68, 2, [206.0, 120.0, 52.0]);
    let mx = (Z_MISSILE[0] * TEX as f32) as usize + 6;
    let my = ((Z_MISSILE[1] + (Z_MISSILE[3] - Z_MISSILE[1]) * 0.38) * TEX as f32) as usize;
    draw_stencil_along(&mut px, "KR", mx, my, 2, [40.0, 42.0, 32.0]);
    px
}

const GLYPH: &[(&str, [&str; 5])] = &[
    ("K", ["#..#", "#.#.", "##..", "#.#.", "#..#"]),
    ("R", ["##..", "#..#", "##..", "#.#.", "#..#"]),
    ("-", ["....", "....", "###.", "....", "...."]),
    ("5", ["####", "#...", "###.", "...#", "###."]),
    ("7", ["####", "...#", "..#.", ".#..", ".#.."]),
    ("D", ["##..", "#..#", "#..#", "#..#", "##.."]),
    ("A", [".##.", "#..#", "####", "#..#", "#..#"]),
    ("N", ["#..#", "##.#", "#.##", "#..#", "#..#"]),
    ("G", [".###", "#...", "#.##", "#..#", ".##."]),
    ("E", ["####", "#...", "###.", "#...", "####"]),
];

fn draw_stencil(
    px: &mut [u8],
    text: &str,
    ox: usize,
    oy: usize,
    scale: usize,
    ink: [f64; 3],
) {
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
                        if x >= TEX || y >= TEX || hash2(x as i64, y as i64, SEED + 77) < 0.28 {
                            continue;
                        }
                        let i = (y * TEX + x) * 3;
                        for ch in 0..3 {
                            px[i + ch] = (px[i + ch] as f64 * 0.22 + ink[ch] * 0.78) as u8;
                        }
                    }
                }
            }
        }
    }
}

/// Stencil ao longo do comprimento: avanço do texto em +v (pixel y),
/// topo da letra em +u (pixel x) — leitura nariz->cauda na lateral.
fn draw_stencil_along(
    px: &mut [u8],
    text: &str,
    ox: usize,
    oy: usize,
    scale: usize,
    ink: [f64; 3],
) {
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
                        let x = ox + (4 - ry) * scale + dx;
                        let y = oy + (gi * 5 + rx) * scale + dy;
                        if x >= TEX || y >= TEX || hash2(x as i64, y as i64, SEED + 77) < 0.28 {
                            continue;
                        }
                        let i = (y * TEX + x) * 3;
                        for ch in 0..3 {
                            px[i + ch] = (px[i + ch] as f64 * 0.22 + ink[ch] * 0.78) as u8;
                        }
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

fn signed_volume(mesh: &MeshSoA) -> f64 {
    let mut vol = 0.0f64;
    for tri in mesh.indices.chunks_exact(3) {
        let a = mesh.positions[tri[0] as usize];
        let b = mesh.positions[tri[1] as usize];
        let c = mesh.positions[tri[2] as usize];
        vol += dot(a, cross(b, c)) as f64 / 6.0;
    }
    vol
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

    let (mesh, checkpoints) = build_apache();
    let mut prev = 0usize;
    for (name, cumulative) in &checkpoints {
        println!("FORGE SISTEMA {name}: {} tris", cumulative - prev);
        prev = *cumulative;
    }
    let tris_lod0 = mesh.tri_count();
    println!("FORGE Apache LOD0 bruto: {tris_lod0} tris, {} vértices", mesh.positions.len());

    // Sanidade geométrica antes de otimizar: winding, normais, UVs.
    let vol = signed_volume(&mesh);
    check(vol > 20.0, "apache_volume_assinado", format!("{vol:.1} m3 (winding para fora)"));
    let bad_normals = mesh
        .normals
        .iter()
        .filter(|n| (dot(**n, **n).sqrt() - 1.0).abs() > 0.01)
        .count();
    check(bad_normals == 0, "apache_normais_unitarias", format!("{bad_normals} ruins"));
    let bad_uv = mesh
        .uvs
        .iter()
        .filter(|uv| uv[0] < 0.0 || uv[0] > 1.0 || uv[1] < 0.0 || uv[1] > 1.0)
        .count();
    check(bad_uv == 0, "apache_uv_no_atlas", format!("{bad_uv} fora de [0,1]"));
    let degenerate = mesh
        .indices
        .chunks_exact(3)
        .filter(|t| {
            let a = mesh.positions[t[0] as usize];
            let b = mesh.positions[t[1] as usize];
            let c = mesh.positions[t[2] as usize];
            dot(cross(sub(b, a), sub(c, a)), cross(sub(b, a), sub(c, a))) < 1e-12
        })
        .count();
    println!("FORGE Apache triângulos degenerados (polos): {degenerate}");

    let png = encode_png_rgb(&paint_texture(), TEX, TEX);
    std::fs::write(out_dir.join("SM_Apache_basecolor.png"), &png).expect("escrever .png");

    let forge = |mesh: &MeshSoA| -> (Vec<u8>, Vec<usize>) {
        let mesh = optimize_for_gpu(mesh);
        let lods = lod_chain(&mesh, "SM_Apache", DEFAULT_LOD_RATIOS, 32).expect("lod_chain");
        let tris: Vec<usize> = lods.iter().map(|l| l.mesh.tri_count()).collect();
        let entries: Vec<(&str, &MeshSoA)> =
            lods.iter().map(|l| (l.name.as_str(), &l.mesh)).collect();
        let material = AssetMaterial {
            name: "M_Apache",
            base_color_png: &png,
            metallic: 0.28,
            roughness: 0.64,
        };
        (
            encode_glb_asset(&entries, &material).expect("encode_glb_asset"),
            tris,
        )
    };
    let (glb, tris) = forge(&mesh);
    let (glb2, _) = forge(&mesh);
    check(
        glb == glb2,
        "SM_Apache_determinismo",
        format!("fnv1a {:#018x}", fnv1a(&glb)),
    );
    check(
        tris[0] <= 3500,
        "SM_Apache_orcamento_tris_lod0",
        format!("{} tris (teto hero G100 3500, max 2 instancias)", tris[0]),
    );
    check(
        tris.windows(2).all(|w| w[1] <= w[0]),
        "SM_Apache_lod_monotonico",
        format!("{tris:?}"),
    );
    let (doc, meshes) = decode_glb_multi(&glb).expect("decode round-trip");
    check(
        meshes.len() == 4,
        "SM_Apache_roundtrip_lods",
        format!("{} meshes", meshes.len()),
    );
    check(
        doc["materials"].as_array().map(|a| a.len()) == Some(1),
        "SM_Apache_um_material",
        "1 material PBR",
    );
    let (min_p, max_p) = meshes[0].1.bounds().expect("bounds");
    check(
        min_p[1].abs() < 0.02 && max_p[1] <= 4.45,
        "SM_Apache_pivo_base_altura",
        format!(
            "x {:.2}..{:.2} y {:.3}..{:.3} z {:.2}..{:.2} m",
            min_p[0], max_p[0], min_p[1], max_p[1], min_p[2], max_p[2]
        ),
    );
    check(
        (max_p[0] - min_p[0]) > 13.5 && (max_p[0] - min_p[0]) < 15.5,
        "SM_Apache_rotor_real",
        format!("envergadura do rotor {:.2} m (AH-64: 14,63)", max_p[0] - min_p[0]),
    );
    std::fs::write(out_dir.join("SM_Apache.glb"), &glb).expect("escrever .glb");
    println!(
        "FORGE ASSET SM_Apache.glb {} bytes | tris LOD {:?} | textura {}x{} PNG {} bytes",
        glb.len(),
        tris,
        TEX,
        TEX,
        png.len()
    );
    println!("FORGE ALL PASS");
}
