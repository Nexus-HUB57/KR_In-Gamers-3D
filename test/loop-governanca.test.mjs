// Guarda de governança do loop (decisão de Lucas, 2026-12-24): o loop não
// morre e os schedules não mudam, mas nenhum tick commita direto na main —
// estado só entra via PR com o CI gates verde. Se um workflow voltar a dar
// push direto na main, este teste reprova no CI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const dir = new URL('../.github/workflows/', import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith('.yml'));
const read = (f) => readFileSync(new URL(f, dir), 'utf8');

const PERSIST = [
  'agentic-heartbeat.yml', 'agentic-relay.yml', 'agentic-sdk-e2e.yml',
  'bait-treasury.yml', 'brain-reexplora.yml', 'fabric-rebalance.yml',
  'forgenet-e2e.yml', 'forgenet-tick.yml', 'lora-tor-sync.yml',
];

test('nenhum workflow dá push direto na main', () => {
  for (const f of files) {
    assert.ok(!read(f).includes('git push origin main'), `${f} voltou a commitar direto na main`);
  }
});

test('os 9 ticks que persistem estado usam loop-pr-persist com permissões de PR+CI', () => {
  for (const f of PERSIST) {
    const t = read(f);
    assert.ok(t.includes('scripts/loop-pr-persist.sh'), `${f} sem persist via PR`);
    assert.ok(t.includes('pull-requests: write'), `${f} sem pull-requests: write`);
    assert.ok(t.includes('actions: write'), `${f} sem actions: write (disparar gates)`);
    assert.ok(t.includes('schedule:'), `${f} perdeu o schedule — o loop não morre`);
  }
});

test('ci.yml aceita workflow_dispatch (gates na branch do tick)', () => {
  assert.ok(read('ci.yml').includes('workflow_dispatch'));
});

test('script de persist espera o CI verde antes de mergear', () => {
  const s = readFileSync(new URL('../scripts/loop-pr-persist.sh', import.meta.url), 'utf8');
  assert.ok(s.includes('gh pr create'));
  assert.ok(s.includes('gh run watch'));
  assert.ok(s.indexOf('gh run watch') < s.indexOf('gh pr merge'), 'merge só depois do CI');
  assert.ok(!s.includes('push origin main'));
});
