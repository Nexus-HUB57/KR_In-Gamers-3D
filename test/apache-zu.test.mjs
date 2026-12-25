// Guarda Apache + Zu Arukheea — veredito Lucas 2026-12-24:
// helicóptero falso/brinquedo vira Apache de guerra forjado e medido;
// Zu live-action é roteiro/spec honestos, sem vídeo afirmado sem arquivo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

function parseGlb(rel) {
  const buf = readFileSync(join(root, rel));
  assert.equal(buf.readUInt32LE(0), 0x46546c67, `${rel}: magic GLB inválido`);
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  return { buf, gltf };
}

test('apache: GLB forjado dentro do orçamento hero G100', () => {
  assert.ok(existsSync(join(root, 'assets/SM_Apache.glb')), 'SM_Apache.glb ausente');
  assert.ok(existsSync(join(root, 'assets/SM_Apache_preview.png')), 'preview ausente');
  assert.ok(
    existsSync(join(root, 'crates/glb_export/src/bin/forge_apache.rs')),
    'receita forge_apache.rs ausente',
  );
  const { gltf } = parseGlb('assets/SM_Apache.glb');
  assert.equal(gltf.meshes.length, 4, 'cadeia LOD0..LOD3');
  assert.equal(gltf.materials.length, 1, '1 material PBR (1 draw call)');
  assert.equal(gltf.images.length, 1, '1 textura embutida');
  const lodTris = gltf.meshes.map((m) =>
    m.primitives.reduce((sum, p) => sum + gltf.accessors[p.indices].count / 3, 0),
  );
  assert.ok(lodTris[0] <= 3500, `LOD0 ${lodTris[0]} tris acima do teto hero 3500`);
  assert.ok(lodTris[0] >= 2500, `LOD0 ${lodTris[0]} tris: vazio demais para Apache de guerra`);
  for (let i = 1; i < lodTris.length; i++) {
    assert.ok(lodTris[i] < lodTris[i - 1], `LOD não monotônico: ${lodTris}`);
  }
  const pos = gltf.accessors[gltf.meshes[0].primitives[0].attributes.POSITION];
  assert.ok(Math.abs(pos.min[1]) < 0.02, `pivô fora da base: y min ${pos.min[1]}`);
  assert.ok(pos.max[0] - pos.min[0] > 13.5, 'rotor fora da escala real do AH-64');
  assert.ok(pos.max[1] < 4.5, 'altura fora da escala real');
});

test('apache: medição real cobre o asset com hash confere', () => {
  const m = JSON.parse(read('panel/measured-status.json'));
  const apache = m.assets_glb.find((a) => a.arquivo === 'assets/SM_Apache.glb');
  assert.ok(apache, 'Apache fora de panel/measured-status.json — rodar npm run measure');
  const buf = readFileSync(join(root, 'assets/SM_Apache.glb'));
  assert.equal(
    apache.sha256,
    createHash('sha256').update(buf).digest('hex'),
    'hash medido não confere com o GLB versionado',
  );
  assert.equal(apache.deterministico, true);
});

test('apache: preview F1 lista o asset com gate hero declarado', () => {
  const preview = read('panel/preview.html');
  assert.match(preview, /SM_Apache\.glb/, 'Apache fora do preview F1');
  assert.match(preview, /gateTris:3500/, 'gate hero do Apache não declarado no preview');
});

test('zu arukheea: manifesto honesto, sem vídeo afirmado sem arquivo', () => {
  const manifest = JSON.parse(read('data/zu-arukheea-live-action.json'));
  assert.equal(manifest.world, 'Arukheea');
  if (manifest.video_present === false) {
    assert.equal(manifest.status, 'spec_only');
    assert.deepEqual(manifest.video_files, [], 'sem vídeo = sem arquivo listado');
    assert.ok(manifest.missing.length >= 4, 'o que falta deve estar nomeado');
  } else {
    // Se um dia houver vídeo, ele tem que existir com hash provado.
    assert.ok(manifest.video_files.length > 0, 'video_present sem arquivo é alucinação');
    for (const f of manifest.video_files) {
      assert.match(f.sha256 ?? '', /^[0-9a-f]{64}$/, 'vídeo sem SHA-256 provado');
      assert.ok(existsSync(join(root, f.path)), `vídeo listado não existe: ${f.path}`);
    }
  }
  assert.equal(manifest.canon.player_is_protagonist, false);
  assert.match(manifest.canon.transport, /comboio/);
  assert.ok(
    manifest.ground_contact_acceptance.tire_gap_at_rest_max_m <= 0.02,
    'aceite anti-flutuação afrouxado',
  );
  const doc = read('docs/ZU_ARUKHEEA_LIVE_ACTION.md');
  assert.match(doc, /NÃO existe vídeo/, 'doc deve declarar que o vídeo não existe');
  assert.match(doc, /flutuam sobre o\s+mar|flutuando/, 'doc deve nomear o veredito');
});
