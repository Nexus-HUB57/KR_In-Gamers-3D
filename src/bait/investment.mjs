// BAIT/Forge · plano de investimento estrutural — 1 BTC autorizado
//
// Autorização do dono do ecossistema (2026-12-23): aplicar 1 Bitcoin em
// estrutura e força para a expansão do núcleo de processamento da Forge.
//
// COMPLIANCE (alinha a docs/BAIT_FORGE_FASE0.md e src/bait/credits.mjs):
// este módulo é PLANO E MEDIÇÃO — nada de custódia, compra, venda, câmbio,
// endereço externo ou chave. A conversão fiat (preço do BTC) NÃO é inventada:
// a alocação é em frações de BTC; um preço pode ser injetado opcionalmente
// pelo operador para relatórios externos. A compra real de hardware é
// executada fora do repo (ordens de infraestrutura), aqui entra só o plano
// determinístico e o efeito medido na força computacional do tecido.

import { computeProfile, WORKFLOW_SCALE } from '../agentic/compute.mjs';

// Alocação estrutural do 1 BTC — frações somam exatamente 1.
// Cada linha tem entregável verificável e gate de aceite no harness.
export const ALLOCATION = [
  {
    area: 'gpu-forging',
    btc: 0.45,
    purpose: 'frota de GPUs para forja (modelagem + texturização + LoRA)',
    deliverables: ['4× GPU 24GB VRAM (nós de forja)', '1× nó de treino LoRA 2-GPU'],
    gate: 'forgenet: nós mineram FTOK e honram x122 shards',
  },
  {
    area: 'fullnodes',
    btc: 0.20,
    purpose: 'fullnodes ForgeNet dedicados (mempool + ledger + pareamento)',
    deliverables: ['3× fullnodes em hosts distintos', 'redundância de ledger via sincronização de cadeia mais longa'],
    gate: 'fullnode: escala entre si e pares sem self-peer',
  },
  {
    area: 'lora-tor',
    btc: 0.15,
    purpose: 'adapter LoRA + circuitos onion (Tor) para os nós',
    deliverables: ['treino de adapters por domínio de asset', 'relays onion v3 dos fullnodes'],
    gate: 'lora+tor: registro determinístico + circuito de 3 saltos',
  },
  {
    area: 'banda-relay',
    btc: 0.10,
    purpose: 'banda e relay do loop perpétuo (GitHub Actions + relays)',
    deliverables: ['relay dedicado para o channel-relay', 'armazenamento de artefatos do loop'],
    gate: 'relay: plano de reestabelecimento ativo',
  },
  {
    area: 'reserva-operacional',
    btc: 0.10,
    purpose: 'reserva operacional (falha de hardware, picos de forja)',
    deliverables: ['conta de infraestrutura do ecossistema'],
    gate: 'não entra no caminho crítico de código',
  },
];

/** Plano de alocação do investimento. Determinístico, sem preço fiat inventado. */
export function allocateInvestment({ btc = 1 } = {}) {
  if (!(btc > 0) || !Number.isFinite(btc)) throw new RangeError('btc precisa ser número positivo');
  const sum = ALLOCATION.reduce((a, l) => a + l.btc, 0);
  if (Math.abs(sum - 1) > 1e-9) throw new Error(`alocação inválida: soma ${sum} ≠ 1`);
  const lines = ALLOCATION.map((l) => ({ ...l, btc: Number((l.btc * btc).toFixed(8)) }));
  return {
    plan: 'forge-1btc-expansion',
    totalBtc: Number(btc.toFixed(8)),
    lines,
    compliance: {
      custody: false, exchange: false, fiat_price_invented: false,
      note: 'plano e medição apenas — compra real de hardware é ordem de infraestrutura fora do repo; conversão fiat opcional via parâmetro usdBtcRate',
    },
  };
}

/** Relatório externo opcional: injeta o câmbio real informado pelo operador. */
export function withFiatReport(plan, usdBtcRate) {
  if (usdBtcRate === undefined || usdBtcRate === null) return plan;
  if (!(usdBtcRate > 0) || !Number.isFinite(usdBtcRate)) throw new RangeError('usdBtcRate precisa ser número positivo');
  return {
    ...plan,
    fiat: { usdBtcRate, totalUsd: Number((plan.totalBtc * usdBtcRate).toFixed(2)), note: 'câmbio informado pelo operador no momento do relatório — não é dado do repo' },
  };
}

// ── Efeito na força computacional do núcleo ─────────────────────────────────

// Frota baseline (antes do investimento): os nós que hoje existem no tecido.
// Sintética e declarada — cada nó base é 1 slot de shard (cf. saturate()).
export const BASELINE_NODES = Array.from({ length: 8 }, (_, i) => ({ id: `baseline-${String(i + 1).padStart(2, '0')}`, flops: 1 }));

// Nós adicionados pelo plano (frações da alocação → nós concretos):
//   gpu-forging → 5 nós de GPU (4 forja + 1 treino) a 24 slots-flop cada
//   fullnodes   → 3 nós de ledger a 4 slots-flop
//   lora-tor    → 1 relay onion a 2 slots-flop
export function expansionNodes() {
  return [
    { id: 'gpu-forja-01', flops: 24, area: 'gpu-forging' },
    { id: 'gpu-forja-02', flops: 24, area: 'gpu-forging' },
    { id: 'gpu-forja-03', flops: 24, area: 'gpu-forging' },
    { id: 'gpu-forja-04', flops: 24, area: 'gpu-forging' },
    { id: 'gpu-lora-treino', flops: 24, area: 'gpu-forging' },
    { id: 'fullnode-01', flops: 4, area: 'fullnodes' },
    { id: 'fullnode-02', flops: 4, area: 'fullnodes' },
    { id: 'fullnode-03', flops: 4, area: 'fullnodes' },
    { id: 'relay-onion-01', flops: 2, area: 'lora-tor' },
  ];
}

/** Antes/depois do investimento: perfil computacional do tecido (compute.mjs). */
export function expansionProfile({ baseline = BASELINE_NODES } = {}) {
  const before = computeProfile(baseline);
  const after = computeProfile([...baseline, ...expansionNodes()]);
  const growth = after.capacityIndex / before.capacityIndex;
  return {
    before,
    after,
    addedNodes: expansionNodes().length,
    capacityIndexGain: Number((after.capacityIndex - before.capacityIndex).toFixed(3)),
    growthFactor: Number(growth.toFixed(3)),
    scaleCeiling: WORKFLOW_SCALE,
    saturated: after.nodes >= WORKFLOW_SCALE,
    note: after.nodes >= WORKFLOW_SCALE
      ? 'frota satura o paralelismo x122 — próximos investimentos crescem o flops por nó, não o número de lanes'
      : 'frota ainda abaixo do teto x122 — cada nó novo aumenta o paralelismo efetivo (expansão multiplicativa)',
  };
}
