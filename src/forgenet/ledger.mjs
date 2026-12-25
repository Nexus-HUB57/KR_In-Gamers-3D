// ForgeNet · ledger de força computacional (inspirado no Bitcoin)
// Bloco encadeado por SHA-256 com prova de trabalho (PoW) por prefixo hex.
// Recompensa em créditos FTOK por tarefa de GPU validada (proof-of-useful-work conceitual).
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

  // Enfileira uma tarefa de GPU (render, lora-finetune, asset-index, ...)
  submitTask(task) {
    if (!task || typeof task.type !== 'string' || task.type.trim() === '') {
      throw new TypeError('tarefa precisa de campo "type"');
    }
    if (task.payload === undefined || task.payload === null) {
      throw new TypeError('tarefa precisa de "payload"');
    }
    const enriched = {
      id: sha256(JSON.stringify(task)).slice(0, 16),
      type: task.type,
      payload: task.payload,
      submitter: task.submitter ?? 'anon',
      createdAt: task.createdAt ?? Date.now(),
    };
    this.mempool.push(enriched);
    return enriched;
  }

  // Minera um bloco: encontra nonce cujo hash começa com '0'.repeat(difficulty)
  mineBlock(miner, maxTasks = BLOCK_MAX_TASKS) {
    const tasks = this.mempool.splice(0, maxTasks);
    const prev = this.chain[this.chain.length - 1];
    const target = '0'.repeat(this.difficulty);
    const root = tasksRoot(tasks); // 1× por bloco, não 1× por nonce
    const timestamp = Date.now(); // fixo no bloco (não muda por tentativa)
    let nonce = 0;
    let block;
    for (;;) {
      block = {
        index: prev.index + 1,
        prevHash: prev.hash,
        timestamp,
        tasks,
        nonce,
        miner,
        reward: tasks.length * FTOK_PER_TASK,
      };
      const h = blockHash(block, root);
      if (h.startsWith(target)) {
        block.hash = h;
        break;
      }
      nonce += 1;
    }
    this.chain.push(block);
    return block;
  }

  // Valida encadeamento, PoW e recompensa de cada bloco
  validate() {
    const target = '0'.repeat(this.difficulty);
    for (let i = 0; i < this.chain.length; i++) {
      const block = this.chain[i];
      if (block.hash !== blockHash(block)) return false;
      if (i > 0 && !block.hash.startsWith(target)) return false; // gênese não exige PoW
      if (i > 0 && block.prevHash !== this.chain[i - 1].hash) return false;
      if (block.reward !== block.tasks.length * FTOK_PER_TASK) return false;
    }
    return true;
  }

  // Saldo de FTOK acumulado por minerador
  balance(miner) {
    return this.chain
      .filter((b) => b.miner === miner)
      .reduce((sum, b) => sum + b.reward, 0);
  }
}
