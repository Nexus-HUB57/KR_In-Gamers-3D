// Guarda anti-inflação do primeiro nó externo (Frente C, Lucas 2026-12-30):
// ForgeNet só muda de nome com medição publicada — distribuída medida exige
// recibo verificado + operadores distintos declarados; descentralizada é
// proibida até >1 operador E >1 coordenador federado medidos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  classifyForgeNet, readinessIssues, assertNoSecrets, buildMeasurementRecord,
} from '../scripts/forgenet-primeiro-no.mjs';
import { createNodeIdentity } from '../src/forgenet/jobs.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

test('primeiro-no: sem nó externo medido, o nome continua local/distribuível', () => {
  const c = classifyForgeNet({});
  assert.equal(c.decentralized, false);
  assert.equal(c.distributedMeasured, false);
  assert.match(c.label, /nenhum nó externo medido/);
});

test('primeiro-no: 1 nó externo + coordenador central = distribuída medida, nunca descentralizada', () => {
  const c = classifyForgeNet({ externalNodesVerified: 1, distinctOperators: 2, coordinators: 1 });
  assert.equal(c.distributedMeasured, true);
  assert.equal(c.decentralized, false);
  assert.match(c.label, /coordenador central/);
});

test('primeiro-no: descentralizada exige >1 operador E federação de coordenadores', () => {
  // >1 operador sozinho não basta (fila segue sob 1 coordenador).
  assert.equal(classifyForgeNet({
    externalNodesVerified: 5, distinctOperators: 3, coordinators: 1, federatedCoordinators: false,
  }).decentralized, false);
  // Federação declarada sem operadores distintos também não basta.
  assert.equal(classifyForgeNet({
    externalNodesVerified: 5, distinctOperators: 1, coordinators: 2, federatedCoordinators: true,
  }).decentralized, false);
  assert.equal(classifyForgeNet({
    externalNodesVerified: 5, distinctOperators: 3, coordinators: 2, federatedCoordinators: true,
  }).decentralized, true);
});

test('primeiro-no: prontidão bloqueia fora do loopback sem token e avisa HTTP em claro', () => {
  const semToken = readinessIssues({ coordinatorUrl: 'https://exemplo.invalid:8787', tokenPresent: false, nodeMajor: 22 });
  assert.ok(semToken.problems.some((p) => /FORGENET_TOKEN/.test(p)));
  const httpClaro = readinessIssues({ coordinatorUrl: 'http://192.168.0.10:8787', tokenPresent: true, nodeMajor: 22 });
  assert.equal(httpClaro.problems.length, 0);
  assert.ok(httpClaro.warnings.some((w) => /TLS/.test(w)));
  const loopback = readinessIssues({ coordinatorUrl: 'http://127.0.0.1:8787', tokenPresent: false, nodeMajor: 22 });
  assert.ok(loopback.warnings.some((w) => /NÃO conta como nó externo/.test(w)));
  assert.ok(readinessIssues({ coordinatorUrl: 'https://h', tokenPresent: true, nodeMajor: 16 })
    .problems.some((p) => /Node >= 18/.test(p)));
});

test('primeiro-no: registro publicável recusa segredo e não infla sem operadores distintos', () => {
  assert.throws(() => assertNoSecrets({ receipt: { token: 'x' } }), /proibido/);
  assert.throws(() => assertNoSecrets({ node: { privateKeyPem: 'x' } }), /proibido/);
  const identity = createNodeIdentity();
  const base = {
    measuredAt: '2026-12-30T00:00:00.000Z', commit: 'abc1234',
    coordinatorUrl: 'https://exemplo.invalid', assetFile: 'a.glb',
    assetSha256: '0'.repeat(64), assetBytes: 10, jobType: 'asset.measure', jobId: 'job-1',
    receipt: {
      jobId: 'job-1', nodeId: identity.nodeId, resultHash: '1'.repeat(64), execMs: 3,
      timestamp: 1, nonce: 'n', signature: 's', verifiedBy: 're-execution',
      completedAt: 2, result: { triangles: 2 },
    },
    node: {
      nodeId: identity.nodeId, publicKeyPem: identity.publicKeyPem,
      capacity: { hashPerSec: 1000 }, jobsDone: 1, jobsRejected: 0, jobsFailed: 0,
    },
    workerMachine: 'máquina declarada', signatureValid: true,
  };
  // Mesmo operador dos dois lados: job fechado não vira "nó externo".
  const mesmo = buildMeasurementRecord({ ...base, operatorCoordinator: 'Lucas', operatorWorker: 'lucas' });
  assert.equal(mesmo.attestation.distinctOperatorsDeclared, false);
  assert.match(mesmo.classification, /nenhum nó externo medido/);
  assert.equal(mesmo.decentralized, false);
  // Operadores distintos + recibo verificado: distribuída medida, central.
  const distinto = buildMeasurementRecord({ ...base, operatorCoordinator: 'Operador A', operatorWorker: 'Operador B' });
  assert.match(distinto.classification, /distribuída medida/);
  assert.equal(distinto.decentralized, false);
  assert.equal(distinto.checks.nodeIdMatchesPublicKey, true);
  assert.ok(!JSON.stringify(distinto).includes('privateKey'));
});

test('primeiro-no: runbook, script e gate 11 declarados sem inflar', () => {
  assert.ok(existsSync(join(root, 'docs/FORGENET_PRIMEIRO_NO_EXTERNO.md')), 'runbook ausente');
  const doc = read('docs/FORGENET_PRIMEIRO_NO_EXTERNO.md');
  for (const trecho of ['FORGENET_TOKEN', 're-execução', 'recibo', 'descentralizada',
    'mais de um operador', '0 nós externos medidos', 'forgenet-primeiro-no']) {
    assert.ok(doc.includes(trecho), `runbook sem "${trecho}"`);
  }
  const pkg = JSON.parse(read('package.json'));
  assert.ok(pkg.scripts['forgenet:primeiro-no'], 'script forgenet:primeiro-no fora do package.json');
  assert.ok(pkg.scripts.test.includes('forgenet-primeiro-no.test.mjs'),
    'guarda fora do npm test não guarda nada');
  const ci = read('.github/workflows/ci.yml');
  assert.match(ci, /gate11-viewport:/, 'job do gate 11 ausente no CI');
  assert.match(ci, /viewport_wgpu/, 'job do gate 11 não nomeia o viewport');
  // O job principal continua declarando o skip; quem prova o 11 é o job
  // separado — status.json do harness não pode fingir cobertura total.
  assert.match(ci, /--skip 11/, 'skip do gate 11 no job principal deve continuar declarado');
});
