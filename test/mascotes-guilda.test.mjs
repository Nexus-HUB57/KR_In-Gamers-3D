// Guarda mascotes de guilda do Ring — cânone Lucas 2026-12-31.
// Pastor Alemão, Águia Americana e Gorila de Costas Brancas forjados
// pela receita determinística scripts/forge_mascotes_guilda.py.
// Vivem em assets/mascotes-guilda/ aguardando nomeação oficial da EVA
// (single-writer) e medição do painel; forjado não é aprovado —
// veredito é do Lucas no G100. Imagens de ascensão são frente da EVA.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdtempSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = 'assets/mascotes-guilda';
const MASCOTES = [
  { file: 'SM_Mascote_PastorAlemao_Guilda', minLen: 1.2, maxH: 1.01 },
  { file: 'SM_Mascote_AguiaAmericana_Guilda', minLen: 1.9, maxH: 0.68 },
  { file: 'SM_Mascote_GorilaCostasBrancas_Guilda', minLen: 1.0, maxH: 1.32 },
];

function parseGlb(rel) {
  const buf = readFileSync(join(root, rel));
  assert.equal(buf.readUInt32LE(0), 0x46546c67, `${rel}: magic GLB inválido`);
  assert.equal(buf.readUInt32LE(8), buf.length, `${rel}: tamanho do header`);
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  return { buf, gltf };
}

test('mascotes: 3 corpos do Ring dentro do orçamento G100', () => {
  assert.ok(existsSync(join(root, 'scripts/forge_mascotes_guilda.py')),
    'receita forge_mascotes_guilda.py ausente');
  for (const m of MASCOTES) {
    for (const suffix of ['.glb', '_preview.png', '_basecolor.png']) {
      assert.ok(existsSync(join(root, DIR, m.file + suffix)),
        `${m.file}${suffix} ausente`);
    }
    const { gltf } = parseGlb(join(DIR, `${m.file}.glb`));
    assert.equal(gltf.asset.generator, 'forge3d-glb-export');
    assert.equal(gltf.meshes.length, 4, `${m.file}: cadeia LOD0..LOD3`);
    assert.equal(gltf.materials.length, 1, `${m.file}: 1 material PBR`);
    assert.equal(gltf.images.length, 1, `${m.file}: 1 textura embutida`);
    assert.deepEqual(gltf.scenes[0].nodes, [0], `${m.file}: cena só LOD0`);
    const tris = gltf.meshes.map((mesh) =>
      mesh.primitives.reduce((s, p) => s + gltf.accessors[p.indices].count / 3, 0));
    assert.ok(tris[0] <= 2000, `${m.file}: LOD0 ${tris[0]} tris acima do teto 2000`);
    assert.ok(tris[0] >= 800, `${m.file}: LOD0 ${tris[0]} tris vazio demais`);
    for (let i = 1; i < 4; i++) {
      assert.ok(tris[i] < tris[i - 1], `${m.file}: LOD não monotônico ${tris}`);
      const ratio = tris[i] / tris[i - 1];
      assert.ok(ratio >= 0.3 && ratio <= 0.75,
        `${m.file}: razão LOD${i} ${ratio.toFixed(2)} fora da banda 0.3..0.75`);
    }
    const pos = gltf.accessors[gltf.meshes[0].primitives[0].attributes.POSITION];
    assert.ok(Math.abs(pos.min[1]) < 0.02, `${m.file}: pivô fora da base y=${pos.min[1]}`);
    const len = Math.max(pos.max[0] - pos.min[0], pos.max[2] - pos.min[2]);
    assert.ok(len >= m.minLen, `${m.file}: escala ${len.toFixed(2)} m abaixo do real`);
    assert.ok(pos.max[1] <= m.maxH, `${m.file}: altura ${pos.max[1].toFixed(2)} m acima do real`);
  }
});

test('mascotes: receita reproduz os GLBs byte a byte (determinismo)', () => {
  const out = mkdtempSync(join(tmpdir(), 'mascotes-guilda-'));
  execFileSync('python3', [join(root, 'scripts/forge_mascotes_guilda.py'),
    '--out', out], { encoding: 'utf8' });
  for (const m of MASCOTES) {
    const versionado = readFileSync(join(root, DIR, `${m.file}.glb`));
    const reforjado = readFileSync(join(out, `${m.file}.glb`));
    assert.equal(
      createHash('sha256').update(reforjado).digest('hex'),
      createHash('sha256').update(versionado).digest('hex'),
      `${m.file}: reforja divergiu do GLB versionado`);
  }
});
