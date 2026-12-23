// ForgeNet · fusão LoRA + Tor
// 1) LoraRegistry: registro de adapters LoRA (rank/alpha/hash de pesos) para domínio 3D.
// 2) buildCircuit: circuito onion v3 de 3 saltos (camada nativa in-process) para trocar deltas LoRA
//    entre fullnodes sem expor endereços IP — anonimato de rede na camada P2P.
import { createHash } from 'node:crypto';

// Endereço onion v3: 56 caracteres base32 + ".onion"
export const ONION_V3_RE = /^[a-z2-7]{56}\.onion$/;

export function isValidOnion(addr) {
  return typeof addr === 'string' && ONION_V3_RE.test(addr);
}

export class LoraRegistry {
  constructor() {
    this.adapters = new Map();
  }

  register({ baseModel, rank, alpha, weightsHash, owner } = {}) {
    if (typeof baseModel !== 'string' || baseModel.trim() === '') throw new TypeError('baseModel obrigatório');
    if (!Number.isInteger(rank) || rank <= 0) throw new TypeError('rank deve ser inteiro > 0');
    if (!Number.isInteger(alpha) || alpha <= 0) throw new TypeError('alpha deve ser inteiro > 0');
    if (typeof weightsHash !== 'string' || weightsHash.length !== 64) {
      throw new TypeError('weightsHash deve ser sha256 hex de 64 caracteres');
    }
    const id = createHash('sha256')
      .update(`${baseModel}|${rank}|${alpha}|${weightsHash}`)
      .digest('hex')
      .slice(0, 24);
    const adapter = {
      id,
      baseModel,
      rank,
      alpha,
      weightsHash,
      owner: owner ?? 'anon',
      registeredAt: Date.now(),
    };
    this.adapters.set(id, adapter);
    return adapter;
  }

  get(id) {
    return this.adapters.get(id) ?? null;
  }

  list() {
    return [...this.adapters.values()];
  }
}

// Saltos fixos do circuito onion (3 hops) e tamanho do sessionId em hex
export const CIRCUIT_HOPS = 3;
export const SESSION_ID_HEX = 32;

function hashOf(text) {
  return createHash('sha256').update(text).digest('hex');
}

// Circuito onion v3 nativo de 3 saltos, determinístico por seed de sessão
export function buildCircuit(nodes, sessionIdSeed) {
  const valid = nodes.filter((n) => isValidOnion(n.onion));
  if (valid.length < CIRCUIT_HOPS) {
    throw new Error(`circuito exige >= ${CIRCUIT_HOPS} nós com endereço onion v3 válido`);
  }
  const ordered = [...valid].sort((a, b) =>
    hashOf(a.onion + sessionIdSeed) < hashOf(b.onion + sessionIdSeed) ? -1 : 1
  );
  return {
    hops: ordered.slice(0, CIRCUIT_HOPS).map((n) => n.onion),
    sessionId: hashOf(sessionIdSeed).slice(0, SESSION_ID_HEX),
  };
}
