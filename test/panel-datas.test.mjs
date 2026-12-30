// Datas das fontes do painel em destaque (auditoria Forge3D, Lucas 2026-12-30):
// studio.html mostra data/idade de status, feed, measured e audit, com aviso
// STALE quando a fonte passa de 48h (ou não traz data parseável). Sem inflar:
// fonte sem data aparece como sem data — nunca com data inventada.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const html = read('../panel/studio.html');

const FONTES = [
  ['dataStatus', 'studio_status.json'],
  ['dataFeed', 'forgenet-studio-feed.json'],
  ['dataMeasured', 'measured-status.json'],
  ['dataAudit', '../reports/audit_report.json'],
];

test('studio.html tem card de data em destaque para as 4 fontes', () => {
  for (const [id, fonte] of FONTES) {
    assert.ok(html.includes(`id="${id}"`), `card ${id} ausente`);
    assert.ok(html.includes(fonte), `fonte ${fonte} não é lida pelo painel`);
    assert.ok(html.includes(`pintarDataFonte('${id}'`), `${id} não é pintado a partir da fonte`);
  }
});

test('aviso stale >48h está no painel (limiar e texto)', () => {
  assert.ok(html.includes('const STALE_MS = 48 * 60 * 60 * 1000'), 'limiar de 48h ausente/alterado');
  assert.ok(html.includes('STALE >48h'), 'texto do aviso stale ausente');
  assert.ok(html.includes('sem data no arquivo'), 'fonte sem data tem que aparecer como sem data');
});

// Extrai a função pura do próprio HTML: o teste cobra a lógica que a página roda,
// não uma cópia que pode divergir dela.
function idadeFonteDoHtml() {
  const ini = html.indexOf('// [idadeFonte:inicio]');
  const fim = html.indexOf('// [idadeFonte:fim]');
  assert.ok(ini >= 0 && fim > ini, 'marcadores idadeFonte ausentes no studio.html');
  const bloco = html.slice(ini, fim);
  return new Function(`${bloco}; return idadeFonte;`)();
}

test('idadeFonte: fresco até 48h, stale depois de 48h', () => {
  const idadeFonte = idadeFonteDoHtml();
  const agora = Date.parse('2026-12-30T12:00:00Z');
  const horasAtras = (h) => new Date(agora - h * 3600000).toISOString();
  assert.equal(idadeFonte(horasAtras(1), agora).stale, false);
  assert.equal(idadeFonte(horasAtras(47), agora).stale, false);
  assert.equal(idadeFonte(horasAtras(48), agora).stale, false, 'exatamente 48h ainda não é >48h');
  assert.equal(idadeFonte(horasAtras(49), agora).stale, true);
  assert.equal(idadeFonte(horasAtras(24 * 10), agora).stale, true);
  assert.match(idadeFonte(horasAtras(49), agora).rotulo, /^há 2d 1h$/);
});

test('idadeFonte: sem data ou data inválida é stale, nunca fresco inventado', () => {
  const idadeFonte = idadeFonteDoHtml();
  const agora = Date.parse('2026-12-30T12:00:00Z');
  for (const iso of [null, undefined, '', 'não-é-data']) {
    const info = idadeFonte(iso, agora);
    assert.equal(info.semData, true, `iso=${String(iso)} deveria ser semData`);
    assert.equal(info.stale, true, `iso=${String(iso)} deveria ser stale`);
  }
});

test('fontes versionadas trazem o campo de data que o painel lê (audit pode não trazer)', () => {
  const status = JSON.parse(read('../panel/studio_status.json'));
  const feed = JSON.parse(read('../panel/forgenet-studio-feed.json'));
  const measured = JSON.parse(read('../panel/measured-status.json'));
  assert.ok(Number.isFinite(Date.parse(status.generated_at)), 'studio_status.json sem generated_at parseável');
  assert.ok(Number.isFinite(Date.parse(feed.generatedAt)), 'feed sem generatedAt parseável');
  assert.ok(Number.isFinite(Date.parse(measured.generated_at)), 'measured-status.json sem generated_at parseável');
  // reports/audit_report.json hoje não traz data: o painel tem que tratar a
  // ausência (semData/stale), não quebrar nem inventar. Se um dia trouxer
  // generated_at/generatedAt, o mesmo caminho lê.
  const audit = JSON.parse(read('../reports/audit_report.json'));
  const dataAudit = audit.generated_at ?? audit.generatedAt ?? null;
  assert.ok(dataAudit === null || Number.isFinite(Date.parse(dataAudit)),
    'audit com data presente mas não parseável');
  assert.ok(html.includes("rep.generated_at ?? rep.generatedAt ?? null"),
    'painel não lê a data do audit com fallback honesto');
});

test('package.json registra este teste no npm test', () => {
  const pkg = JSON.parse(read('../package.json'));
  assert.ok(pkg.scripts.test.includes('test/panel-datas.test.mjs'),
    'test/panel-datas.test.mjs fora do script test — CI não rodaria a guarda');
});
