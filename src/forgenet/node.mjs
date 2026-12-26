// ForgeNet · fullnode
// Cada estação gamer roda um fullnode: mantém mempool + ledger, minera blocos de
// trabalho útil de GPU, escala tarefas com os pares e sincroniza a cadeia mais longa válida.
// ForgeOpt O4: reputação anti-Sybil nativa — blocos válidos creditam, cadeia
// inválida oferecida por par aplica slash (ver src/forgenet/reputation.mjs).
import { ForgeLedger, validateChain } from './ledger.mjs';
import { schedule } from './scheduler.mjs';
import { LoraRegistry, isValidOnion } from './lora-tor.mjs';
import { ReputationTracker } from './reputation.mjs';

export class ForgeFullNode {
  constructor({ id, onion, flops, difficulty = 4 } = {}) {
    if (typeof id !== 'string' || id.trim() === '') throw new TypeError('id obrigatório');
    if (!isValidOnion(onion)) throw new TypeError('fullnode exige endereço onion v3 válido');
    this.id = id;
    this.onion = onion;
    this.flops = Math.max(1, Number(flops) || 1);
    this.ledger = new ForgeLedger({ difficulty });
    this.registry = new LoraRegistry();
    this.rep = new ReputationTracker();
    this.peers = new Set();
  }

  addPeer(peer) {
    if (!(peer instanceof ForgeFullNode)) throw new TypeError('peer deve ser um ForgeFullNode');
    if (peer === this) throw new TypeError('não é possível parear consigo mesmo');
    this.peers.add(peer);
    this.rep.introduce(peer.id); // par novo entra com teto anti-Sybil até provar bloco
    return this;
  }

  submitTask(task) {
    return this.ledger.submitTask(task);
  }

  mineBatch(maxTasks = 16) {
    const block = this.ledger.mineBlock(this.id, maxTasks);
    if (block.tasks.length > 0) this.rep.recordBlock(this.id, { tasks: block.tasks.length }); // proof-of-useful-work credita
    return block;
  }

  // Escalonamento reativo entre este nó e os pares conhecidos
  planExecution(tasks) {
    const nodes = [this, ...this.peers].map((n) => ({ id: n.id, flops: n.flops }));
    return schedule(tasks, nodes);
  }

  // Escalonamento com estratégia do ForgeOpt (O3): 'weighted' | 'weighted-lpt'
  planExecutionWith(tasks, strategy) {
    const nodes = [this, ...this.peers].map((n) => ({ id: n.id, flops: n.flops }));
    return schedule(tasks, nodes, { strategy });
  }

  // Reputação efetiva de um par (com teto anti-Sybil para newcomers)
  repScore(peerId) {
    return this.rep.score(peerId);
  }

  // Sincronização estilo Bitcoin: adota a cadeia mais longa VÁLIDA.
  // Degrau 0 (auditoria 2026-12-25): a cadeia recebida inteira passa por
  // validateChain na dificuldade LOCAL (hash recalculado, PoW, reward =
  // tarefas×FTOK, teto de tarefas, gênese idêntica à local); qualquer desvio
  // e nada é adotado. A cadeia clássica segue simulação local sem assinatura
  // de minerador — ver ledger.mjs.
  // O4: par com cadeia INVÁLIDA leva slash registrado; par adotado é creditado
  // pelos blocos válidos seus incluídos na cadeia adotada (história verificável).
  syncFrom(remote) {
    if (!(remote instanceof ForgeFullNode)) throw new TypeError('remote deve ser um ForgeFullNode');
    const remoteChain = remote.ledger.chain;
    if (!Array.isArray(remoteChain) || remoteChain.length <= this.ledger.chain.length) return false;
    if (remoteChain[0]?.hash !== this.ledger.chain[0].hash) return false; // outra gênese = outra cadeia
    if (!validateChain(remoteChain, { difficulty: this.ledger.difficulty })) {
      this.rep.slash(remote.id, 'cadeia inválida oferecida na sync'); // O4
      return false;
    }
    this.ledger.chain = structuredClone(remoteChain);
    const remoteBlocks = this.ledger.chain.filter((b) => b.miner === remote.id).length;
    if (remoteBlocks > 0) this.rep.recordBlock(remote.id, { tasks: 0, blocks: remoteBlocks }); // O4
    return true;
  }
}
