#!/usr/bin/env node
// ForgeNet · nó real.
//   Coordenador:  node scripts/forgenet-node.mjs coordinator [--port 8787] [--host 127.0.0.1] [--state estado.json]
//   Worker (outra máquina): FORGENET_TOKEN=... node scripts/forgenet-node.mjs worker --coordinator http://HOST:8787 [--identity identidade.json] [--once]
// Segurança (Degrau 0): bind padrão 127.0.0.1; --host fora do loopback exige
// FORGENET_TOKEN no ambiente (token nunca vai em argv/log). HTTP puro: em
// rede aberta, TLS/reverse proxy na frente. --state persiste fila/recibos
// do coordenador; --identity persiste a chave do worker (arquivo 0600,
// contém chave privada — não versionar nem compartilhar).
// O worker mede a própria capacidade, registra identidade Ed25519 com prova
// de posse, executa jobs do Studio e entrega recibo assinado; o coordenador
// verifica por re-execução. Sem coordenador alcançável, não inventa trabalho.
import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { createCoordinatorServer, RemoteWorker } from '../src/forgenet/transport.mjs';
import { JobCoordinator, createNodeIdentity, nodeIdFromPublicKeyPem } from '../src/forgenet/jobs.mjs';

const [mode, ...rest] = process.argv.slice(2);
const opt = (name, dflt) => { const i = rest.indexOf(name); return i >= 0 ? rest[i + 1] : dflt; };
const token = process.env.FORGENET_TOKEN || null;

if (mode === 'coordinator') {
  const port = Number(opt('--port', 8787));
  const host = opt('--host', '127.0.0.1');
  const statePath = opt('--state');
  let coordinator = new JobCoordinator();
  if (statePath && existsSync(statePath)) {
    coordinator = JobCoordinator.deserialize(JSON.parse(readFileSync(statePath, 'utf8')));
    console.log(`estado restaurado de ${statePath}: ${coordinator.jobs.size} jobs, ${coordinator.nodes.size} nós`);
  }
  const persist = statePath ? () => {
    const tmp = statePath + '.tmp';
    writeFileSync(tmp, JSON.stringify(coordinator.serialize(), null, 2) + '\n');
    renameSync(tmp, statePath);
  } : null;
  const { server } = createCoordinatorServer(coordinator, { token, onMutate: persist });
  try {
    server.listen(port, host, () => console.log(
      `forgenet-coordinator em http://${host}:${port} · auth=${token ? 'token (FORGENET_TOKEN)' : 'sem token (só loopback)'} · GET /health`));
  } catch (e) { console.error(e.message); process.exit(2); }
} else if (mode === 'worker') {
  const url = opt('--coordinator');
  if (!url) { console.error('uso: worker --coordinator http://HOST:PORTA'); process.exit(2); }
  const identityPath = opt('--identity');
  let identity;
  if (identityPath && existsSync(identityPath)) {
    identity = JSON.parse(readFileSync(identityPath, 'utf8'));
    if (nodeIdFromPublicKeyPem(identity.publicKeyPem) !== identity.nodeId) {
      console.error(`identidade em ${identityPath} não bate com a chave — recusado`); process.exit(2);
    }
  } else {
    identity = createNodeIdentity();
    if (identityPath) writeFileSync(identityPath, JSON.stringify(identity, null, 2) + '\n', { mode: 0o600 });
  }
  const worker = new RemoteWorker({ coordinatorUrl: url, identity, token });
  await worker.register();
  console.log(`nó ${worker.identity.nodeId} registrado · capacidade medida ${worker.capacity.hashPerSec} hash/s`);
  if (rest.includes('--once')) { console.log('jobs feitos:', await worker.drain()); process.exit(0); }
  for (;;) { const done = await worker.drain(); if (done) console.log('jobs feitos:', done); await new Promise((r) => setTimeout(r, 2000)); }
} else {
  console.error('uso: forgenet-node.mjs coordinator|worker ...'); process.exit(2);
}
