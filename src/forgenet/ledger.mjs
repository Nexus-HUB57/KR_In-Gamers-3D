// ForgeNet · ledger de força computacional (inspirado no Bitcoin)
// Bloco encadeado por SHA-256 com prova de trabalho (PoW) por prefixo hex.
// Recompensa em créditos FTOK por tarefa de GPU validada (proof-of-useful-work conceitual).
//
// Honesto (auditoria 2026-12-25): esta é a cadeia CLÁSSICA de simulação
// local — minerador é string sem assinatura, FTOK não é token de rede e
// nenhum nó externo a roda. A prova que ela tem é PoW + regras do bloco
// (validateChain); adoção de cadeia alheia (syncFrom) exige as duas, na
// dificuldade LOCAL. Não confundir com os jobs produtivos (jobs.mjs).
//
// Otimizações (ForgeOpt R8, semântica preservada byte a byte no formato
// canônico tasksRoot):
//   · O1 dedupe de replay no mempool — id determinístico (sha256 do payload):
//     reenvio idêntico não re-entra na mempool nem re-minera trabalho já feito.
//   · O2 caminho quente do PoW — o header JSON é montado UMA vez por bloco
//     (tasksRoot 1× por bloco + prefixo/sufixo estáticos); por tentativa só se
//     concatena o nonce e se computa o sha256. Hash resultante é IDÊNTICO ao
//     blockHash(header) — a mesma ordem de chaves (index, prevHash, timestamp,
//     tasksRoot, nonce, miner, reward) e a mesma serialização JSON.
//     O timestamp fica congelado durante a busca do nonce (header estável,
//     como no Bitcoin) e pode ser fixado para execuções determinísticas.
//   · O7 janela de replay GLOBAL entre nós (TICK 10) — parâmetros OPCIONAIS
//     (`window` em submitTask/mineBlock, método pruneMinedIds): id já
//     reservado ou minerado em QUALQUER nó da frota é replay aqui também —
//     trabalho pago em outro lugar não re-minera. Sem a janela (default null)
//     o comportamento é byte-idêntico ao estado pós-O1 (ver
//     src/forgenet/replay.mjs).
import { createHash } from 'node:crypto';

export const FTOK_PER_TASK = 1; // crédito de computação por tarefa incluída em bloco validado
export const DEFAULT_DIFFICULTY = 4; // PoW padrão: hash do bloco começa com '0000' (4 zeros hex)
export const BLOCK_MAX_TASKS = 16; // teto de tarefas por bloco (mempool → bloco)

export function sha256(data) {
  return createHash('sha256').update(data).digest('hex');
}

export function tasksRoot(tasks) {
  return sha256(JSON.stringify((tasks || []).map((t) => t.id + ':' + sha256(JSON.stringify(t.payload)))));
}
// PoW sobre header fixo + tasksRoot. O root é calculado UMA vez por bloco
// minerado e reusado em todas as tentativas de nonce (antes: tasksRoot —
// 1 sha256 por tarefa + serialização — era recalculado a cada nonce, ~98%
// do custo da suíte; auditoria 2026-12-25). Sem cache entre blocos nem
// WeakMap por array de tarefas: adulterar payload depois continua mudando
// o root e derrubando validate() (tamper check intacto).
// `root` opcional só para o loop de mineração; blockHash(block) sem root
// produz exatamente o mesmo hash de antes (compatível com cadeias salvas).
export function blockHash(block, root = tasksRoot(block.tasks)) {
  return sha256(JSON.stringify({
    index: block.index, prevHash: block.prevHash, timestamp: block.timestamp,
    tasksRoot: root, nonce: block.nonce, miner: block.miner, reward: block.reward,
  }));
}

export class ForgeLedger {
  constructor({ difficulty = DEFAULT_DIFFICULTY, genesisTimestamp = 0 } = {}) {
    this.difficulty = difficulty;
    this.mempool = [];
    // O1: índices anti-replay — ids na mempool e ids já minerados na cadeia
    this.mempoolIds = new Set();
    this.minedIds = new Set();
    // estatísticas nativas (determinísticas, sem relógio de parede)
    this.stats = { submitted: 0, accepted: 0, duplicates: 0, lastMined: null };
    const genesis = {
      index: 0,
      prevHash: '0'.repeat(64),
      timestamp: genesisTimestamp,
      tasks: [],
      nonce: 0,
      miner: 'genesis',
      reward: 0,
    };
    genesis.hash = blockHash(genesis);
    this.chain = [genesis];
  }

  // Enfileira uma tarefa de GPU (render, lora-finetune, asset-index, ...).
  // O1: idempotente por id determinístico do payload — reenvio idêntico
  // (replay) é contabilizado em stats.duplicates e NÃO re-entra na mempool;
  // reenvio após mineração também é rejeitado (trabalho já pago em FTOK).
  submitTask(task, { window = null } = {}) {
    if (!task || typeof task.type !== 'string' || task.type.trim() === '') {
      throw new TypeError('tarefa precisa de campo "type"');
    }
    if (task.payload === undefined || task.payload === null) {
      throw new TypeError('tarefa precisa de "payload"');
    }
    this.stats.submitted += 1;
    const id = sha256(JSON.stringify(task)).slice(0, 16);
    if (this.mempoolIds.has(id) || this.minedIds.has(id)) {
      this.stats.duplicates += 1;
      return null; // replay: nenhuma tarefa nova entra no mempool
    }
    // O7: janela global — id já reservado/minerado em OUTRO nó da frota é replay
    if (window && !window.claim(id)) {
      this.stats.duplicates += 1;
      return null;
    }
    const enriched = {
      id,
      type: task.type,
      payload: task.payload,
      submitter: task.submitter ?? 'anon',
      createdAt: task.createdAt ?? Date.now(),
    };
    this.mempool.push(enriched);
    this.mempoolIds.add(id);
    this.stats.accepted += 1;
    return enriched;
  }

  // Minera um bloco: encontra nonce cujo hash começa com '0'.repeat(difficulty).
  // O2 caminho quente: tasksRoot 1× por bloco + prefixo/sufixo do header
  // montados 1× por bloco; por tentativa apenas `prefixo + nonce + sufixo` →
  // sha256 (antes: objeto + JSON.stringify inteiros por tentativa). Byte a
  // byte idêntico a blockHash no formato canônico tasksRoot.
  // `timestamp` pode ser fixado para busca de nonce determinística (replay
  // de prova: mesmo conteúdo → mesma sequência de tentativas → mesmo bloco).
  mineBlock(miner, maxTasks = BLOCK_MAX_TASKS, { timestamp = Date.now(), window = null } = {}) {
    const tasks = this.mempool.splice(0, maxTasks);
    const prev = this.chain[this.chain.length - 1];
    const target = '0'.repeat(this.difficulty);
    const reward = tasks.length * FTOK_PER_TASK;
    const root = tasksRoot(tasks); // 1× por bloco, não 1× por nonce (auditoria 2026-12-25)
    // prefixo/sufixo do header canônico — ordem de chaves de blockHash:
    // index, prevHash, timestamp, tasksRoot, nonce, miner, reward
    const prefix =
      `{"index":${prev.index + 1}` +
      `,"prevHash":${JSON.stringify(prev.hash)}` +
      `,"timestamp":${timestamp}` +
      `,"tasksRoot":${JSON.stringify(root)}` +
      `,"nonce":`;
    const suffix = `,"miner":${JSON.stringify(miner)},"reward":${reward}}`;
    let nonce = 0;
    let tries = 0;
    let hash = '';
    for (;;) {
      tries += 1;
      hash = sha256(prefix + nonce + suffix);
      if (hash.startsWith(target)) break;
      nonce += 1;
    }
    const block = {
      index: prev.index + 1,
      prevHash: prev.hash,
      timestamp,
      tasks,
      nonce,
      miner,
      reward,
    };
    block.hash = hash;
    this.chain.push(block);
    // O1: ids que saíram da mempool viram histórico minerado (anti-replay vitalício)
    for (const t of tasks) {
      this.mempoolIds.delete(t.id);
      this.minedIds.add(t.id);
      if (window) window.recordMined(t.id); // O7: vitalício em toda a frota
    }
    this.stats.lastMined = {
      index: block.index,
      tries,
      stringifies: 1, // 1 JSON.stringify por bloco (antes: 1 por tentativa de nonce)
      hashCalls: tries,
    };
    return block;
  }

  // Valida a cadeia inteira nas regras locais (ver validateChain)
  validate() {
    return validateChain(this.chain, { difficulty: this.difficulty });
  }

  // O7: remove da mempool tarefas cujo id já foi minerado em OUTRO nó da
  // frota (Set 'mined' da janela global) — caso adversário de mempools
  // duplicadas pré-janela: após adotar a cadeia que pagou a tarefa, este nó
  // não pode re-minerá-la. Retorna quantas tarefas foram podadas.
  pruneMinedIds(knownMined) {
    if (!(knownMined instanceof Set)) throw new TypeError('knownMined deve ser Set');
    const kept = [];
    let pruned = 0;
    for (const t of this.mempool) {
      if (knownMined.has(t.id)) {
        this.mempoolIds.delete(t.id);
        pruned += 1;
      } else {
        kept.push(t);
      }
    }
    if (pruned > 0) this.mempool = kept;
    return pruned;
  }

  // Saldo de FTOK acumulado por minerador
  balance(miner) {
    return this.chain
      .filter((b) => b.miner === miner)
      .reduce((sum, b) => sum + b.reward, 0);
  }
}

// Validação completa de uma cadeia (própria ou recebida): gênese canônica,
// índice sequencial, encadeamento, hash recalculado, PoW na dificuldade
// exigida por QUEM VALIDA (não a declarada por quem envia — rebaixar a
// dificuldade não forja adoção), recompensa exatamente tarefas×FTOK,
// teto de tarefas por bloco e campos sãos. Qualquer desvio = false.
export function validateChain(chain, { difficulty = DEFAULT_DIFFICULTY } = {}) {
  if (!Array.isArray(chain) || chain.length === 0) return false;
  if (!Number.isInteger(difficulty) || difficulty < 0 || difficulty > 16) return false;
  const target = '0'.repeat(difficulty);
  for (let i = 0; i < chain.length; i++) {
    const b = chain[i];
    if (!b || typeof b !== 'object') return false;
    if (b.index !== i) return false;
    if (!Array.isArray(b.tasks) || b.tasks.length > BLOCK_MAX_TASKS) return false;
    if (!Number.isFinite(b.timestamp) || b.timestamp < 0) return false;
    if (i > 0 && b.timestamp < chain[i - 1].timestamp) return false;
    if (!Number.isSafeInteger(b.nonce) || b.nonce < 0) return false;
    if (typeof b.miner !== 'string' || b.miner.length === 0 || b.miner.length > 128) return false;
    if (b.reward !== b.tasks.length * FTOK_PER_TASK) return false;
    for (const t of b.tasks) {
      if (!t || typeof t.id !== 'string' || typeof t.type !== 'string' || t.payload === undefined) return false;
    }
    if (i === 0) {
      if (b.prevHash !== '0'.repeat(64) || b.reward !== 0 || b.tasks.length !== 0 || b.miner !== 'genesis') return false;
    } else {
      if (b.prevHash !== chain[i - 1].hash) return false;
      if (typeof b.hash !== 'string' || !b.hash.startsWith(target)) return false; // PoW local
    }
    if (b.hash !== blockHash(b)) return false;
  }
  return true;
}
