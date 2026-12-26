// ForgeNet · reputação anti-Sybil (ForgeOpt O4 — item R3 do roadmap entregue)
//
// Score determinístico por história VERIFICÁVEL — sem relógio de parede, sem
// auto-declaração, sem rede:
//   · entra como 'newcomer' com teto ANTI-SYBIL (score ≤ newcomerCap até provar
//     trabalho) — atacante Sybil com identidades novas não acumula influência;
//   · bloco válido aceito na cadeia: +2 e PROMOVE o newcomer a 'peer' (cap sai);
//   · tarefa servida (reward creditado em bloco validado): +0.25;
//   · ofensa verificável (cadeia inválida oferecida na sync): −15 (slash);
//   · piso 0, teto 100; ranking determinístico (score desc, empate por id).
//
// Integração: ForgeFullNode mantém um tracker por nó — mineBatch credita bloco
// próprio, syncFrom aplica slash quando um par oferece cadeia inválida e
// credita blocos do par quando adota a cadeia mais longa válida.

export const REP_CONFIG = Object.freeze({
  start: 25,        // score inicial de um nó conhecido
  newcomerStart: 5, // score de entrada (identidade nova, sem trabalho provado)
  newcomerCap: 10,  // teto anti-Sybil até o primeiro bloco válido
  blockBonus: 2,    // por bloco válido aceito
  taskBonus: 0.25,  // por tarefa servida (reward em bloco validado)
  slashPenalty: 15, // por ofensa verificável
  min: 0,
  max: 100,
});

export class ReputationTracker {
  constructor(config = {}) {
    this.config = { ...REP_CONFIG, ...config };
    this.entries = new Map(); // id → { id, score, role, blocks, tasks, slashes, reasons: [] }
    this.events = [];         // trilha auditável determinística
  }

  #entry(id) {
    let e = this.entries.get(id);
    if (!e) {
      e = {
        id,
        score: this.config.newcomerStart,
        role: 'newcomer',
        blocks: 0,
        tasks: 0,
        slashes: 0,
        reasons: [],
      };
      this.entries.set(id, e);
      this.events.push({ kind: 'introduce', id, score: e.score });
    }
    return e;
  }

  // Registra/renova um par conhecido. Nó NOVO entra como newcomer (teto anti-Sybil);
  // nó já presente mantém score/role — re-introdução não reseta história.
  introduce(id) {
    const e = this.#entry(id);
    return { ...e, capped: e.role === 'newcomer' };
  }

  // Bloco(s) válido(s) aceito(s) na cadeia: bônus + promoção do newcomer (cap sai).
  // `blocks` conta múltiplos blocos creditados de uma vez (ex.: adoção de cadeia).
  recordBlock(id, { tasks = 0, blocks = 1 } = {}) {
    const e = this.#entry(id);
    const promoted = e.role === 'newcomer';
    const b = Math.max(1, Number(blocks) || 1);
    const t = Math.max(0, Number(tasks) || 0);
    e.blocks += b;
    e.tasks += t;
    e.score = Math.min(this.config.max, e.score + this.config.blockBonus * b + this.config.taskBonus * t);
    if (promoted) e.role = 'peer';
    this.events.push({ kind: 'block', id, blocks: e.blocks, score: e.score });
    return { ...e, promoted };
  }

  // Tarefa servida sem bloco próprio (ex.: recompensa creditada por inclusão
  // em bloco de outro minerador): bônus pequeno, sem promoção.
  recordTask(id, n = 1) {
    const e = this.#entry(id);
    e.tasks += Math.max(0, Number(n) || 0);
    e.score = Math.min(this.config.max, e.score + this.config.taskBonus * Math.max(0, Number(n) || 0));
    this.events.push({ kind: 'task', id, tasks: e.tasks, score: e.score });
    return { ...e };
  }

  // Ofensa verificável: slash por cadeia inválida, double-vote etc.
  slash(id, reason = 'ofensa verificável') {
    const e = this.#entry(id);
    e.slashes += 1;
    e.score = Math.max(this.config.min, e.score - this.config.slashPenalty);
    e.reasons.push(String(reason));
    this.events.push({ kind: 'slash', id, reason: String(reason), slashes: e.slashes, score: e.score });
    return { ...e };
  }

  // Score efetivo — newcomer fica preso ao teto anti-Sybil até provar trabalho.
  score(id) {
    const e = this.#entry(id);
    const eff = e.role === 'newcomer' ? Math.min(e.score, this.config.newcomerCap) : e.score;
    return Math.min(this.config.max, Math.max(this.config.min, eff));
  }

  // Ranking determinístico: score efetivo desc, empate por id asc.
  ranking() {
    return [...this.entries.values()]
      .map((e) => ({ ...e, effective: this.score(e.id) }))
      .sort((a, b) => b.effective - a.effective || (a.id < b.id ? -1 : 1));
  }

  toJSON() {
    return {
      config: this.config,
      entries: this.ranking(),
      events: [...this.events],
    };
  }
}
