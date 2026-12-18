// ZFORGE 3D — Primitivas paramétricas (ZGK/primitives)
// Unidades em metros, convenção destro, CCW = face frontal (glTF).
// Catálogo: plane, box, uvSphere, cylinder, cone, capsule, torus, lathe, pivot.

import { Mesh } from '../core/mesh.js';

/** Plano XZ (normal +Y). */
export function plane({ w = 1, d = 1, seg = 1 } = {}) {
  const m = new Mesh('plane');
  const n = Math.max(1, seg | 0);
  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      const u = i / n, v = j / n;
      m.addVertex(-w / 2 + u * w, 0, -d / 2 + v * d, 0, 1, 0, u, v);
    }
  }
  const row = n + 1;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * row + i, b = a + 1, c = a + row, d = c + 1;
      m.addQuad(a, c, d, b); // CCW visto de cima (+Y)
    }
  }
  return m;
}

/** Caixa centrada na origem (24 vértices — normais duras). */
export function box({ w = 1, h = 1, d = 1 } = {}) {
  const m = new Mesh('box');
  const x = w / 2, y = h / 2, z = d / 2;
  const face = (corners, n, us) => {
    const base = m.vertexCount;
    corners.forEach((c, i) => m.addVertex(c[0], c[1], c[2], n[0], n[1], n[2], us[i][0], us[i][1]));
    m.addQuad(base, base + 1, base + 2, base + 3);
  };
  face([[-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z]], [0, 0, 1],
    [[0, 0], [1, 0], [1, 1], [0, 1]]);
  face([[x, -y, -z], [-x, -y, -z], [-x, y, -z], [x, y, -z]], [0, 0, -1],
    [[0, 0], [1, 0], [1, 1], [0, 1]]);
  face([[x, -y, z], [x, -y, -z], [x, y, -z], [x, y, z]], [1, 0, 0],
    [[0, 0], [1, 0], [1, 1], [0, 1]]);
  face([[-x, -y, -z], [-x, -y, z], [-x, y, z], [-x, y, -z]], [-1, 0, 0],
    [[0, 0], [1, 0], [1, 1], [0, 1]]);
  face([[-x, y, z], [x, y, z], [x, y, -z], [-x, y, -z]], [0, 1, 0],
    [[0, 0], [1, 0], [1, 1], [0, 1]]);
  face([[-x, -y, -z], [x, -y, -z], [x, -y, z], [-x, -y, z]], [0, -1, 0],
    [[0, 0], [1, 0], [1, 1], [0, 1]]);
  return m;
}

/** Esfera UV (polos em ±Y). widthSeg/heightSeg controlam a densidade. */
export function uvSphere({ r = 0.5, widthSeg = 16, heightSeg = 8 } = {}) {
  const m = new Mesh('sphere');
  const ws = Math.max(3, widthSeg | 0), hs = Math.max(2, heightSeg | 0);
  for (let j = 0; j <= hs; j++) {
    const phi = (j / hs) * Math.PI;
    const y = r * Math.cos(phi), ring = r * Math.sin(phi);
    for (let i = 0; i <= ws; i++) {
      const th = (i / ws) * Math.PI * 2;
      const nx = Math.sin(phi) * Math.cos(th), nz = Math.sin(phi) * Math.sin(th);
      m.addVertex(ring * Math.cos(th), y, ring * Math.sin(th),
        nx, Math.cos(phi), nz, i / ws, 1 - j / hs);
    }
  }
  const row = ws + 1;
  for (let j = 0; j < hs; j++) {
    for (let i = 0; i < ws; i++) {
      const a = j * row + i, b = a + 1, c = a + row, d = c + 1;
      m.addTri(a, b, c);
      m.addTri(b, d, c);
    }
  }
  return m;
}

/** Cilindro (rTop=0 => cone implícito via `cone`). */
export function cylinder({ rTop = 0.5, rBot = 0.5, h = 1, radial = 12, capTop = true, capBot = true } = {}) {
  const m = new Mesh('cylinder');
  const n = Math.max(3, radial | 0);
  const rt = Math.max(0, rTop), rb = Math.max(0, rBot);
  const yT = h / 2, yB = -h / 2;
  for (let i = 0; i <= n; i++) {
    const th = (i / n) * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
    m.addVertex(rb * c, yB, rb * s, c, 0, s, i / n, 0);
  }
  for (let i = 0; i <= n; i++) {
    const th = (i / n) * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
    m.addVertex(rt * c, yT, rt * s, c, 0, s, i / n, 1);
  }
  const bot = (i) => i, top = (i) => (n + 1) + i;
  for (let i = 0; i < n; i++) {
    m.addQuad(bot(i), top(i), top(i + 1), bot(i + 1));
  }
  if (capBot && rb > 0) {
    const c0 = m.vertexCount;
    m.addVertex(0, yB, 0, 0, -1, 0, 0.5, 0.5);
    for (let i = 0; i <= n; i++) {
      const th = (i / n) * Math.PI * 2;
      m.addVertex(rb * Math.cos(th), yB, rb * Math.sin(th), 0, -1, 0,
        0.5 + 0.5 * Math.cos(th), 0.5 - 0.5 * Math.sin(th));
    }
    for (let i = 0; i < n; i++) m.addTri(c0, c0 + 1 + i + 1, c0 + 1 + i);
  }
  if (capTop && rt > 0) {
    const c0 = m.vertexCount;
    m.addVertex(0, yT, 0, 0, 1, 0, 0.5, 0.5);
    for (let i = 0; i <= n; i++) {
      const th = (i / n) * Math.PI * 2;
      m.addVertex(rt * Math.cos(th), yT, rt * Math.sin(th), 0, 1, 0,
        0.5 + 0.5 * Math.cos(th), 0.5 - 0.5 * Math.sin(th));
    }
    for (let i = 0; i < n; i++) m.addTri(c0, c0 + 1 + i, c0 + 1 + i + 1);
  }
  return m;
}

export function cone({ r = 0.5, h = 1, radial = 12 } = {}) {
  const m = new Mesh('cone');
  const n = Math.max(3, radial | 0), yT = h / 2, yB = -h / 2;
  const apex = m.addVertex(0, yT, 0, 0, 1, 0, 0.5, 0.5);
  for (let i = 0; i <= n; i++) {
    const th = (i / n) * Math.PI * 2;
    m.addVertex(r * Math.cos(th), yB, r * Math.sin(th), Math.cos(th), 0, Math.sin(th), i / n, 0);
  }
  for (let i = 0; i < n; i++) m.addTri(apex, 1 + i + 1, 1 + i); // winding p/ fora (lateral do cone)
  const c0 = m.vertexCount;
  m.addVertex(0, yB, 0, 0, -1, 0, 0.5, 0.5);
  for (let i = 0; i <= n; i++) {
    const th = (i / n) * Math.PI * 2;
    m.addVertex(r * Math.cos(th), yB, r * Math.sin(th), 0, -1, 0,
      0.5 + 0.5 * Math.cos(th), 0.5 - 0.5 * Math.sin(th));
  }
  for (let i = 0; i < n; i++) m.addTri(c0, c0 + 1 + i, c0 + 1 + i + 1);
  m.recalcNormals();
  return m;
}

/**
 * Sólido de revolução em torno de +Y.
 * Perfil: array de pontos [x, y] ordenados de BAIXO para CIMA (y crescente).
 * Winding corrigido automaticamente pelo sinal do volume (teorema da divergência).
 */
export function lathe({ profile = [], radial = 12 } = {}) {
  const m = new Mesh('lathe');
  const n = Math.max(3, radial | 0);
  const P = profile.filter((p) => Array.isArray(p) && p.length >= 2);
  if (P.length < 2) throw new Error('lathe: perfil precisa de >= 2 pontos [x, y]');
  for (let j = 0; j < P.length; j++) {
    for (let i = 0; i <= n; i++) {
      const th = (i / n) * Math.PI * 2;
      m.addVertex(P[j][0] * Math.cos(th), P[j][1], P[j][0] * Math.sin(th),
        0, 0, 0, i / n, j / (P.length - 1));
    }
  }
  const row = n + 1;
  for (let j = 0; j < P.length - 1; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * row + i, b = a + 1, c = a + row, d = c + 1;
      m.addQuad(a, c, d, b);
    }
  }
  fixWinding(m);
  m.recalcNormals();
  return m;
}

/** Cápsula (cilindro + calotas esféricas) construída via lathe. */
export function capsule({ r = 0.5, h = 1, radial = 12, rings = 4 } = {}) {
  const body = Math.max(0, h - 2 * r); // altura da parte cilíndrica
  const yBot = -(body / 2 + r);        // polo inferior
  const nr = Math.max(2, rings | 0);
  const P = [[0.0001, yBot]];
  // hemisfério inferior: ângulo de -90° (polo) até 0° (equador)
  for (let i = 1; i <= nr; i++) {
    const a = -Math.PI / 2 + (i / (nr + 1)) * (Math.PI / 2);
    P.push([r * Math.cos(a), yBot + r * (1 + Math.sin(a))]);
  }
  P.push([r, -body / 2]);
  P.push([r, body / 2]);
  // hemisfério superior: 0° (equador) até +90° (polo)
  for (let i = 0; i <= nr; i++) {
    const a = (i / (nr + 1)) * (Math.PI / 2);
    P.push([r * Math.cos(a), body / 2 + r * Math.sin(a)]);
  }
  P.push([0.0001, body / 2 + r]);
  return lathe({ profile: P, radial });
}

/** Toro: anel principal em torno de +Y, tubo de raio `tube`. */
export function torus({ r = 0.5, tube = 0.15, radialSeg = 12, tubeSeg = 8 } = {}) {
  const m = new Mesh('torus');
  const rs = Math.max(3, radialSeg | 0), ts = Math.max(3, tubeSeg | 0);
  for (let j = 0; j <= rs; j++) {
    const th = (j / rs) * Math.PI * 2;
    for (let i = 0; i <= ts; i++) {
      const ph = (i / ts) * Math.PI * 2;
      const cx = Math.cos(th), sx = Math.sin(th);
      const rr = r + tube * Math.cos(ph);
      m.addVertex(rr * cx, tube * Math.sin(ph), rr * sx,
        Math.cos(ph) * cx, Math.sin(ph), Math.cos(ph) * sx,
        j / rs, i / ts);
    }
  }
  const row = ts + 1;
  for (let j = 0; j < rs; j++) {
    for (let i = 0; i < ts; i++) {
      const a = j * row + i, b = a + 1, c = a + row, d = c + 1;
      m.addTri(a, b, c);
      m.addTri(b, d, c);
    }
  }
  return m;
}

/**
 * Corrige winding global pelo sinal do volume assinado
 * (V = Σ a·(b×c)/6 sobre as faces). V < 0 => sólido com faces invertidas.
 */
export function fixWinding(m) {
  let vol = 0;
  const idx = m.indices, p = m.positions;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    vol += (p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) -
      p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) +
      p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c])) / 6;
  }
  if (vol < 0) {
    for (let t = 0; t < idx.length; t += 3) {
      const tmp = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = tmp;
    }
  }
  return m;
}
