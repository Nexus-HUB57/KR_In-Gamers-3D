// Guarda BAIT Forge Fase 0 — créditos internos experimentais, flag desligada.
// Prova: sem flag nada opera; com flag, cotar/reservar/entregar/recibo
// amarra receita+custo+hash do asset; nenhuma operação de valor real existe.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  BAIT_CREDITS_FLAG,
  baitCreditsEnabled,
  quoteForgeCost,
  BaitForgeCredits,
} from '../src/bait/credits.mjs';

const RECIPE = { family: 'barril', triangles: 1592, texturePx: 512, lodLevels: 3 };
const ASSET_HASH = 'a'.repeat(64);

test('flag nasce desligada e só liga explicitamente', () => {
  assert.equal(BAIT_CREDITS_FLAG, 'FORGE_BAIT_CREDITS');
  assert.equal(baitCreditsEnabled({}), false);
  assert.equal(baitCreditsEnabled({ FORGE_BAIT_CREDITS: '0' }), false);
  assert.equal(baitCreditsEnabled({ FORGE_BAIT_CREDITS: '1' }), true);
  const off = new BaitForgeCredits();
  assert.equal(off.enabled, false);
  assert.throws(() => off.grantInternal('studio', 100), /desligada/);
  assert.throws(() => off.reserve('studio', RECIPE), /desligada/);
});

test('custo é determinístico, inteiro e cresce com a receita', () => {
  const a = quoteForgeCost(RECIPE);
  assert.equal(a, quoteForgeCost({ ...RECIPE }));
  assert.ok(Number.isInteger(a) && a > 0);
  assert.ok(quoteForgeCost({ ...RECIPE, triangles: 20000 }) > a);
  assert.ok(quoteForgeCost({ ...RECIPE, texturePx: 2048 }) > a);
  assert.throws(() => quoteForgeCost({ family: '', triangles: 1 }), TypeError);
  assert.throws(() => quoteForgeCost({ family: 'x', triangles: -1 }), TypeError);
});

test('fluxo reservar → entregar emite recibo amarrado e debita uma vez', () => {
  const ledger = new BaitForgeCredits({ enabled: true });
  ledger.grantInternal('studio', 1000);
  const cost = quoteForgeCost(RECIPE);
  const hold = ledger.reserve('studio', RECIPE);
  assert.equal(hold.cost, cost);
  assert.equal(ledger.balance('studio').available, 1000 - cost);
  assert.equal(ledger.balance('studio').reserved, cost);
  const receipt = ledger.deliver(hold.id, ASSET_HASH);
  assert.equal(receipt.cost, cost);
  assert.equal(receipt.assetHash, ASSET_HASH);
  assert.match(receipt.receiptHash, /^[0-9a-f]{64}$/);
  assert.equal(receipt.unit, 'BAIT_CREDITO_INTERNO_SEM_VALOR');
  assert.equal(ledger.balance('studio').available, 1000 - cost);
  assert.equal(ledger.balance('studio').reserved, 0);
  assert.throws(() => ledger.deliver(hold.id, ASSET_HASH), /já/);
});

test('saldo insuficiente, cancelamento devolve e hash inválido rejeita', () => {
  const ledger = new BaitForgeCredits({ enabled: true });
  ledger.grantInternal('studio', 1);
  assert.throws(() => ledger.reserve('studio', RECIPE), /insuficiente/);
  ledger.grantInternal('studio', 1000);
  const hold = ledger.reserve('studio', RECIPE);
  assert.throws(() => ledger.deliver(hold.id, 'xyz'), TypeError);
  ledger.cancel(hold.id);
  assert.equal(ledger.balance('studio').reserved, 0);
  assert.throws(() => ledger.cancel(hold.id), /já/);
});

test('nenhuma operação de valor real existe na API nem no módulo', () => {
  const ledger = new BaitForgeCredits({ enabled: true });
  for (const op of ['transfer', 'withdraw', 'deposit', 'buy', 'sell', 'swap', 'stake', 'lend', 'mine', 'custody']) {
    assert.equal(typeof ledger[op], 'undefined', `operação proibida exposta: ${op}`);
  }
  const src = readFileSync(new URL('../src/bait/credits.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /fetch\(|https?:\/\/|privateKey|seed|mnemonic|wallet/i);
});
