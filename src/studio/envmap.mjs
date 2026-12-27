// Forge3D Studio · prefilter de environment maps (HDRI/cubemap) — nativo, zero deps
//
// Engenharia reversa de Hyper3D/hyper3d-envmapgen (yvt, 2017): o original usa
// LTASG (local tangent space approximate spherical Gaussian) — blur esférico
// gaussiano em tempo LINEAR para pré-filtrar envmaps por roughness (mips PBR).
// Aqui traduzimos o que a camada FAZ (convenção do CÉREBRO): kernel gaussiano
// idêntico (exp(-0.5·(i/σ)²) normalizado) + passes separáveis por face do
// cubemap, com sigma derivado da roughness. A aproximação separável é
// declarada: LTASG exato usa espaço tangente por texel; para a receita de
// lighting da Studio o blur separável por face preserva o contrato (energia,
// monotonia da roughness) sem dependências externas.
//
// Otimizações ForgeOpt O6 (saída BYTE A BYTE idêntica — gates comprovam):
//   · cache do kernel gaussiano por (radius|sigma) — um cubemap de 6 faces
//     reusa o mesmo σ, então 6 cálculos viram 1 (+5 cache hits);
//   · índices com wrap pré-computados por pixel de borda — o interior da face
//     (caso dominante) nem entra no módulo; acumulação na MESMA ordem k
//     ascendente preserva a aritmética de ponto flutuante bit a bit.

// 6 faces do cubemap, ordem glTF/DDS: PX, NX, PY, NY, PZ, NZ.
export const CUBE_FACES = ['px', 'nx', 'py', 'ny', 'pz', 'nz'];

// Cache do kernel: chave `radius|sigma` (sigma entra por toFixed(12) para
// chave estável). O array em cache é TRATADO COMO SOMENTE LEITURA pelos
// passes de blur (nenhum call site muta o kernel — contrato documentado).
const __kernelCache = new Map();
const __kernelCacheStats = { hits: 0, misses: 0 };

export function kernelCacheStats() {
  return { size: __kernelCache.size, hits: __kernelCacheStats.hits, misses: __kernelCacheStats.misses };
}

// Kernel gaussiano — MESMA fórmula de ltasgblur.rs (linha 23):
// v[i] = exp(-0.5 · (i / σ)²), normalizado pela soma.
export function gaussianKernel(radius, sigma) {
  if (!Number.isInteger(radius) || radius < 0) throw new TypeError('radius precisa ser inteiro >= 0');
  if (!(sigma > 0)) throw new TypeError('sigma precisa ser > 0');
  const key = `${radius}|${sigma.toFixed(12)}`;
  const cached = __kernelCache.get(key);
  if (cached) {
    __kernelCacheStats.hits += 1;
    return cached;
  }
  __kernelCacheStats.misses += 1;
  const v = [];
  for (let i = -radius; i <= radius; i++) {
    v.push(Math.exp(-0.5 * (i / sigma) ** 2));
  }
  const sum = v.reduce((a, b) => a + b, 0);
  for (let i = 0; i < v.length; i++) v[i] /= sum;
  __kernelCache.set(key, v);
  return v;
}

// Raio padrão do kernel: 3σ (cobre ~99,7% da gaussiana) — piso 1 para σ>0.
export function radiusForSigma(sigma) {
  if (!(sigma > 0)) throw new TypeError('sigma precisa ser > 0');
  return Math.max(1, Math.ceil(sigma * 3));
}

// Roughness PBR (0 = espelho, 1 = difuso) → σ do prefilter, em texels.
// Mapeamento declarado: σ linear na roughness² (energia espalha quadratica-
// mente no difuso), teto maxSigma no LOD mais grosso do envmap.
export function roughnessToSigma(roughness, { maxSigma = 8 } = {}) {
  if (!(roughness >= 0 && roughness <= 1)) throw new RangeError('roughness precisa estar em [0, 1]');
  const r = roughness ** 2;
  return Math.max(0.5, r * maxSigma); // piso 0.5: kernel mínimo útil
}

// Pass 1D com wrap nas bordas. Otimização: para pixels INTERIORES (caso
// dominante) os índices são contíguos (base + k·step), sem módulo por tap;
// só pixels de borda usam o caminho com wrap. A ordem de acumulação por
// (pixel, canal) permanece k ascendente → aritmética idêntica à versão
// ingênua (mesmos bytes de saída, provado nos gates).
function blurPass1D(src, dst, size, channels, kernel, horizontal) {
  const r = (kernel.length - 1) / 2;
  const rowBytes = size * channels;
  const step = horizontal ? channels : rowBytes; // avanço por tap (x ou y)
  for (let y = 0; y < size; y++) {
    const row = y * rowBytes;
    for (let x = 0; x < size; x++) {
      const pixel = row + x * channels;
      const edge = horizontal ? (x < r || x + r >= size) : (y < r || y + r >= size);
      if (!edge) {
        // interior: taps contíguos base + k·step, ordem k ascendente preservada
        const base = pixel - r * step;
        for (let c = 0; c < channels; c++) {
          let acc = 0;
          for (let k = 0; k < kernel.length; k++) {
            acc += src[base + k * step + c] * kernel[k];
          }
          dst[pixel + c] = Math.min(255, Math.max(0, Math.round(acc)));
        }
      } else {
        // borda: taps caem fora da face → wrap com módulo (comportamento original)
        for (let c = 0; c < channels; c++) {
          let acc = 0;
          for (let k = -r; k <= r; k++) {
            let sx = x;
            let sy = y;
            if (horizontal) sx = (x + k + size) % size; // wrap nas bordas da face
            else sy = (y + k + size) % size;
            acc += src[(sy * size + sx) * channels + c] * kernel[k + r];
          }
          dst[pixel + c] = Math.min(255, Math.max(0, Math.round(acc)));
        }
      }
    }
  }
}

// Blur separável de UMA face RGBA8 (linear-time: 2 passes em vez de kernel 2D).
// data: Uint8Array(size·size·4) — modifica nada, devolve cópia filtrada.
export function prefilterFace({ data, size, sigma, channels = 4 }) {
  if (!(data instanceof Uint8Array)) throw new TypeError('data precisa ser Uint8Array');
  if (data.length !== size * size * channels) throw new RangeError(`esperado ${size * size * channels} bytes`);
  const radius = radiusForSigma(sigma);
  const kernel = gaussianKernel(radius, sigma);
  const tmp = new Uint8Array(data.length);
  const out = new Uint8Array(data.length);
  blurPass1D(data, tmp, size, channels, kernel, true);
  blurPass1D(tmp, out, size, channels, kernel, false);
  return { data: out, radius, sigma };
}

// Prefilter do cubemap inteiro para uma roughness: aplica o blur nas 6 faces.
// faces: { px, nx, py, ny, pz, nz } → Uint8Array(size·size·4) cada.
// Determinístico: mesma entrada → mesmos bytes (gate da Studio).
export function prefilterCubemap({ faces, size, roughness, maxSigma = 8 }) {
  const keys = Object.keys(faces);
  if (keys.length !== 6 || keys.some((k) => !CUBE_FACES.includes(k))) {
    throw new TypeError(`esperado 6 faces: ${CUBE_FACES.join(', ')}`);
  }
  const sigma = roughnessToSigma(roughness, { maxSigma });
  const out = {};
  for (const f of CUBE_FACES) {
    out[f] = prefilterFace({ data: faces[f], size, sigma }).data;
  }
  return { faces: out, sigma, radius: radiusForSigma(sigma) };
}

// Mip chain de prefilter: uma face por degrau de roughness (0, .25, .5, .75, 1)
// — o que o motor consome como mips de reflexão PBR.
export function prefilterMipChain({ faces, size, levels = [0, 0.25, 0.5, 0.75, 1], maxSigma = 8 }) {
  return levels.map((roughness) => {
    const r = prefilterCubemap({ faces, size, roughness, maxSigma });
    return { roughness, sigma: r.sigma, radius: r.radius, faces: r.faces };
  });
}
