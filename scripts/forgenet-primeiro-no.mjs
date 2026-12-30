#!/usr/bin/env node
// ForgeNet · primeiro nó externo — prontidão + medição publicável.
//
// O que este script faz (e o que ele NÃO faz):
//   --check   prontidão: Node, token presente (sem imprimir o valor),
//             /health do coordenador, asset legível e dentro do teto.
//   --submit  submete 1 job real (asset.measure por padrão), espera o
//             worker externo fechar, confere o recibo assinado contra a
//             chave pública registrada e grava o registro de medição.
//   Ele NÃO prova sozinho que a máquina do worker é externa: externalidade
//   é atestação dos operadores (campos declarados no registro). O que ele
//   prova é: job fechado por nó registrado com prova de posse, recibo
//   Ed25519 válido e resultado aceito pelo coordenador só após
//   re-execução determinística (verifiedBy=re-execution).
//   Ele NUNCA classifica a rede como descentralizada: com 1 coordenador
//   isso é proibido (ver docs/FORGENET_PRIMEIRO_NO_EXTERNO.md).
//
// Token: só via ambiente FORGENET_TOKEN — nunca argv, log ou registro.
// Uso:
//   FORGENET_TOKEN=... node scripts/forgenet-primeiro-no.mjs --check \
//     --coordinator https://HOST --asset assets/SM_Barril_CIGKV.glb
//   FORGENET_TOKEN=... node scripts/forgenet-primeiro-no.mjs --submit \
//     --coordinator https://HOST --asset assets/SM_Barril_CIGKV.glb \
//     --commit <sha-do-codigo-rodando> \
//     --operator-coordinator "<quem opera o coordenador>" \
//     --operator-worker "<quem opera a maquina externa>" \
//     --worker-machine "<descricao publica da maquina externa>" \
//     --out reports/forgenet-primeiro-no-AAAA-MM-DD.json
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyReceipt, nodeIdFromPublicKeyPem } from '../src/forgenet/jobs.mjs';

export const MAX_PAYLOAD_BYTES = 16 * 1024 * 1024;
const LOOPBACK = new Set(['127.0.0.1', '::1', 'localhost']);

// Escada honesta de nomes. "descentralizada" exige TODOS: >1 operador
// independente, >1 coordenador federado (sem ponto único de controle da
// fila) e nós externos medidos. Faltando qualquer um, o nome é menor.
export function classifyForgeNet({
  externalNodesVerified = 0,
  distinctOperators = 1,
  coordinators = 1,
  federatedCoordinators = false,
} = {}) {
  if (externalNodesVerified < 1) {
    return {
      label: 'local/distribuível — nenhum nó externo medido',
      decentralized: false,
      distributedMeasured: false,
    };
  }
  if (distinctOperators > 1 && coordinators > 1 && federatedCoordinators) {
    return {
      label: 'descentralizada (critérios mínimos atingidos e medidos)',
      decentralized: true,
      distributedMeasured: true,
    };
  }
  return {
    label: `distribuída medida — ${externalNodesVerified} nó(s) externo(s) verificado(s), coordenador central`,
    decentralized: false,
    distributedMeasured: true,
  };
}

// Prontidão sem rede: devolve problemas (bloqueiam) e avisos (não bloqueiam,
// mas ficam registrados). Nunca recebe nem devolve o valor do token.
export function readinessIssues({ coordinatorUrl, tokenPresent, nodeMajor }) {
  const problems = [];
  const warnings = [];
  let url = null;
  try { url = new URL(coordinatorUrl); } catch { problems.push('URL do coordenador inválida'); }
  if (!Number.isFinite(nodeMajor) || nodeMajor < 18) {
    problems.push(`Node >= 18 obrigatório (engines do package.json); detectado major=${nodeMajor}`);
  }
  if (url) {
    const loopback = LOOPBACK.has(url.hostname);
    if (!loopback && !tokenPresent) {
      problems.push('coordenador fora do loopback sem FORGENET_TOKEN no ambiente');
    }
    if (!loopback && url.protocol !== 'https:') {
      warnings.push('HTTP puro fora do loopback: token trafega em claro — usar TLS/reverse proxy ou VPN/LAN fechada');
    }
    if (loopback) {
      warnings.push('coordenador em loopback: worker na mesma máquina NÃO conta como nó externo');
    }
  }
  return { problems, warnings };
}

const SECRET_KEY = /token|private|secret|password|senha/i;

// Registro publicável: só o que pode ir para o repo. Qualquer chave com
// cara de segredo reprova a gravação — medição publicada não vaza token
// nem chave privada do worker.
export function assertNoSecrets(value, path = '$') {
  if (Array.isArray(value)) {
    value.forEach((v, i) => assertNoSecrets(v, `${path}[${i}]`));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (SECRET_KEY.test(k)) throw new Error(`campo proibido no registro publicável: ${path}.${k}`);
      assertNoSecrets(v, `${path}.${k}`);
    }
  }
}

export function buildMeasurementRecord({
  measuredAt, commit, coordinatorUrl, assetFile, assetSha256, assetBytes,
  jobType, jobId, receipt, node, operatorCoordinator, operatorWorker,
  workerMachine, signatureValid,
}) {
  const distinctOperators =
    operatorCoordinator && operatorWorker &&
    operatorCoordinator.trim().toLowerCase() !== operatorWorker.trim().toLowerCase() ? 2 : 1;
  const verified = Boolean(
    receipt && receipt.verifiedBy === 're-execution' && signatureValid &&
    node && receipt.nodeId === node.nodeId,
  );
  const classification = classifyForgeNet({
    externalNodesVerified: verified && distinctOperators > 1 ? 1 : 0,
    distinctOperators,
    coordinators: 1,
    federatedCoordinators: false,
  });
  const record = {
    schema: 'forgenet-primeiro-no-externo-v1',
    measuredAt,
    commit,
    classification: classification.label,
    decentralized: classification.decentralized,
    attestation: {
      // Externalidade física é atestação humana registrada, não fato que o
      // script observe. Sem operadores distintos declarados, não há
      // "nó externo" — há só um job fechado.
      operatorCoordinator: operatorCoordinator ?? null,
      operatorWorker: operatorWorker ?? null,
      workerMachineDeclared: workerMachine ?? null,
      distinctOperatorsDeclared: distinctOperators > 1,
    },
    coordinator: { url: coordinatorUrl, coordinators: 1, central: true },
    asset: { file: assetFile, sha256: assetSha256, bytes: assetBytes },
    job: { type: jobType, id: jobId },
    node: node ? {
      nodeId: node.nodeId,
      publicKeyPem: node.publicKeyPem,
      capacityHashPerSec: node.capacity?.hashPerSec ?? null,
      jobsDone: node.jobsDone, jobsRejected: node.jobsRejected, jobsFailed: node.jobsFailed,
    } : null,
    receipt: receipt ? {
      jobId: receipt.jobId, nodeId: receipt.nodeId, resultHash: receipt.resultHash,
      execMs: receipt.execMs, timestamp: receipt.timestamp, nonce: receipt.nonce,
      signature: receipt.signature, verifiedBy: receipt.verifiedBy,
      completedAt: receipt.completedAt, result: receipt.result,
    } : null,
    checks: {
      signatureValid: Boolean(signatureValid),
      nodeIdMatchesPublicKey: Boolean(node && nodeIdFromPublicKeyPem(node.publicKeyPem) === node.nodeId),
      verifiedByReExecution: receipt?.verifiedBy === 're-execution',
    },
  };
  assertNoSecrets(record);
  return record;
}

function parseArgs(argv) {
  const args = { mode: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--check' || a === '--submit') args.mode = a.slice(2);
    else if (a.startsWith('--')) args[a.slice(2)] = argv[++i];
    else throw new Error(`argumento desconhecido: ${a}`);
  }
  return args;
}

async function api(base, token, path, options = {}) {
  const headers = { ...(options.headers ?? {}) };
  if (token) headers.authorization = `Bearer ${token}`;
  if (options.body) headers['content-type'] = 'application/json';
  const r = await fetch(base + path, { ...options, headers });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${path} -> HTTP ${r.status}${body.error ? ': ' + body.error : ''}`);
  return body;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.mode || !args.coordinator) {
    console.error('uso: forgenet-primeiro-no.mjs --check|--submit --coordinator <url> --asset <glb> [...]');
    process.exit(2);
  }
  const token = process.env.FORGENET_TOKEN || null;
  const base = args.coordinator.replace(/\/$/, '');
  const { problems, warnings } = readinessIssues({
    coordinatorUrl: base,
    tokenPresent: Boolean(token),
    nodeMajor: Number(process.versions.node.split('.')[0]),
  });

  let asset = null;
  if (args.asset) {
    const bytes = readFileSync(args.asset);
    if (bytes.length > MAX_PAYLOAD_BYTES) problems.push(`asset excede o teto de payload (${bytes.length} > ${MAX_PAYLOAD_BYTES})`);
    asset = {
      file: basename(args.asset), bytes,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    };
  } else if (args.mode === 'submit') {
    problems.push('--asset é obrigatório no --submit');
  }
  for (const w of warnings) console.error(`AVISO: ${w}`);
  if (problems.length) {
    for (const p of problems) console.error(`PROBLEMA: ${p}`);
    process.exit(2);
  }

  const health = await api(base, token, '/health');
  if (args.mode === 'check') {
    console.log(JSON.stringify({
      ready: true,
      coordinator: base,
      auth: health.auth ?? 'sem stats (token ausente ou inválido?)',
      nodesRegistered: Array.isArray(health.nodes) ? health.nodes.length : null,
      jobs: health.jobs ?? null,
      asset: asset ? { file: asset.file, bytes: asset.bytes.length, sha256: asset.sha256 } : null,
      warnings,
      classificationNow: classifyForgeNet({}).label,
    }, null, 2));
    return;
  }

  for (const required of ['commit', 'operator-coordinator', 'operator-worker', 'worker-machine', 'out']) {
    if (!args[required]) { console.error(`PROBLEMA: --${required} é obrigatório no --submit (medição sem atestação não publica)`); process.exit(2); }
  }
  const jobType = args.type ?? 'asset.measure';
  const submitted = await api(base, token, '/jobs', {
    method: 'POST',
    body: JSON.stringify({
      type: jobType,
      payload: { file: asset.file, dataB64: asset.bytes.toString('base64') },
      submitter: 'primeiro-no-externo',
    }),
  });
  console.error(`job ${submitted.id} submetido; aguardando worker externo fechar...`);
  const deadline = Date.now() + Number(args['timeout-ms'] ?? 300_000);
  let job = null;
  while (Date.now() < deadline) {
    job = await api(base, token, `/jobs/${submitted.id}`);
    if (job.status === 'done' || job.status === 'failed') break;
    await new Promise((r) => setTimeout(r, 2000));
  }
  if (!job || job.status !== 'done') {
    console.error(`job não fechou (status=${job?.status ?? 'timeout'}); nada publicado — medição só existe com recibo`);
    process.exit(1);
  }
  const after = await api(base, token, '/health');
  const node = (after.nodes ?? []).find((n) => n.nodeId === job.receipt.nodeId) ?? null;
  const signatureValid = Boolean(node && verifyReceipt(node.publicKeyPem, {
    jobId: job.receipt.jobId, nodeId: job.receipt.nodeId,
    resultHash: job.receipt.resultHash, execMs: job.receipt.execMs,
    timestamp: job.receipt.timestamp, nonce: job.receipt.nonce,
  }, job.receipt.signature));
  const record = buildMeasurementRecord({
    measuredAt: new Date().toISOString(),
    commit: args.commit,
    coordinatorUrl: base,
    assetFile: asset.file, assetSha256: asset.sha256, assetBytes: asset.bytes.length,
    jobType, jobId: submitted.id, receipt: job.receipt, node,
    operatorCoordinator: args['operator-coordinator'],
    operatorWorker: args['operator-worker'],
    workerMachine: args['worker-machine'],
    signatureValid,
  });
  mkdirSync(dirname(args.out), { recursive: true });
  writeFileSync(args.out, JSON.stringify(record, null, 2) + '\n');
  console.log(JSON.stringify({
    out: args.out, classification: record.classification,
    decentralized: record.decentralized, checks: record.checks,
    nodeId: record.node?.nodeId ?? null, resultHash: record.receipt?.resultHash ?? null,
  }, null, 2));
  if (!record.checks.signatureValid || !record.checks.verifiedByReExecution) process.exit(1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(String(e.message || e)); process.exit(1); });
}
