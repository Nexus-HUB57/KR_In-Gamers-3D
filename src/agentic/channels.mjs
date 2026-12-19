// Camada Agentic · canais aleatórios determinísticos + loop perpétuo
// PRNG mulberry32 com seed FNV-1a (mesma família de hash do dag_core Rust):
// mesma seed ⇒ mesma sequência de canais — aleatoriedade auditável e reproduzível.
// Dormência: canal sem atividade há mais de 3 anos entra em reativação com backoff
// exponencial. A perpetuidade em produção é o cron do GitHub Actions
// (.github/workflows/agentic-heartbeat.yml); loopPerpetuo() é a versão embutida.

export const DORMANT_YEARS = 3;
export const YEAR_MS = 365 * 24 * 60 * 60 * 1000;
export const DORMANT_THRESHOLD_MS = DORMANT_YEARS * YEAR_MS; // 94.608.000.000 ms

// FNV-1a 32 bits — mesmo algoritmo memoizado no kernel Rust (crates/dag_core).
export function hashSeed(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

// PRNG mulberry32: rápido, determinístico, sem dependências.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function defaultChannels() {
  const kinds = ['guard', 'memory', 'plan', 'build', 'review', 'gpu', 'relay', 'arbiter'];
  return kinds.map((k, i) => ({ id: `chan-${k}-${String.fromCharCode(97 + i)}`, kind: k }));
}

// Tecido de canais: registro local com estado (active/dormant/reconnecting/failed).
export function createFabric({ seed = 'forge', channels } = {}) {
  const list = channels ?? defaultChannels();
  return {
    seed,
    rng: mulberry32(hashSeed(seed)),
    channels: list.map((c) => ({
      id: c.id,
      kind: c.kind ?? 'agentic',
      status: c.status ?? 'active',
      lastSeenAt: c.lastSeenAt ?? 0,
      attempts: 0,
    })),
  };
}

// Sorteio aleatório determinístico de canal (o "canal randômico" do workflow).
export function pickChannel(fabric) {
  if (!fabric || fabric.channels.length === 0) throw new Error('tecido sem canais');
  const idx = Math.floor(fabric.rng() * fabric.channels.length);
  return fabric.channels[Math.min(idx, fabric.channels.length - 1)];
}

// Dormência: canal sem confirmação de atividade acima do limiar (3 anos).
export function isDormant(channel, now = Date.now(), threshold = DORMANT_THRESHOLD_MS) {
  return now - (Number(channel.lastSeenAt) || 0) > threshold;
}

// Reativação com backoff exponencial (baseMs * 2^i): dormant → reconnecting →
// active|failed. `probe` é o handshake — por padrão confirmação local de registro
// (sem rede); em produção pode envolver workflow_dispatch via API do GitHub.
export function reconnect(fabric, channelId, { attempts = 5, baseMs = 2, probe, now = Date.now() } = {}) {
  const ch = fabric.channels.find((c) => c.id === channelId);
  if (!ch) throw new Error(`canal desconhecido: ${channelId}`);
  if (!isDormant(ch, now)) return { status: ch.status, attempts: 0, backoffs: [] };
  const probeFn = probe ?? (() => true);
  ch.status = 'reconnecting';
  const backoffs = [];
  for (let i = 1; i <= attempts; i++) {
    backoffs.push(baseMs * 2 ** (i - 1));
    ch.attempts = i;
    if (probeFn(ch, i)) {
      ch.status = 'active';
      ch.lastSeenAt = now;
      return { status: 'active', attempts: i, backoffs };
    }
  }
  ch.status = 'failed';
  return { status: 'failed', attempts, backoffs };
}

// Loop perpétuo embutido (limitado para teste/demo): a cada tick sorteia um canal,
// renova atividade e reativa os adormecidos. O loop real nunca termina — quem o
// mantém vivo é o agendador do GitHub Actions rodando os CLIs de heartbeat/relay.
export function loopPerpetuo(fabric, { ticks = 8, now = Date.now(), stepMs = 60_000, onTick } = {}) {
  const history = [];
  for (let t = 1; t <= ticks; t++) {
    const at = now + t * stepMs;
    const ch = pickChannel(fabric);
    ch.lastSeenAt = at;
    const dormant = fabric.channels.filter((c) => isDormant(c, at));
    for (const d of dormant) reconnect(fabric, d.id, { now: at });
    const tick = { tick: t, at: new Date(at).toISOString(), picked: ch.id, revived: dormant.map((d) => d.id) };
    history.push(tick);
    if (typeof onTick === 'function') onTick(tick);
  }
  return history;
}
