// ZFORGE 3D — Validador estrutural nativo de GLB (ZGK/validate)
// Fase C do estado da arte 2026 (cf. docs/estado-da-arte-2026.md): a tool
// `zforge_validate_gltf` nativa, zero dependências, cobrindo a classe de
// erros que o pipeline da Forge pode gerar + os invariantes das convenções
// hard-written (regras 13/15/16). Política do repo: nunca arquivo inválido
// silencioso. Não substitui o glTF-Validator oficial do Khronos (candidato
// registrado no estado da arte) — cobre o núcleo glTF 2.0 auditável.
//
// Checagens (erros): contêiner (magic/version/length/chunks), asset.version,
// buffers, bufferViews (bounds), accessors (componentType/type/count/custo),
// min/max de POSITION (exigido pelo spec glTF 2.0 e regra 13), contagem de
// atributos divergente (regra 16), índices fora do intervalo (regra 16),
// materiais/texturas/imagens pendentes, nós/ciclos na árvore de cena.
// Checagens (avisos): generator ausente (regra 15), mode não-triângulos,
// BIN ausente, TEXCOORD_1 (reservado a lightmap — regra 04).

import { parseGLB, readAccessor } from './gltf.js';

const COMPONENT_TYPES = new Set([5120, 5121, 5122, 5123, 5125, 5126]);
const INTEGER_TYPES = new Set([5120, 5121, 5122, 5123, 5125]);
const TYPES = new Set(['SCALAR', 'VEC2', 'VEC3', 'VEC4', 'MAT2', 'MAT3', 'MAT4']);
const NUM_COMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
const BYTES = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const VALID_MODES = new Set([0, 1, 3, 4, 5, 6]);
// teto de custo p/ checagem de range dos índices (arquivos gigantes de 3ºs)
const MAX_INDEX_CHECK = 4_000_000;

const at = (arr, i) => (Array.isArray(arr) ? arr[i] : undefined);

/**
 * Validação estrutural completa de um GLB (glTF 2.0).
 * @returns {{ valid: boolean, errors: string[], warnings: string[], stats: object }}
 */
export function validateGLB(buffer) {
  const errors = [];
  const warnings = [];
  let g;
  try {
    g = parseGLB(buffer);
  } catch (e) {
    return { valid: false, errors: [`contêiner GLB inválido: ${e.message}`], warnings, stats: {} };
  }
  const { json, bin, version, total } = g;
  const binLen = bin.length;

  // ---- contêiner ----
  if (version !== 2) errors.push(`versão do contêiner = ${version}; esperado 2`);
  if (total > buffer.length) errors.push(`length total (${total}) excede o buffer (${buffer.length})`);

  // ---- asset ----
  const asset = json.asset ?? {};
  if (!asset.version) errors.push('asset.version ausente no JSON');
  else if (!String(asset.version).startsWith('2.')) errors.push(`asset.version '${asset.version}' não é glTF 2.0`);
  if (!asset.generator) warnings.push('asset.generator ausente (regra 15 da Forge: todo GLB declara origem)');

  // ---- buffers ----
  const buffers = json.buffers ?? [];
  if (!buffers.length) errors.push('buffers ausente (glTF 2.0 exige ao menos buffers[0])');
  if (buffers.length > 1) errors.push(`GLB referencia ${buffers.length} buffers; só buffers[0] é permitido`);
  if (!binLen) warnings.push('sem chunk BIN (JSON-only)');
  if (buffers.length && buffers[0].byteLength > binLen) {
    errors.push(`buffers[0].byteLength (${buffers[0].byteLength}) excede o chunk BIN (${binLen})`);
  }

  // ---- bufferViews ----
  const views = json.bufferViews ?? [];
  views.forEach((v, i) => {
    const off = v.byteOffset ?? 0;
    if (typeof v.byteLength !== 'number' || v.byteLength <= 0) errors.push(`bufferView ${i}: byteLength inválido`);
    else if (off + v.byteLength > binLen) errors.push(`bufferView ${i}: [${off}, ${off + v.byteLength}) excede BIN (${binLen})`);
  });

  // ---- accessors ----
  const accessors = json.accessors ?? [];
  accessors.forEach((a, i) => {
    if (a.bufferView === undefined && !a.sparse) {
      errors.push(`accessor ${i}: sem bufferView e sem sparse`);
      return;
    }
    if (a.bufferView !== undefined && !at(views, a.bufferView)) {
      errors.push(`accessor ${i}: bufferView ${a.bufferView} inexistente`);
    }
    if (!COMPONENT_TYPES.has(a.componentType)) {
      errors.push(`accessor ${i}: componentType ${a.componentType} inválido`);
    }
    if (!TYPES.has(a.type)) {
      errors.push(`accessor ${i}: type '${a.type}' inválido`);
    }
    if (!(a.count >= 1)) {
      errors.push(`accessor ${i}: count ${a.count} < 1`);
    }
    if (
      a.bufferView !== undefined && at(views, a.bufferView) &&
      COMPONENT_TYPES.has(a.componentType) && TYPES.has(a.type) && a.count >= 1
    ) {
      const view = views[a.bufferView];
      const need = (a.byteOffset ?? 0) + a.count * NUM_COMP[a.type] * BYTES[a.componentType];
      if (need > view.byteLength) {
        errors.push(`accessor ${i}: precisa de ${need} bytes; bufferView ${a.bufferView} tem ${view.byteLength}`);
      }
    }
  });

  // ---- meshes / primitivas ----
  const meshes = json.meshes ?? [];
  let totalVerts = 0;
  let totalTris = 0;
  let uv1Seen = false;
  let cycleFlagged = false;
  meshes.forEach((mesh, mi) => {
    (mesh.primitives ?? []).forEach((prim, pi) => {
      const where = `mesh ${mi} prim ${pi}`;
      const mode = prim.mode ?? 4;
      if (!VALID_MODES.has(mode)) errors.push(`${where}: mode ${mode} inválido`);
      else if (mode !== 4) warnings.push(`${where}: mode ${mode} (não-triângulos)`);

      const attrs = prim.attributes ?? {};
      let vcount = null;
      if (attrs.POSITION === undefined) {
        errors.push(`${where}: POSITION ausente`);
      } else {
        const a = at(accessors, attrs.POSITION);
        if (!a) errors.push(`${where}: POSITION → accessor ${attrs.POSITION} inexistente`);
        else {
          vcount = a.count;
          totalVerts += a.count;
          const minOk = Array.isArray(a.min) && a.min.length === 3 && a.min.every(Number.isFinite);
          const maxOk = Array.isArray(a.max) && a.max.length === 3 && a.max.every(Number.isFinite);
          if (!minOk || !maxOk) {
            errors.push(`${where}: POSITION sem min/max — exigido pelo spec glTF 2.0 e pela regra 13 da Forge`);
          }
        }
      }
      for (const [slot, ai] of Object.entries(attrs)) {
        if (slot === 'TEXCOORD_1') uv1Seen = true;
        const a = at(accessors, ai);
        if (!a) errors.push(`${where}: atributo ${slot} → accessor ${ai} inexistente`);
        else if (vcount !== null && a.count !== vcount) {
          errors.push(`${where}: ${slot}.count (${a.count}) ≠ POSITION.count (${vcount}) — regra 16`);
        }
      }
      if (prim.indices !== undefined) {
        const a = at(accessors, prim.indices);
        if (!a) errors.push(`${where}: indices → accessor ${prim.indices} inexistente`);
        else {
          if (!INTEGER_TYPES.has(a.componentType)) {
            errors.push(`${where}: indices componentType ${a.componentType} não-inteiro`);
          }
          if (mode === 4 && a.count % 3 !== 0) {
            errors.push(`${where}: indices.count (${a.count}) não é múltiplo de 3 (triângulos)`);
          }
          if (vcount !== null && a.count <= MAX_INDEX_CHECK) {
            try {
              const idx = readAccessor(g, prim.indices);
              for (const v of idx) {
                if (v >= vcount) {
                  errors.push(`${where}: índice ${v} ≥ POSITION.count ${vcount} — regra 16`);
                  break;
                }
              }
            } catch (e) {
              errors.push(`${where}: índices ilegíveis (${e.message})`);
            }
          }
          if (mode === 4) totalTris += (a.count / 3) | 0;
        }
      }
      if (prim.material !== undefined && !at(json.materials, prim.material)) {
        errors.push(`${where}: material ${prim.material} inexistente`);
      }
    });
  });

  // ---- nós / cena (refs + ciclos) ----
  const nodes = json.nodes ?? [];
  nodes.forEach((n, i) => {
    if (n.mesh !== undefined && !at(meshes, n.mesh)) errors.push(`nó ${i}: mesh ${n.mesh} inexistente`);
    (n.children ?? []).forEach((c) => {
      if (!at(nodes, c)) errors.push(`nó ${i}: filho ${c} inexistente`);
    });
  });
  const state = new Uint8Array(nodes.length); // 0=novo 1=na pilha 2=fechado
  const dfs = (i) => {
    if (state[i] === 1) {
      if (!cycleFlagged) {
        errors.push('ciclo na árvore de nós (children) — DAG da cena violado');
        cycleFlagged = true;
      }
      return;
    }
    if (state[i] === 2) return;
    state[i] = 1;
    for (const c of nodes[i].children ?? []) if (at(nodes, c)) dfs(c);
    state[i] = 2;
  };
  (json.scenes ?? []).forEach((s, si) => {
    (s.nodes ?? []).forEach((ni) => {
      if (!at(nodes, ni)) errors.push(`scene ${si}: nó ${ni} inexistente`);
      else dfs(ni);
    });
  });

  // ---- texturas / imagens / materiais ----
  const images = json.images ?? [];
  const textures = json.textures ?? [];
  images.forEach((im, i) => {
    if (im.bufferView !== undefined && !at(views, im.bufferView)) errors.push(`image ${i}: bufferView ${im.bufferView} inexistente`);
    if (im.bufferView !== undefined && !im.mimeType) warnings.push(`image ${i}: mimeType ausente`);
  });
  textures.forEach((t, i) => {
    if (t.source !== undefined && !at(images, t.source)) errors.push(`texture ${i}: source ${t.source} inexistente`);
  });
  (json.materials ?? []).forEach((m, i) => {
    const mr = m.pbrMetallicRoughness ?? {};
    for (const [name, tex] of Object.entries({
      baseColorTexture: mr.baseColorTexture,
      metallicRoughnessTexture: mr.metallicRoughnessTexture,
      normalTexture: m.normalTexture,
      occlusionTexture: m.occlusionTexture,
      emissiveTexture: m.emissiveTexture,
    })) {
      if (tex !== undefined && !at(textures, tex.index)) {
        errors.push(`material ${i}: ${name} → texture ${tex.index} inexistente`);
      }
    }
  });

  if (uv1Seen) warnings.push('TEXCOORD_1 presente — reservado a lightmap (regra 04 da Forge)');

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    stats: {
      bytes: total,
      binBytes: binLen,
      meshes: meshes.length,
      primitives: meshes.reduce((a, m) => a + (m.primitives ?? []).length, 0),
      verts: totalVerts,
      tris: totalTris,
      accessors: accessors.length,
      bufferViews: views.length,
      nodes: nodes.length,
      materials: (json.materials ?? []).length,
      textures: textures.length,
      images: images.length,
    },
  };
}
