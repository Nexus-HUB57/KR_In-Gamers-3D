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

// ── Distância mínima entre amostras ──────────────────────────────────────────
// O5 (ForgeOpt): grade espacial adaptativa — exata e determinística, mesma
// resposta bit a bit da referência O(n²) (below), típica O(n·k) em vez de O(n²).
// Corretude: um passo com célula c encontra TODO par com |Δ| ≤ c (vizinhança
// 3×3); quando c ≥ d* (par mais próximo), esse par é comparado e o resultado
// é d*. Loop: refinamento c = √melhor ≥ d* → passo seguinte é exato; parada
// quando célula ≥ melhor distância (melhor = d* comprovado). Sem aleatoriedade.
export function minDistance(points) {
  const n = points.length;
  if (n < 2) return Infinity;

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    const p = points[i];
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const spanX = maxX - minX;
  const spanY = maxY - minY;
  const diagSq = spanX * spanX + spanY * spanY;
  if (!(diagSq > 0)) return 0; // todos os pontos coincidem (caixa degenerada)
  const diag = Math.sqrt(diagSq);

  let bestSq = Infinity;
  let cell = diag / 16; // célula inicial pequena (≤ 4 alargamentos até diag)
  let grid = null;
  let gw = 0;
  let gh = 0;

  const build = () => {
    gw = Math.max(1, Math.floor(spanX / cell) + 1);
    gh = Math.max(1, Math.floor(spanY / cell) + 1);
    grid = new Array(gw * gh);
    for (let i = 0; i < grid.length; i++) grid[i] = [];
  };

  // Um passo: varre os pontos na ordem, confere vizinhança 3×3 de células
  // (apenas pontos já inseridos — cada par no máximo uma vez) e insere.
  const pass = () => {
    build();
    for (let i = 0; i < n; i++) {
      const p = points[i];
      let gx = Math.floor((p.x - minX) / cell);
      let gy = Math.floor((p.y - minY) / cell);
      gx = Math.max(0, Math.min(gw - 1, gx));
      gy = Math.max(0, Math.min(gh - 1, gy));
      const x0 = Math.max(0, gx - 1), x1 = Math.min(gw - 1, gx + 1);
      const y0 = Math.max(0, gy - 1), y1 = Math.min(gh - 1, gy + 1);
      for (let yy = y0; yy <= y1; yy++) {
        const row = yy * gw;
        for (let xx = x0; xx <= x1; xx++) {
          const bucket = grid[row + xx];
          for (let b = 0; b < bucket.length; b++) {
            const q = points[bucket[b]];
            const dx = q.x - p.x;
            const dy = q.y - p.y;
            const dSq = dx * dx + dy * dy;
            if (dSq < bestSq) bestSq = dSq;
          }
        }
      }
      grid[gy * gw + gx].push(i);
    }
  };

  for (;;) {
    pass();
    if (bestSq === 0) return 0; // pontos coincidentes: não há menor
    if (bestSq === Infinity) {
      cell *= 2; // nenhum par dentro do alcance: alarga (≤ 4× até diag)
      continue;
    }
    if (cell >= Math.sqrt(bestSq)) break; // célula ≥ melhor ≥ d* → resultado exato
    cell = Math.sqrt(bestSq); // refine: próximo passo é exato (célula ≥ d*)
  }
  return Math.sqrt(bestSq);
}

// Referência O(n²) original — mantida como ORÁCULO de equivalência para os
// gates do ForgeOpt (mesma resposta bit a bit da versão com grade espacial).
export function minDistanceNaive(points) {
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
