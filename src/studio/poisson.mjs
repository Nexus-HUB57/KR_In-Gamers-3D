// Forge3D Studio · amostragem Poisson-disk determinística — nativo, zero deps
//
// Engenharia reversa de Hyper3D/hyper3d (src/renderer/utils/PoissonDiskSampler.ts):
// o renderer original usa uma tabela pré-computada de 256 pontos Poisson para
// jitter estocástico (sombras suaves, dispersão de reflexos) sem clumping.
// A Studio reproduz o que a camada FAZ — amostras uniformes com distância
// mínima garantida — via algoritmo de Bridson (2007), determinístico com o
// PRNG mulberry32 já padrão no repo (camada agêntica), sem tabela fixa.

import { mulberry32 } from '../agentic/channels.mjs';

// Bridson: por qualquer ponto da lista aceita-se até k candidatos dentro do
// anel [radius, 2·radius]; um background grid (célula = radius/√2) torna a
// checagem de vizinhança O(1) amortizado.
export function poissonDisk({ width, height, radius, seed = 0, k = 30, maxPoints = 4096 } = {}) {
  if (!(width > 0 && height > 0)) throw new RangeError('width/height precisam ser > 0');
  if (!(radius > 0)) throw new RangeError('radius precisa ser > 0');
  if (!Number.isInteger(seed)) throw new TypeError('seed precisa ser inteiro');

  const cell = radius / Math.SQRT2;
  const gw = Math.ceil(width / cell);
  const gh = Math.ceil(height / cell);
  const grid = new Int32Array(gw * gh).fill(-1); // índice do ponto na célula
  const points = [];
  const active = [];

  const rand = mulberry32(seed);

  const fits = (x, y) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return false;
    const gx = Math.floor(x / cell);
    const gy = Math.floor(y / cell);
    const x0 = Math.max(0, gx - 2);
    const x1 = Math.min(gw - 1, gx + 2);
    const y0 = Math.max(0, gy - 2);
    const y1 = Math.min(gh - 1, gy + 2);
    for (let yy = y0; yy <= y1; yy++) {
      for (let xx = x0; xx <= x1; xx++) {
        const idx = grid[yy * gw + xx];
        if (idx < 0) continue;
        const p = points[idx];
        const dx = p.x - x;
        const dy = p.y - y;
        if (dx * dx + dy * dy < radius * radius) return false;
      }
    }
    return true;
  };

  const addPoint = (x, y) => {
    points.push({ x, y });
    active.push(points.length - 1);
    grid[Math.floor(y / cell) * gw + Math.floor(x / cell)] = points.length - 1;
  };

  // semente determinística: primeiro ponto no centro
  addPoint(width / 2, height / 2);

  while (active.length > 0 && points.length < maxPoints) {
    // índice aleatório na lista ativa (determinístico pelo PRNG)
    const ai = Math.floor(rand() * active.length);
    const base = points[active[ai]];
    let placed = false;
    for (let attempt = 0; attempt < k; attempt++) {
      const ang = rand() * Math.PI * 2;
      const dist = radius * (1 + rand()); // [radius, 2·radius]
      const x = base.x + Math.cos(ang) * dist;
      const y = base.y + Math.sin(ang) * dist;
      if (fits(x, y)) {
        addPoint(x, y);
        placed = true;
        break;
      }
    }
    if (!placed) {
      active.splice(ai, 1); // sem vizinho válido: ponto sai da lista ativa
    }
  }
  return { points, seed, radius, width, height };
}

// Distância mínima real entre amostras (prova do contrato no teste).
export function minDistance(points) {
  let min = Infinity;
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      const dx = points[i].x - points[j].x;
      const dy = points[i].y - points[j].y;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < min) min = d;
    }
  }
  return min;
}
