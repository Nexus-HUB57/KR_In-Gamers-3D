// Forge3D Studio · auditor de GLBs — o contrato de asset executável
//
// Duplica em Node o que o jogo cobra no caminho web (game-runtime
// test/forge3d-barril-cigkv.test.js — orçamento G100) e o que as convenções
// hard-written (hardwriten/conventions.md, regras 9-17) exigem. Um lado
// valida o que o outro exporta: nomenclatura duplicada proposital.
//
// Checa, por arquivo .glb:
//   regra 13 — chunks alinhados a 4 (JSON pad 0x20, BIN pad 0x00),
//              min/max obrigatórios no POSITION;
//   regra 15 — asset.generator = "forge3d-glb-export";
//   regra 16 — malhas vazias / índices fora do intervalo = erro de export;
//   regra 10 — cadeia LOD `<Asset>_LOD0..3` monotônica, hero prop ≤ 2000
//              tris no LOD0, 1 material, textura ≤ 512²; aeronave hero
//              com teto próprio declarado em ASSET_BUDGET_OVERRIDES;
//   regra 09 — prefixo SM_ (estática) nos nós;
//   regra 02 — pivô na base (min_y ≈ 0; glTF é Y-up) — desvio > 2 cm é WARN.

import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const GLB_MAGIC = 0x46546c67; // 'glTF'
const CHUNK_JSON = 0x4e4f534a; // 'JSON'
const CHUNK_BIN = 0x004e4942; // 'BIN\0'

// Orçamento G100 — teto provado no moto g(100) (aprendizados 2026-12-17).
export const G100_BUDGETS = {
  trisLod0: 2000,
  materials: 1,
  textureMaxEdge: 512,
  lodCount: 4,
  pivotToleranceM: 0.02,
  lodRatioMin: 0.3, // banda de razão LOD(n+1)/LOD(n) aceitável (regra 10: 0.5/0.25/0.12 nominal)
  lodRatioMax: 0.75,
};

// Tetos por asset de classe distinta do prop repetido. Cada override é
// nomeado e justificado; asset sem override segue no teto de prop.
// SM_Apache: aeronave hero, máx. 2 instâncias simultâneas em cena —
// cortar para 2.000 tris achataria tandem/pods/sensores (o "brinquedo"
// reprovado por Lucas em 2026-12-24). LODs 100/50/25/12% seguem valendo.
export const ASSET_BUDGET_OVERRIDES = {
  SM_Apache: { trisLod0: 3500 },
  // SM_Ossada_Toracica_Arukheea: peça central hero do cemitério de
  // baleias (máx. 1-2 instâncias), 14,5 m de caixa torácica completa —
  // cortar para 2.000 tris apagaria pares de costelas/processos e
  // voltaria ao "ossada do Roblox" reprovado por Lucas em 2026-12-25.
  SM_Ossada_Toracica_Arukheea: { trisLod0: 3500 },
  // SM_LanchaDesembarque_Arukheea: transporte hero do desembarque de
  // Arukheea (Higgins, primeiro artefato da Ponte SERE, nome EVA
  // RUGEBALEPOKABIMIPA), teto 3.500 do convite da ponte; LOD0 medido
  // 2.066 tris (casco 1.712 + rampa articulada 354), frota de 10
  // instâncias em 2 draws instanciados no jogo — cortar para 2.000
  // apagaria nervuras/fenda da rampa que Lucas cobra na leitura G100.
  SM_LanchaDesembarque_Arukheea: { trisLod0: 3500 },
};

export function budgetsFor(name, budgets = G100_BUDGETS) {
  const key = String(name).replace(/\.glb$/i, '');
  const override = ASSET_BUDGET_OVERRIDES[key];
  return override && budgets === G100_BUDGETS ? { ...budgets, ...override } : budgets;
}

// Lê e valida o container GLB (header + chunk JSON + chunk BIN).
export function parseGlb(buffer) {
  const errors = [];
  if (buffer.length < 20 || buffer.readUInt32LE(0) !== GLB_MAGIC) {
    throw new TypeError('arquivo não é GLB (magic glTF ausente)');
  }
  if (buffer.readUInt32LE(4) !== 2) errors.push('versão glTF ≠ 2');
  const totalLen = buffer.readUInt32LE(8);
  if (totalLen !== buffer.length) errors.push(`tamanho do header (${totalLen}) ≠ arquivo (${buffer.length})`);

  const jsonLen = buffer.readUInt32LE(12);
  if (buffer.readUInt32LE(16) !== CHUNK_JSON) throw new TypeError('chunk JSON ausente');
  const jsonEnd = 20 + jsonLen;
  const doc = JSON.parse(buffer.subarray(20, jsonEnd).toString('utf8'));

  // regra 13: JSON pad com 0x20
  let jsonPadOk = true;
  for (let i = jsonEnd; i < jsonEnd + ((4 - (jsonLen % 4)) % 4); i++) {
    if (buffer[i] !== 0x20) jsonPadOk = false;
  }
  if (!jsonPadOk) errors.push('padding do chunk JSON não usa 0x20 (regra 13)');

  // chunk BIN
  let bin = null;
  if (jsonEnd + 8 <= buffer.length) {
    const binLen = buffer.readUInt32LE(jsonEnd);
    if (buffer.readUInt32LE(jsonEnd + 4) !== CHUNK_BIN) errors.push('chunk BIN ausente');
    else {
      bin = buffer.subarray(jsonEnd + 8, jsonEnd + 8 + binLen);
      // regra 13: BIN pad com 0x00
      for (let i = binLen - ((binLen % 4) ? binLen % 4 : 0); i < binLen; i++) {
        if (bin[i] !== 0x00) { errors.push('padding do chunk BIN não usa 0x00 (regra 13)'); break; }
      }
    }
  }
  return { doc, bin, errors };
}

// Tamanho do PNG embutido (IHDR após a assinatura de 8 bytes).
function pngSize(bytes, offset) {
  if (offset + 24 > bytes.length) return null;
  if (bytes.readUInt32BE(offset) !== 0x89504e47) return null;
  return { width: bytes.readUInt32BE(offset + 16), height: bytes.readUInt32BE(offset + 20) };
}

// Auditoria completa de um GLB contra as convenções + orçamento G100.
// Retorna { name, ok, errors[], warns[], stats } — determinístico (sem timestamps).
export function auditGlb(buffer, { name = 'asset', budgets = G100_BUDGETS } = {}) {
  budgets = budgetsFor(name, budgets);
  const errors = [];
  const warns = [];
  let doc = null;
  let bin = null;
  try {
    const parsed = parseGlb(buffer);
    doc = parsed.doc;
    bin = parsed.bin;
    errors.push(...parsed.errors);
  } catch (err) {
    errors.push(`container GLB inválido: ${err.message ?? err}`);
  }
  if (!doc) {
    // regra 16: arquivo inválido é ERRO explícito — nunca silencioso
    return { name, ok: false, errors, warns, stats: null };
  }

  const generator = doc.asset?.generator ?? '';
  // regra 15 (exportador nativo) ou SDK agêntico (assembleGltf)
  if (!generator.startsWith('forge3d-glb-export') && !generator.startsWith('Studio-Forge3D')) {
    errors.push(`generator '${generator}' fora do contrato (regra 15)`);
  }

  const materials = doc.materials ?? [];
  if (materials.length !== budgets.materials) {
    errors.push(`${materials.length} materiais — esperado ${budgets.materials} (1 draw call por instância)`);
  }

  // textura embutida 512² (PNG)
  let texture = null;
  for (const img of doc.images ?? []) {
    const bv = doc.bufferViews?.[img.bufferView];
    if (!bv || !bin) continue;
    const sz = pngSize(bin, bv.byteOffset ?? 0);
    if (sz) {
      texture = sz;
      if (img.mimeType && img.mimeType !== 'image/png') warns.push(`textura ${img.mimeType} — esperado PNG`);
      if (sz.width > budgets.textureMaxEdge || sz.height > budgets.textureMaxEdge) {
        errors.push(`textura ${sz.width}x${sz.height} > ${budgets.textureMaxEdge}²`);
      }
    }
  }
  if (!texture && (doc.images ?? []).length > 0) warns.push('imagem não-PNG embutida, tamanho desconhecido');
  if (!(doc.images ?? []).length) warns.push('sem textura embutida (asset sem material visual?)');

  // cadeia LOD: nós `<nome>_LOD<n>` fora da cena; só LOD0 na cena
  const lodNodes = (doc.nodes ?? [])
    .map((n, i) => ({ name: n.name ?? '', i, mesh: n.mesh }))
    .filter((n) => /_LOD\d+$/.test(n.name))
    .sort((a, b) => Number(a.name.match(/_LOD(\d+)$/)[1]) - Number(b.name.match(/_LOD(\d+)$/)[1]));

  const sceneNodeIdx = new Set((doc.scenes?.[0]?.nodes ?? []));
  if (lodNodes.length < 2) {
    errors.push(`cadeia LOD ausente (${lodNodes.length} nós _LOD<n>)`);
  } else {
    // regra 09: prefixo SM_ (malha estática)
    const base = lodNodes[0].name.replace(/_LOD\d+$/, '');
    if (!base.startsWith('SM_')) warns.push(`nome '${base}' sem prefixo SM_ (regra 09)`);
    // regra 10: sequência contígua LOD0..N e monotônica. Asset
    // multipartes (ex.: Higgins casco+rampa por LOD) tem vários nodes
    // com mesh por índice de LOD — a cadeia é por índice, somando as
    // partes; node de grupo sem mesh não entra na soma.
    const lodIndices = [...new Set(lodNodes.map((n) => Number(n.name.match(/_LOD(\d+)$/)[1])))].sort((a, b) => a - b);
    lodIndices.forEach((lod, i) => {
      if (lod !== i) errors.push(`LOD fora de sequência: LOD${lod}`);
    });
    if (lodIndices.length !== budgets.lodCount) {
      warns.push(`${lodIndices.length} LODs — convenção nominal é ${budgets.lodCount} (LOD0..3)`);
    }
  }

  const trisPorNode = (lodNodes.length ? lodNodes : [{ mesh: 0, name: 'LOD0' }]).map((n) => {
    const mesh = doc.meshes?.[n.mesh];
    if (!mesh) return -1;
    let tris = 0;
    for (const pr of mesh.primitives) {
      const acc = doc.accessors?.[pr.indices];
      if (!acc) { errors.push(`primitive sem indices em ${n.name} (regra 16)`); continue; }
      const idxCount = acc.count;
      const vertexCount = doc.accessors?.[pr.attributes?.POSITION]?.count ?? 0;
      // min/max só é obrigatório no POSITION (regra 13); se o exportador
      // preencher max no accessor de índices, valida o intervalo também.
      const maxIdx = acc.max?.[0];
      if (maxIdx !== undefined && vertexCount > 0 && maxIdx >= vertexCount) {
        errors.push(`índice fora do intervalo em ${n.name} (regra 16)`);
      }
      tris += Math.floor(idxCount / 3);
    }
    return tris;
  });
  // Soma multipartes por índice de LOD (grupo sem mesh = -1, fora da soma).
  const trisByLod = [];
  (lodNodes.length ? lodNodes : [{ mesh: 0, name: 'LOD0' }]).forEach((n, i) => {
    if (trisPorNode[i] < 0) return;
    const lod = Number(n.name.match(/_LOD(\d+)$/)?.[1] ?? 0);
    trisByLod[lod] = (trisByLod[lod] ?? 0) + trisPorNode[i];
  });

  if (trisByLod[0] > budgets.trisLod0) {
    errors.push(`LOD0 com ${trisByLod[0]} tris > teto G100 ${budgets.trisLod0}`);
  }
  for (let i = 1; i < trisByLod.length; i++) {
    if (trisByLod[i] >= trisByLod[i - 1]) errors.push(`cadeia LOD não monotônica em LOD${i}`);
    else {
      const ratio = trisByLod[i] / trisByLod[i - 1];
      if (ratio > budgets.lodRatioMax) warns.push(`razão LOD${i - 1}→${i} ${(ratio).toFixed(2)} > ${budgets.lodRatioMax} (decaimento fraco)`);
    }
  }

  // regra 13: min/max no POSITION + pivô na base (min_y ≈ 0)
  let pivotDeviationY = null;
  const lod0Mesh = doc.meshes?.[lodNodes[0]?.mesh ?? 0];
  for (const pr of lod0Mesh?.primitives ?? []) {
    const acc = doc.accessors?.[pr.attributes?.POSITION];
    if (!acc) { errors.push('POSITION ausente no LOD0'); continue; }
    if (!acc.min || !acc.max) errors.push('accessor POSITION sem min/max (regra 13)');
    else if (acc.min[1] === undefined) errors.push('min/max incompleto no POSITION');
    else pivotDeviationY = Math.abs(acc.min[1]);
  }
  if (pivotDeviationY !== null && pivotDeviationY > budgets.pivotToleranceM) {
    warns.push(`pivô a ${pivotDeviationY.toFixed(3)} m do chão — tolerância ${budgets.pivotToleranceM} m (regra 02)`);
  }

  // regra 10: só o LOD0 na cena
  const sceneNodes = doc.scenes?.[0]?.nodes ?? [];
  for (const idx of sceneNodes) {
    const nm = doc.nodes?.[idx]?.name ?? '';
    if (/_LOD[1-9]$/.test(nm)) errors.push(`LOD não-zero na cena (${nm}) — contrato do loader do jogo`);
  }

  const stats = {
    generator,
    materials: materials.map((m) => m.name ?? ''),
    texture,
    trisByLod,
    lods: lodNodes.map((n) => n.name),
    pivotDeviationY,
    bytes: buffer.length,
  };
  return { name, ok: errors.length === 0, errors, warns, stats };
}

// Auditoria por caminho/caminho de diretório (todos os *.glb do diretório).
export function auditPath(target, opts = {}) {
  const abs = resolve(String(target));
  let files;
  try {
    files = readdirSync(abs).filter((f) => f.endsWith('.glb')).sort().map((f) => join(abs, f));
  } catch {
    files = [abs]; // caminho direto para um arquivo
  }
  const results = files.map((f) => {
    let r;
    try {
      r = auditGlb(readFileSync(f), { ...opts, name: f.split(/[\\/]/).pop() });
    } catch (err) {
      r = { name: f.split(/[\\/]/).pop(), ok: false, errors: [String(err.message ?? err)], warns: [], stats: null };
    }
    return r;
  });
  return {
    report: {
      audited: results.length,
      passed: results.filter((r) => r.ok).length,
      failed: results.filter((r) => !r.ok).length,
      warnings: results.reduce((a, r) => a + r.warns.length, 0),
      results,
    },
  };
}

// CLI: node src/studio/audit.mjs <paths...> --out reports/audit_report.json
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split(/[\\/]/).pop())) {
  const args = process.argv.slice(2);
  const outIdx = args.indexOf('--out');
  const paths = args.filter((a, i) => !(a === '--out' || (outIdx >= 0 && i === outIdx + 1)));
  const { report } = auditPath(paths[0]);
  const json = JSON.stringify(report, null, 2);
  if (outIdx >= 0) {
    const { writeFileSync, mkdirSync } = await import('node:fs');
    const outPath = resolve(args[outIdx + 1]);
    mkdirSync(outPath.slice(0, outPath.lastIndexOf('/')), { recursive: true });
    writeFileSync(outPath, json);
    console.log(`OK: relatório em ${outPath}`);
  } else {
    console.log(json);
  }
  process.exit(report.failed > 0 ? 1 : 0);
}
