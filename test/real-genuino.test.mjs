// Guarda anti-inflação — missão Lucas 2026-12-24: "corrigir o que está
// inflado e medir o que não for medido... quero real e genuíno".
// Nenhuma capacidade não medida pode ser afirmada como produção na
// descrição do pacote nem na abertura do README. O estado real vive em
// docs/REAL_E_GENUINO.md + panel/measured-status.json (harness medido).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

// Claims que só podem existir nomeados como simulação/protótipo/visão,
// nunca como capacidade de produção na vitrine (package.json + topo README).
const INFLADOS = [
  'x122',
  'GPU descentralizada',
  '1 BTC autorizado',
  'engenharia reversa',
  'loop perpétuo',
  '77 bibliotecas',
  '11 orquestradores',
  'força computacional',
];

test('real-genuino: package.json não afirma capacidade não medida', () => {
  const pkg = JSON.parse(read('package.json'));
  for (const termo of INFLADOS) {
    assert.ok(
      !pkg.description.includes(termo),
      `description afirma "${termo}" sem medição — nomear como protótipo/simulação ou remover`,
    );
  }
  assert.match(pkg.description, /protótipo|simulação/i,
    'description deve classificar honestamente o que é protótipo/simulação');
});

test('real-genuino: abertura do README classifica provado x simulação', () => {
  const topo = read('README.md').split('\n').slice(0, 40).join('\n');
  assert.match(topo, /Estado real medido/, 'README deve abrir com o estado real medido');
  assert.match(topo, /REAL_E_GENUINO\.md/, 'README deve apontar para docs/REAL_E_GENUINO.md');
  const intro = read('README.md').split('\n').slice(0, 8).join('\n');
  for (const termo of INFLADOS) {
    assert.ok(!intro.includes(termo), `intro do README afirma "${termo}" como fato presente`);
  }
});

test('real-genuino: medição datada existe e cobre os 10 assets GLB', () => {
  assert.ok(existsSync(join(root, 'panel/measured-status.json')),
    'panel/measured-status.json ausente — rodar npm run measure');
  const m = JSON.parse(read('panel/measured-status.json'));
  assert.ok(m.generated_at, 'medição sem data não é medição');
  assert.equal(m.assets_glb.length, 10, 'barril, tanque, Hummer, Apache, 5 ossadas e Higgins de Arukheea medidos');
  for (const a of m.assets_glb) {
    assert.ok(a.vertices > 0 && a.triangulos > 0, `${a.arquivo} sem geometria medida`);
    assert.match(a.sha256, /^[0-9a-f]{64}$/, `${a.arquivo} sem hash`);
    assert.equal(a.deterministico, true, `${a.arquivo} hash instável entre leituras`);
  }
  assert.ok(Array.isArray(m.nao_medido) && m.nao_medido.length > 0,
    'o não medido deve ser declarado, nunca estimado como fato');
});

test('real-genuino: harness de medição ligado no package.json', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.ok(pkg.scripts.measure, 'script measure ausente');
  assert.ok(existsSync(join(root, 'scripts/measure-real.mjs')), 'scripts/measure-real.mjs ausente');
  assert.ok(pkg.scripts.test.includes('real-genuino'), 'guarda fora do npm test não guarda nada');
});
