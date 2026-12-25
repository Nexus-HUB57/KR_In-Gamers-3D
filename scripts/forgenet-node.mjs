#!/usr/bin/env node
// ForgeNet · nó real.
//   Coordenador:  node scripts/forgenet-node.mjs coordinator [--port 8787]
//   Worker (outra máquina): node scripts/forgenet-node.mjs worker --coordinator http://HOST:8787 [--once]
// O worker mede a própria capacidade, registra identidade Ed25519, executa
// jobs do Studio e entrega recibo assinado; o coordenador verifica por
// re-execução. Sem coordenador alcançável, o worker não inventa trabalho.
import { createCoordinatorServer, RemoteWorker } from '../src/forgenet/transport.mjs';

const [mode, ...rest] = process.argv.slice(2);
const opt = (name, dflt) => { const i = rest.indexOf(name); return i >= 0 ? rest[i + 1] : dflt; };

if (mode === 'coordinator') {
  const port = Number(opt('--port', 8787));
  const { server } = createCoordinatorServer();
  server.listen(port, () => console.log(`forgenet-coordinator ouvindo em :${port} (GET /health)`));
} else if (mode === 'worker') {
  const url = opt('--coordinator');
  if (!url) { console.error('uso: worker --coordinator http://HOST:PORTA'); process.exit(2); }
  const worker = new RemoteWorker({ coordinatorUrl: url });
  await worker.register();
  console.log(`nó ${worker.identity.nodeId} registrado · capacidade medida ${worker.capacity.hashPerSec} hash/s`);
  if (rest.includes('--once')) { console.log('jobs feitos:', await worker.drain()); process.exit(0); }
  for (;;) { const done = await worker.drain(); if (done) console.log('jobs feitos:', done); await new Promise((r) => setTimeout(r, 2000)); }
} else {
  console.error('uso: forgenet-node.mjs coordinator|worker ...'); process.exit(2);
}
