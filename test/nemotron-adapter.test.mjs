// Gate 1 Nemotron × Forge3D — prova honesta: no CI nenhum modelo roda;
// prova-se o fallback determinístico, o schema, o recibo e que o caminho
// de endpoint só se declara quando um endpoint (mock) responde e valida.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  NEMOTRON_GATE1, critiqueRecipe, deterministicCritique, verifyCritiqueReceipt,
} from '../src/nemotron/adapter.mjs';

const RECIPE = { family: 'barril', tris: 3333, materials: 1, textureSize: 512, pivotY: 0 };
const BUDGET = { maxTris: 8000 };

test('nemotron gate1: não é integração oficial NVIDIA', () => {
  assert.equal(NEMOTRON_GATE1.officialNvidiaIntegration, false);
  assert.match(NEMOTRON_GATE1.status, /community/);
});

test('sem endpoint: fallback determinístico nomeado, modelo null', async () => {
  const r = await critiqueRecipe(RECIPE, BUDGET, { env: {} });
  assert.equal(r.receipt.source, 'deterministic-fallback');
  assert.equal(r.receipt.model, null);
  assert.match(r.receipt.fallbackReason, /não configurado/);
  assert.equal(r.critique.verdict, 'approve');
  assert.ok(r.receipt.latencyMs >= 0);
  assert.ok(r.receipt.evaSuggestion.nome);
  assert.match(r.receipt.evaSuggestion.nota, /alocação oficial/);
});

test('fallback é determinístico: mesma entrada, mesma crítica e hashes', async () => {
  const a = await critiqueRecipe(RECIPE, BUDGET, { env: {} });
  const b = await critiqueRecipe(RECIPE, BUDGET, { env: {} });
  assert.deepEqual(a.critique, b.critique);
  assert.equal(a.receipt.inputHash, b.receipt.inputHash);
  assert.equal(a.receipt.outputHash, b.receipt.outputHash);
});

test('regras de orçamento: estouro de tris/materiais/textura/pivô vira risco', () => {
  const c = deterministicCritique(
    { family: 'x', tris: 20000, materials: 4, textureSize: 4096, pivotY: 0.5 }, BUDGET);
  assert.equal(c.verdict, 'reject');
  assert.equal(c.risks.length, 4);
});

test('endpoint mock válido: source nemotron-endpoint, modelo e latência medidos', async () => {
  const fetchImpl = async (url, opts) => {
    assert.match(url, /\/chat\/completions$/);
    assert.equal(JSON.parse(opts.body).model, 'modelo-do-operador');
    return {
      ok: true,
      text: async () => JSON.stringify({
        choices: [{ message: { content: JSON.stringify(
          { verdict: 'revise', risks: ['silhueta fraca'], suggestions: ['reforçar crista'] }) } }],
      }),
    };
  };
  const r = await critiqueRecipe(RECIPE, BUDGET, {
    env: { NEMOTRON_BASE_URL: 'https://endpoint.example/v1', NEMOTRON_MODEL: 'modelo-do-operador' },
    fetchImpl,
  });
  assert.equal(r.receipt.source, 'nemotron-endpoint');
  assert.equal(r.receipt.model, 'modelo-do-operador');
  assert.equal(r.receipt.fallbackReason, null);
  assert.equal(r.critique.verdict, 'revise');
});

test('endpoint fora do schema ou com erro: fallback, sem afirmar modelo', async () => {
  const bad = async () => ({ ok: true, text: async () => '{"choices":[{"message":{"content":"não-json"}}]}' });
  const env = { NEMOTRON_BASE_URL: 'https://endpoint.example/v1', NEMOTRON_MODEL: 'm' };
  const r1 = await critiqueRecipe(RECIPE, BUDGET, { env, fetchImpl: bad });
  assert.equal(r1.receipt.source, 'deterministic-fallback');
  assert.equal(r1.receipt.model, null);
  const down = async () => { throw new Error('ECONNREFUSED'); };
  const r2 = await critiqueRecipe(RECIPE, BUDGET, { env, fetchImpl: down });
  assert.equal(r2.receipt.source, 'deterministic-fallback');
  assert.match(r2.receipt.fallbackReason, /ECONNREFUSED/);
});

test('endpoint remoto sem HTTPS é recusado antes de qualquer chamada', async () => {
  let called = false;
  const r = await critiqueRecipe(RECIPE, BUDGET, {
    env: { NEMOTRON_BASE_URL: 'http://endpoint.example/v1', NEMOTRON_MODEL: 'm' },
    fetchImpl: async () => { called = true; throw new Error('não devia chamar'); },
  });
  assert.equal(called, false);
  assert.match(r.receipt.fallbackReason, /HTTPS/);
});

test('chave do operador nunca aparece no recibo nem no erro', async () => {
  const env = {
    NEMOTRON_BASE_URL: 'https://endpoint.example/v1', NEMOTRON_MODEL: 'm',
    NEMOTRON_API_KEY: 'chave-secreta-do-operador',
  };
  const down = async () => { throw new Error('falha qualquer'); };
  const r = await critiqueRecipe(RECIPE, BUDGET, { env, fetchImpl: down });
  assert.ok(!JSON.stringify(r).includes('chave-secreta-do-operador'));
});

test('recibo verifica e adulteração quebra', async () => {
  const r = await critiqueRecipe(RECIPE, BUDGET, { env: {} });
  assert.equal(verifyCritiqueReceipt(RECIPE, BUDGET, r), true);
  const tampered = structuredClone(r);
  tampered.critique.verdict = 'reject';
  assert.equal(verifyCritiqueReceipt(RECIPE, BUDGET, tampered), false);
});
