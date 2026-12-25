// ForgeNet bench: latência/throughput medidos, não declarados.
// Uso: node scripts/forgenet-bench.mjs [jobs] [workers]
// Mede: (1) fila local com W workers executando jobs reais sobre o Apache GLB
// (measure+budget+hash), latência por job p50/p95 e throughput jobs/s;
// (2) worker remoto via HTTP (coordenador em porta efêmera) — latência de
// ida-e-volta por job incluindo verificação por re-execução.
import { readFileSync } from 'node:fs';
import { JobCoordinator, JobWorker } from '../src/forgenet/jobs.mjs';
import { createCoordinatorServer, RemoteWorker } from '../src/forgenet/transport.mjs';

const N = Number(process.argv[2] ?? 90);
const W = Number(process.argv[3] ?? 3);
const glb = readFileSync(new URL('../assets/SM_Apache.glb', import.meta.url));
const payload = { file: 'SM_Apache.glb', dataB64: glb.toString('base64'), budgetTriangles: 3500 };
const types = ['asset.measure', 'asset.budget', 'asset.hash'];
const pct = (a, p) => a[Math.min(a.length - 1, Math.floor(p * a.length))];

// --- 1) local, W workers ---
const coord = new JobCoordinator();
const workers = Array.from({ length: W }, () => new JobWorker().register(coord));
const lat = [];
const t0 = performance.now();
for (let i = 0; i < N; i++) coord.submit({ type: types[i % 3], payload });
let done = 0, wi = 0;
while (done < N) {
  const s = performance.now();
  const r = workers[wi++ % W].workOnce(coord);
  if (r?.accepted) { lat.push(performance.now() - s); done++; }
  else if (!r) break;
}
const wallMs = performance.now() - t0;
lat.sort((a, b) => a - b);
const local = {
  jobs: done, workers: W, wallMs: Math.round(wallMs),
  throughputJobsPerSec: Math.round(done / (wallMs / 1000)),
  latencyMs: { p50: +pct(lat, 0.5).toFixed(2), p95: +pct(lat, 0.95).toFixed(2), max: +lat.at(-1).toFixed(2) },
  stats: coord.stats().jobs,
};

// --- 2) HTTP remoto ---
const { server } = createCoordinatorServer(new JobCoordinator());
await new Promise((res) => server.listen(0, '127.0.0.1', res));
const url = `http://127.0.0.1:${server.address().port}`;
const remote = new RemoteWorker({ coordinatorUrl: url });
await remote.register();
const M = 30, rlat = [];
const rt0 = performance.now();
for (let i = 0; i < M; i++) {
  await fetch(url + '/jobs', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type: types[i % 3], payload }) });
  const s = performance.now();
  const r = await remote.workOnce();
  if (r?.accepted) rlat.push(performance.now() - s);
}
const rWall = performance.now() - rt0;
rlat.sort((a, b) => a - b);
server.close();
const http = {
  jobs: rlat.length, wallMs: Math.round(rWall),
  throughputJobsPerSec: Math.round(rlat.length / (rWall / 1000)),
  latencyMs: { p50: +pct(rlat, 0.5).toFixed(2), p95: +pct(rlat, 0.95).toFixed(2), max: +rlat.at(-1).toFixed(2) },
};

console.log(JSON.stringify({ bench: 'forgenet', assetBytes: glb.length, local, http }, null, 2));
if (done !== N || rlat.length !== M) { console.error('BENCH INCOMPLETO'); process.exit(1); }
