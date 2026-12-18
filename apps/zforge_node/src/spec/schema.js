// ZFORGE 3D — AssetSpec v1 (ZBRAIN/contract)
// O contrato declarativo: LLMs escrevem specs JSON; o compilador determinístico
// produz geometria. O LLM NUNCA toca matemática de vértices — só declaração.
// Validado por schema antes de compilar: falha rápida, erro localizável.

export const ASSET_SPEC_VERSION = 'zforge3d/assetspec-1';

export const SHAPES = {
  pivot: { params: {}, desc: 'nó pivô (rig/animação), sem geometria' },
  plane: { params: { w: 1, d: 1, seg: 1 }, desc: 'plano XZ' },
  box: { params: { w: 1, h: 1, d: 1 }, desc: 'caixa centrada' },
  sphere: { params: { r: 0.5, widthSeg: 16, heightSeg: 8 }, desc: 'esfera UV' },
  cylinder: { params: { rTop: 0.5, rBot: 0.5, h: 1, radial: 12, capTop: true, capBot: true }, desc: 'cilindro/cone truncado' },
  cone: { params: { r: 0.5, h: 1, radial: 12 }, desc: 'cone' },
  capsule: { params: { r: 0.5, h: 1, radial: 12, rings: 4 }, desc: 'cápsula (lathe)' },
  torus: { params: { r: 0.5, tube: 0.15, radialSeg: 12, tubeSeg: 8 }, desc: 'toro' },
  lathe: { params: { profile: null, radial: 12 }, desc: 'revolução: perfil [[x,y]...] de baixo p/ cima' },
};

export const MODIFIERS = ['displace', 'twist', 'taper', 'mirror', 'smooth', 'subdivide', 'weld', 'dropDegenerate'];
export const ANIM_MODES = ['pulse', 'sin', 'loop'];
export const AXES = ['x', 'y', 'z'];

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isVec3 = (v) => Array.isArray(v) && v.length === 3 && v.every(isNum);

/**
 * Valida um AssetSpec.
 * @returns {{ valid: boolean, errors: string[] }}
 */
export function validateSpec(spec) {
  const errors = [];
  const E = (msg) => errors.push(msg);

  if (!spec || typeof spec !== 'object') return { valid: false, errors: ['spec deve ser um objeto JSON'] };
  if (typeof spec.name !== 'string' || !spec.name.trim()) E('name é obrigatório (string)');
  if (spec.$schema && spec.$schema !== ASSET_SPEC_VERSION) E(`$schema deve ser '${ASSET_SPEC_VERSION}'`);
  if (spec.seed !== undefined && !isNum(spec.seed) && typeof spec.seed !== 'string') E('seed deve ser número ou string');

  if (!Array.isArray(spec.parts) || spec.parts.length === 0) {
    E('parts[] é obrigatório e não pode estar vazio');
    return { valid: false, errors };
  }

  const ids = new Set();
  for (const p of spec.parts) {
    if (!p || typeof p !== 'object') { E('part inválida (objeto esperado)'); continue; }
    const pid = p.id ?? '<sem id>';
    if (typeof p.id !== 'string' || !p.id.trim()) E(`part '${pid}': id é obrigatório`);
    if (ids.has(p.id)) E(`part '${pid}': id duplicado`);
    ids.add(p.id);

    if (p.parent !== undefined && !ids.has(p.parent) && !spec.parts.some((q) => q.id === p.parent)) {
      E(`part '${pid}': parent '${p.parent}' não existe`);
    }

    // shape
    const shape = p.shape ?? { type: 'pivot' };
    const st = shape.type;
    if (!SHAPES[st]) {
      E(`part '${pid}': shape.type '${st}' desconhecido (opções: ${Object.keys(SHAPES).join(', ')})`);
    } else if (st === 'lathe') {
      if (!Array.isArray(shape.profile) || shape.profile.length < 2 ||
        !shape.profile.every((pt) => Array.isArray(pt) && pt.length >= 2 && pt.every(isNum))) {
        E(`part '${pid}': lathe.profile precisa de >= 2 pontos [x, y]`);
      }
    } else if (st !== 'pivot') {
      for (const [k, v] of Object.entries(shape)) {
        if (k === 'type') continue;
        if (typeof v === 'boolean') continue;
        if (!isNum(v)) E(`part '${pid}': shape.${k} deve ser número`);
        else if (v <= 0 && !['seg', 'radial', 'widthSeg', 'heightSeg', 'rings', 'radialSeg', 'tubeSeg', 'rTop'].includes(k)) {
          E(`part '${pid}': shape.${k} deve ser > 0`);
        }
      }
    }

    // transform
    if (p.transform !== undefined) {
      const t = p.transform;
      if (t.position !== undefined && !isVec3(t.position)) E(`part '${pid}': transform.position deve ser [x, y, z]`);
      if (t.rotation !== undefined && !isVec3(t.rotation)) E(`part '${pid}': transform.rotation deve ser [rx, ry, rz] (radianos)`);
      if (t.scale !== undefined && !isVec3(t.scale)) E(`part '${pid}': transform.scale deve ser [sx, sy, sz]`);
    }

    // repeat (instancing declarativa)
    if (p.repeat !== undefined) {
      const r = p.repeat;
      if (!isNum(r.count) || r.count < 1 || r.count > 64) E(`part '${pid}': repeat.count deve estar em [1, 64]`);
      if (r.radius !== undefined && (!isNum(r.radius) || r.radius < 0)) E(`part '${pid}': repeat.radius deve ser >= 0`);
    }

    // material
    if (p.material !== undefined) {
      const m = p.material;
      if (m.preset !== undefined && typeof m.preset !== 'string') E(`part '${pid}': material.preset deve ser string`);
      if (m.metallic !== undefined && (!isNum(m.metallic) || m.metallic < 0 || m.metallic > 1)) E(`part '${pid}': metallic em [0,1]`);
      if (m.roughness !== undefined && (!isNum(m.roughness) || m.roughness < 0 || m.roughness > 1)) E(`part '${pid}': roughness em [0,1]`);
      if (m.maps !== undefined && (m.maps === null || typeof m.maps !== 'object')) E(`part '${pid}': material.maps deve ser { baseColor, orm, normal }`);
    }
  }

  // animações
  if (spec.anims !== undefined) {
    if (!Array.isArray(spec.anims)) E('anims deve ser um array');
    for (const clip of spec.anims) {
      const cid = clip?.name ?? '<clip sem nome>';
      if (!isNum(clip.duration) || clip.duration <= 0) E(`anim '${cid}': duration deve ser > 0 (segundos)`);
      if (!Array.isArray(clip.channels) || clip.channels.length === 0) E(`anim '${cid}': channels[] vazio`);
      for (const ch of clip.channels || []) {
        if (!ids.has(ch.target) && !spec.parts.some((p) => p.repeat && p.id === ch.target)) {
          E(`anim '${cid}': alvo '${ch.target}' não existe`);
        }
        if (!AXES.includes(ch.axis)) E(`anim '${cid}': axis deve ser x|y|z`);
        if (ch.mode !== undefined && !ANIM_MODES.includes(ch.mode)) E(`anim '${cid}': mode deve ser ${ANIM_MODES.join('|')}`);
        if (!isNum(ch.rest ?? 0)) E(`anim '${cid}': rest deve ser número (rad)`);
        if (ch.freqHz !== undefined && (!isNum(ch.freqHz) || ch.freqHz < 0)) E(`anim '${cid}': freqHz >= 0`);
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

/** JSON Schema (draft-07) exposto via MCP resource zforge://schema. */
export function specSchemaText() {
  return JSON.stringify({
    $schema: 'http://json-schema.org/draft-07/schema#',
    $id: ASSET_SPEC_VERSION,
    title: 'ZFORGE 3D AssetSpec v1',
    type: 'object',
    required: ['name', 'parts'],
    properties: {
      $schema: { const: ASSET_SPEC_VERSION },
      name: { type: 'string', description: 'Nome do asset' },
      author: { type: 'string' },
      tags: { type: 'array', items: { type: 'string' } },
      seed: { type: ['number', 'string'], description: 'Seed determinística global' },
      parts: {
        type: 'array', minItems: 1,
        items: {
          type: 'object', required: ['id'],
          properties: {
            id: { type: 'string' },
            parent: { type: 'string', description: 'id de outra part (hierarquia)' },
            shape: {
              type: 'object', required: ['type'],
              properties: { type: { enum: Object.keys(SHAPES) } },
              additionalProperties: true,
            },
            transform: {
              type: 'object',
              properties: {
                position: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 },
                rotation: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 },
                scale: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 },
              },
            },
            repeat: {
              type: 'object', required: ['count'],
              properties: {
                count: { type: 'integer', minimum: 1, maximum: 64 },
                radius: { type: 'number', minimum: 0 },
                start: { type: 'number' },
              },
            },
            material: {
              type: 'object',
              properties: {
                preset: { type: 'string' },
                baseColor: { type: 'string', pattern: '^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$' },
                metallic: { type: 'number', minimum: 0, maximum: 1 },
                roughness: { type: 'number', minimum: 0, maximum: 1 },
                emissive: { type: 'string' },
                emissiveStrength: { type: 'number' },
                doubleSided: { type: 'boolean' },
                maps: { type: 'object' },
              },
            },
            modifiers: { type: 'array', items: { type: 'object', required: ['type'] } },
          },
        },
      },
      anims: {
        type: 'array',
        items: {
          type: 'object', required: ['name', 'duration', 'channels'],
          properties: {
            name: { type: 'string' },
            duration: { type: 'number', exclusiveMinimum: 0 },
            channels: {
              type: 'array', minItems: 1,
              items: {
                type: 'object', required: ['target', 'axis'],
                properties: {
                  target: { type: 'string' },
                  axis: { enum: AXES },
                  mode: { enum: ANIM_MODES },
                  rest: { type: 'number' },
                  amp: { type: 'number' },
                  freqHz: { type: 'number', minimum: 0 },
                  phase: { type: 'number' },
                },
              },
            },
          },
        },
      },
    },
  }, null, 2);
}
