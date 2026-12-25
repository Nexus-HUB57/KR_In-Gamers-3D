// ForgeNet · fullnode
// Cada estação gamer roda um fullnode: mantém mempool + ledger, minera blocos de
// trabalho útil de GPU, escala tarefas com os pares e sincroniza a cadeia mais longa válida.
import { ForgeLedger, validateChain } from './ledger.mjs';
import { schedule } from './scheduler.mjs';
import { LoraRegistry, isValidOnion } from './lora-tor.mjs';

export class ForgeFullNode {
  constructor({ id, onion, flops, difficulty = 4 } = {}) {
    if (typeof id !== 'string' || id.trim() === '') throw new TypeError('id obrigatório');
    if (!isValidOnion(onion)) throw new TypeError('fullnode exige endereço onion v3 válido');
    this.id = id;
    this.onion = onion;
    this.flops = Math.max(1, Number(flops) || 1);
    this.ledger = new ForgeLedger({ difficulty });
    this.registry = new LoraRegistry();
    this.peers = new Set();
  }

  addPeer(peer) {
    if (!(peer instanceof ForgeFullNode)) throw new TypeError('peer deve ser um ForgeFullNode');
    if (peer === this) throw new TypeError('não é possível parear consigo mesmo');
    this.peers.add(peer);
    return this;
  }

  submitTask(task) {
    return this.ledger.submitTask(task);
  }

  mineBatch(maxTasks = 16) {
    return this.ledger.mineBlock(this.id, maxTasks);
  }

  // Escalonamento reativo entre este nó e os pares conhecidos
  planExecution(tasks) {
    const nodes = [this, ...this.peers].map((n) => ({ id: n.id, flops: n.flops }));
    return schedule(tasks, nodes);
  }

  // Sincronização estilo Bitcoin: adota a cadeia mais longa VÁLIDA.
  // Degrau 0 (auditoria 2026-12-25): antes bastava prevHash encadear no
  // sufixo — bloco forjado com reward 999999 era adotado. Agora a cadeia
  // recebida inteira passa por validateChain na dificuldade LOCAL (hash
  // recalculado, PoW, reward = tarefas×FTOK, teto de tarefas, gênese
  // idêntica à local); qualquer desvio e nada é adotado. A cadeia clássica
  // segue simulação local sem assinatura de minerador — ver ledger.mjs.
  syncFrom(remote) {
    if (!(remote instanceof ForgeFullNode)) throw new TypeError('remote deve ser um ForgeFullNode');
    const remoteChain = remote.ledger.chain;
    if (!Array.isArray(remoteChain) || remoteChain.length <= this.ledger.chain.length) return false;
    if (remoteChain[0]?.hash !== this.ledger.chain[0].hash) return false; // outra gênese = outra cadeia
    if (!validateChain(remoteChain, { difficulty: this.ledger.difficulty })) return false;
    this.ledger.chain = structuredClone(remoteChain);
    return true;
  }
}
