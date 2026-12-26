// ForgeNet · janela de replay GLOBAL entre nós (ForgeOpt R8 · TICK 10 · O7)
//
// Lacuna fechada: o dedupe O1 é POR-LEDGER — a mesma tarefa pode entrar na
// mempool de dois nós distintos e ser minerada duas vezes, pagando FTOK em
// dobro pelo mesmo trabalho (dupla remuneração de useful-work na frota).
//
// A janela global fecha isso SEM rede e SEM relógio de parede, por identidade
// determinística de id (sha256 do payload, mesma definição do O1):
//
//   · 'seen'  — Map id→seq com capacidade FINITA (janela FIFO): ids aceitos
//     na mempool de QUALQUER nó da frota. Map itera em ordem de inserção,
//     então o eviction é determinístico: o id mais antigo sai primeiro.
//     Janela finita = memória limitada; id evictado pode re-entrar se ainda
//     não tiver sido minerado (tradeoff honesto, documentado).
//   · 'mined' — Set VITALÍCIO: id minerado em qualquer nó nunca sai. Cresce
//     junto com o próprio histórico da cadeia — anti-replay tão vitalício
//     quanto o O1 (`minedIds` do ledger).
//   · claim(id)          — reserva de mempool: false se o id é conhecido em
//     qualquer nó (replay de frota); true e registra caso contrário.
//   · recordMined(id, {foreign}) — registro vitalício; `foreign` marca id
//     minerado em OUTRO nó e adotado via syncFrom (auditoria de adoção).
//
// Integração (todos os parâmetros opcionais — contrato intacto):
//   · ForgeLedger.submitTask(task, { window })       — consulta e reserva
//   · ForgeLedger.mineBlock(m, n, { timestamp, window }) — recordMined
//   · ForgeLedger.pruneMinedIds(minedSet)            — mempool perde o que a
//     frota já pagou (fecha o caso adversário de mempools duplicadas pré-janela)
//   · ForgeFullNode({ replayWindow })                — janela compartilhada
//     por referência entre os nós da frota (modelo de registro em gossip,
//     sem transporte de rede — doutrina zero-rede preservada)
//
// Sem a janela (default null) o comportamento do ledger e do fullnode é
// byte-idêntico ao estado pós-O1 — nenhum gate herdado muda de valor.

export const REPLAY_CONFIG = Object.freeze({
  windowCapacity: 4096, // janela FIFO de ids 'seen' (mempool); 'mined' é vitalício
});

export class ReplayWindow {
  constructor(config = {}) {
    this.config = { ...REPLAY_CONFIG, ...config };
    this.seen = new Map();  // id → seq de inserção (FIFO determinístico)
    this.mined = new Set(); // vitalício em toda a frota
    this.seq = 0;           // contador interno determinístico (sem relógio)
    this.stats = { claimed: 0, rejected: 0, evicted: 0, mined: 0, foreign: 0 };
  }

  // O id é conhecido pela frota? (reservado em alguma mempool OU minerado)
  known(id) {
    return this.mined.has(id) || this.seen.has(id);
  }

  // Reserva o id para a mempool de algum nó. false = replay de frota
  // (id já reservado em outro nó ou já minerado em qualquer nó).
  claim(id) {
    if (this.known(id)) {
      this.stats.rejected += 1;
      return false;
    }
    this.seq += 1;
    this.seen.set(id, this.seq);
    while (this.seen.size > this.config.windowCapacity) {
      const oldest = this.seen.keys().next().value; // mais antigo (ordem de inserção)
      this.seen.delete(oldest);
      this.stats.evicted += 1;
    }
    this.stats.claimed += 1;
    return true;
  }

  // Registra id minerado em algum nó da frota (vitalício, nunca evicta).
  // Idempotente: registrar id já minerado retorna false (não dupla-conta).
  recordMined(id, { foreign = false } = {}) {
    if (this.mined.has(id)) return false;
    this.seen.delete(id); // sai da janela FIFO, entra no vitalício
    this.mined.add(id);
    this.stats.mined += 1;
    if (foreign) this.stats.foreign += 1;
    return true;
  }
}
