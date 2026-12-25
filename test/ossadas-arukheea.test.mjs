// Guarda ossadas de Arukheea — correção EVA/Ben3 sob governança Ben57,
// veredito Lucas 2026-12-24/25: "ossadas reais e muitas, de vários
// tamanhos". Família de 5 variantes forjadas e medidas; atravessam ao
// jogo só após o veredito F1/G100 de Lucas — forjado não é aprovado.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

const VARIANTES = [
  { file: 'SM_Ossada_Toracica_Arukheea', teto: 3500, minLen: 13 }, // hero declarado
  { file: 'SM_Ossada_Cranio_Arukheea', teto: 1500, minLen: 5 },
  { file: 'SM_Ossada_Coluna_Arukheea', teto: 1500, minLen: 7 },
  { file: 'SM_Ossada_Escapula_Arukheea', teto: 1500, minLen: 3.5 },
  { file: 'SM_Ossos_Soltos_Arukheea', teto: 1500, minLen: 4 },
];

function parseGlb(rel) {
  const buf = readFileSync(join(root, rel));
  assert.equal(buf.readUInt32LE(0), 0x46546c67, `${rel}: magic GLB inválido`);
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  return { buf, gltf };
}

test('ossadas: 5 variantes forjadas dentro do orçamento declarado', () => {
  assert.ok(
    existsSync(join(root, 'crates/glb_export/src/bin/forge_ossadas_baleia.rs')),
    'receita forge_ossadas_baleia.rs ausente',
  );
  for (const v of VARIANTES) {
    assert.ok(existsSync(join(root, `assets/${v.file}.glb`)), `${v.file}.glb ausente`);
    assert.ok(
      existsSync(join(root, `assets/${v.file}_preview.png`)),
      `${v.file}_preview.png ausente`,
    );
    const { gltf } = parseGlb(`assets/${v.file}.glb`);
    assert.equal(gltf.meshes.length, 4, `${v.file}: cadeia LOD0..LOD3`);
    assert.equal(gltf.materials.length, 1, `${v.file}: 1 material PBR (1 draw call)`);
    assert.equal(gltf.images.length, 1, `${v.file}: 1 textura embutida`);
    const lodTris = gltf.meshes.map((m) =>
      m.primitives.reduce((sum, p) => sum + gltf.accessors[p.indices].count / 3, 0),
    );
    assert.ok(lodTris[0] <= v.teto, `${v.file}: LOD0 ${lodTris[0]} tris acima do teto ${v.teto}`);
    assert.ok(lodTris[0] >= 600, `${v.file}: LOD0 ${lodTris[0]} tris vazio demais para ossada real`);
    for (let i = 1; i < lodTris.length; i++) {
      assert.ok(lodTris[i] < lodTris[i - 1], `${v.file}: LOD não monotônico ${lodTris}`);
    }
    const pos = gltf.accessors[gltf.meshes[0].primitives[0].attributes.POSITION];
    assert.ok(Math.abs(pos.min[1]) < 0.02, `${v.file}: pivô fora da base y=${pos.min[1]} (flutuando?)`);
    const len = Math.max(pos.max[0] - pos.min[0], pos.max[2] - pos.min[2]);
    assert.ok(len >= v.minLen, `${v.file}: comprimento ${len.toFixed(2)} m abaixo da escala real`);
  }
});

test('ossadas: medição real cobre as variantes com hash que confere', () => {
  const m = JSON.parse(read('panel/measured-status.json'));
  for (const v of VARIANTES) {
    const entry = m.assets_glb.find((a) => a.arquivo === `assets/${v.file}.glb`);
    assert.ok(entry, `${v.file} fora de panel/measured-status.json — rodar npm run measure`);
    const buf = readFileSync(join(root, `assets/${v.file}.glb`));
    assert.equal(
      entry.sha256,
      createHash('sha256').update(buf).digest('hex'),
      `${v.file}: hash medido não confere com o GLB versionado`,
    );
    assert.equal(entry.deterministico, true, `${v.file}: determinismo não provado`);
  }
});

test('ossadas: EVA nomeou variantes e jobs, nomes únicos no registro', () => {
  const registro = JSON.parse(read('panel/eva-registro.json'));
  const nomes = new Set(registro.registro.map((a) => a.nome));
  assert.equal(nomes.size, registro.registro.length, 'colisão de nome oficial EVA');
  for (const v of VARIANTES) {
    const asset = registro.registro.find((a) => a.tipo === 'asset' && a.file === `${v.file}.glb`);
    assert.ok(asset?.nome, `${v.file} sem nome oficial EVA (asset)`);
    const jobs = registro.registro.filter((a) => a.tipo === 'job' && a.file === `${v.file}.glb`);
    assert.equal(jobs.length, 3, `${v.file}: jobs nomeados pela EVA != 3`);
  }
});

test('ossadas: preview F1 lista as variantes para o veredito de Lucas', () => {
  const preview = read('panel/preview.html');
  for (const v of VARIANTES) {
    assert.match(preview, new RegExp(`${v.file}\\.glb`), `${v.file} fora do preview F1`);
  }
  assert.match(preview, /gateTris:3500/, 'gate hero declarado ausente');
});
