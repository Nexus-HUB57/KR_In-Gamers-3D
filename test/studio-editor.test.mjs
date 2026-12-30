// Testes do editor mínimo do Studio (auditoria 2026-12-30) —
// roda com: node --test test/studio-editor.test.mjs
// Contratos de presença em panel/studio.html (sem executar a página):
// aba editor, viewport próprio sem CDN, órbita toque/mouse, seleção
// asset+LOD, material visual (cor/roughness), export GLB auditado com
// hash do measured-status e layout responsivo de celular. O editor é
// mínimo de propósito: não esculpe malha nem altera o GLB exportado.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const html = readFileSync(join(root, 'panel/studio.html'), 'utf8');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const measured = JSON.parse(readFileSync(join(root, 'panel/measured-status.json'), 'utf8'));

test('editor: aba própria no Studio (nav + seção, deep-link ?tab=editor)', () => {
  assert.match(html, /data-tab="editor"/);
  assert.match(html, /id="tab-editor"/);
  // o showTab genérico já resolve ?tab=editor; o editor inicializa lazy
  assert.match(html, /querySelector\('nav \[data-tab="editor"\]'\)/);
  assert.match(html, /getElementById\('tab-editor'\)/);
});

test('editor: viewport canvas próprio, WebGL + fallback canvas2d, zero CDN', () => {
  assert.match(html, /<canvas id="edCanvas"/);
  assert.match(html, /getContext\('webgl'\)/);
  assert.match(html, /getContext\('2d'\)/, 'fallback canvas2d wireframe obrigatório');
  assert.doesNotMatch(html, /<script[^>]+src=/, 'nenhum script externo (CDN proibido)');
  assert.doesNotMatch(html, /<link[^>]+href=/, 'nenhum stylesheet externo (CDN proibido)');
  assert.doesNotMatch(html, /(?:src|href)="https?:\/\//, 'nenhum recurso http(s) externo');
  // CSP da página continua fechada: só artefatos do próprio repo
  assert.match(html, /Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'/);
});

test('editor: parse GLB no navegador (magic glTF, chunks JSON/BIN, accessors)', () => {
  assert.match(html, /0x46546c67/, 'magic glTF conferido antes de parsear');
  assert.match(html, /0x4e4f534a/, 'chunk JSON');
  assert.match(html, /0x004e4942/, 'chunk BIN');
  assert.match(html, /attributes\.POSITION/);
  assert.match(html, /attributes\.NORMAL/);
  assert.match(html, /_LOD\(\\d\+\)\$/, 'LOD lido do nome da malha *_LOD0..3');
});

test('editor: órbita por toque/mouse (Pointer Events, pinça, roda, reset)', () => {
  for (const ev of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
    assert.ok(html.includes(`addEventListener('${ev}'`), `falta listener ${ev}`);
  }
  assert.match(html, /setPointerCapture/);
  assert.match(html, /pinchDist/, 'pinça de dois ponteiros = zoom');
  assert.match(html, /addEventListener\('wheel'/);
  assert.match(html, /touch-action: none/, 'canvas não pode rolar a página ao orbitar');
  assert.match(html, /id="edResetView"/);
});

test('editor: seleção de asset + LOD a partir do measured-status', () => {
  assert.match(html, /<select id="edAsset">/);
  assert.match(html, /<select id="edLod">/);
  assert.match(html, /readJson\('measured-status\.json'\)/);
  assert.match(html, /assets_glb/);
  assert.match(html, /fetch\('\.\.\/' \+ entry\.arquivo\)/, 'GLB buscado pelo caminho do manifesto');
});

test('editor: troca de material visual (cor + roughness, com reset)', () => {
  assert.match(html, /<input type="color" id="edColor"/);
  assert.match(html, /<input type="range" id="edRough" min="0" max="1"/);
  assert.match(html, /uColor/);
  assert.match(html, /uRoughness/);
  assert.match(html, /baseColorFactor/, 'cor inicial vem do material real do GLB');
  assert.match(html, /roughnessFactor/, 'roughness inicial vem do material real do GLB');
  assert.match(html, /id="edResetMat"/);
  // honestidade de escopo: prévia visual, sem esculpir nem alterar o GLB
  assert.match(html, /Não esculpe malha/);
  assert.match(html, /prévia visual/);
});

test('editor: export GLB auditado (download versionado + hash + auditoria)', () => {
  assert.match(html, /id="edExport"[^>]*download/, 'link de download do asset versionado');
  assert.match(html, /link\.href = '\.\.\/' \+ e\.arquivo/);
  assert.match(html, /id="edHash"/);
  assert.match(html, /e\.sha256/, 'hash exibido vem do measured-status');
  assert.match(html, /crypto\.subtle\.digest\('SHA-256'/, 'hash conferível na própria página');
  assert.match(html, /id="edVerify"/);
  assert.match(html, /reports\/audit_report\.json/, 'auditoria complementar exibida quando existe');
  assert.match(html, /sem alteração/, 'export não finge aplicar o material visual');
});

test('editor: responsivo celular (viewport, coluna única, alvos de toque)', () => {
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
  assert.match(html, /#edCanvas \{[^}]*width: 100%/);
  assert.match(html, /@media \(max-width: 640px\) \{[^}]*\.ed-wrap \{ grid-template-columns: minmax\(0, 1fr\)/s);
  assert.match(html, /min-height: 44px/, 'alvos de toque ≥ 44px no celular');
});

test('editor: manifesto medido sustenta o editor (assets GLB com SHA-256)', () => {
  assert.ok(Array.isArray(measured.assets_glb) && measured.assets_glb.length > 0);
  for (const a of measured.assets_glb) {
    assert.match(a.arquivo, /^assets\/.+\.glb$/, `arquivo fora do padrão: ${a.arquivo}`);
    assert.match(a.sha256, /^[0-9a-f]{64}$/, `sha256 inválido: ${a.arquivo}`);
    assert.ok(a.bytes > 0 && a.triangulos > 0 && a.meshes >= 1);
  }
});

test('editor: teste registrado no package.json (npm test + atalho)', () => {
  assert.ok(
    pkg.scripts.test.includes('test/studio-editor.test.mjs'),
    'scripts.test precisa incluir test/studio-editor.test.mjs',
  );
  assert.equal(pkg.scripts['test:studio-editor'], 'node --test test/studio-editor.test.mjs');
});
