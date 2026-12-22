// BAIT Forge · Fase 0 — créditos internos experimentais, SEM valor monetário.
//
// Escopo autorizado por Lucas (2026-12-22): desenhar e prototipar, atrás de
// feature flag DESLIGADA, a camada BAIT da Forge apenas como unidade interna
// de medição de custo de forja (cotar → reservar → entregar → recibo).
//
// Fora de escopo por construção — não existe nesta API e não deve ser
// adicionado sem parecer jurídico e decisão nova de Lucas:
// custódia, compra, venda, troca, saque, depósito, staking, lending,
// mineração ou qualquer movimentação real de BAIT ou de outro ativo.
// Sem rede, sem endereço externo, sem chave: ledger local e determinístico.
// Spec e compliance em inteiro teor: docs/BAIT_FORGE_FASE0.md
import { createHash } from 'node:crypto';

export const BAIT_CREDITS_FLAG = 'FORGE_BAIT_CREDITS';
export const BAIT_CREDIT_UNIT = 'BAIT_CREDITO_INTERNO_SEM_VALOR';

/** A flag nasce desligada; só o valor exato '1' liga o protótipo. */
export function baitCreditsEnabled(env = {}) {
  return env[BAIT_CREDITS_FLAG] === '1';
}

function sha256(data) {
  return createHash('sha256').update(data).digest('hex');
}

function requireRecipe(recipe) {
  if (!recipe || typeof recipe.family !== 'string' || recipe.family.trim() === '') {
    throw new TypeError('receita precisa de "family"');
  }
  for (const field of ['triangles', 'texturePx', 'lodLevels']) {
    const v = recipe[field] ?? 0;
    if (!Number.isFinite(v) || v < 0) throw new TypeError(`receita: "${field}" inválido`);
  }
  return {
    family: recipe.family.trim(),
    triangles: Math.floor(recipe.triangles ?? 0),
    texturePx: Math.floor(recipe.texturePx ?? 0),
    lodLevels: Math.floor(recipe.lodLevels ?? 0),
  };
}

/**
 * Custo interno de forjar, em créditos inteiros sem valor.
 * Determinístico: mesma receita, mesmo custo — mede trabalho da Forge,
 * não preço de mercado. Base 10 + triângulos/100 + textura/128 + LODs×5.
 */
export function quoteForgeCost(recipe) {
  const r = requireRecipe(recipe);
  return 10 + Math.ceil(r.triangles / 100) + Math.ceil(r.texturePx / 128) + r.lodLevels * 5;
}

/**
 * Ledger interno da Fase 0. Contas são identificadores internos do Studio
 * (ex.: 'studio'), nunca pessoas, jogadores ou endereços externos.
 */
export class BaitForgeCredits {
  constructor({ enabled = false } = {}) {
    this.enabled = enabled === true;
    this.accounts = new Map(); // id -> { available, reserved }
    this.holds = new Map(); // holdId -> { account, recipe, cost, state }
    this.receipts = [];
    this.sequence = 0;
  }

  #assertEnabled() {
    if (!this.enabled) {
      throw new Error(`camada BAIT desligada (flag ${BAIT_CREDITS_FLAG} != 1)`);
    }
  }

  #account(id) {
    if (typeof id !== 'string' || id.trim() === '') throw new TypeError('conta interna inválida');
    if (!this.accounts.has(id)) this.accounts.set(id, { available: 0, reserved: 0 });
    return this.accounts.get(id);
  }

  /** Concede créditos internos de bancada (sem lastro, sem valor). */
  grantInternal(accountId, amount) {
    this.#assertEnabled();
    if (!Number.isInteger(amount) || amount <= 0) throw new TypeError('quantidade inválida');
    const account = this.#account(accountId);
    account.available += amount;
    return this.balance(accountId);
  }

  balance(accountId) {
    const account = this.#account(accountId);
    return { available: account.available, reserved: account.reserved, unit: BAIT_CREDIT_UNIT };
  }

  /** Reserva o custo cotado da receita antes de forjar. */
  reserve(accountId, recipe) {
    this.#assertEnabled();
    const normalized = requireRecipe(recipe);
    const cost = quoteForgeCost(normalized);
    const account = this.#account(accountId);
    if (account.available < cost) throw new Error('saldo interno insuficiente para reservar a forja');
    account.available -= cost;
    account.reserved += cost;
    this.sequence += 1;
    const hold = {
      id: `hold-${this.sequence}-${sha256(JSON.stringify(normalized)).slice(0, 12)}`,
      account: accountId,
      recipe: normalized,
      cost,
      state: 'reserved',
    };
    this.holds.set(hold.id, hold);
    return { ...hold };
  }

  #openHold(holdId) {
    const hold = this.holds.get(holdId);
    if (!hold) throw new Error('reserva não encontrada');
    if (hold.state !== 'reserved') throw new Error(`reserva já ${hold.state === 'delivered' ? 'entregue' : 'cancelada'}`);
    return hold;
  }

  /**
   * Entrega o asset forjado: consome a reserva e emite recibo cujo hash
   * amarra receita + custo + hash do asset. É prova de trabalho interno,
   * não título, não comprovante de pagamento, não ativo.
   */
  deliver(holdId, assetHash) {
    this.#assertEnabled();
    if (typeof assetHash !== 'string' || !/^[0-9a-f]{64}$/.test(assetHash)) {
      throw new TypeError('assetHash deve ser SHA-256 hex de 64 caracteres');
    }
    const hold = this.#openHold(holdId);
    const account = this.#account(hold.account);
    account.reserved -= hold.cost;
    hold.state = 'delivered';
    const receipt = {
      holdId: hold.id,
      account: hold.account,
      recipe: hold.recipe,
      cost: hold.cost,
      assetHash,
      unit: BAIT_CREDIT_UNIT,
    };
    receipt.receiptHash = sha256(JSON.stringify(receipt));
    this.receipts.push(receipt);
    return { ...receipt };
  }

  /** Cancela a reserva e devolve os créditos internos. */
  cancel(holdId) {
    this.#assertEnabled();
    const hold = this.#openHold(holdId);
    const account = this.#account(hold.account);
    account.reserved -= hold.cost;
    account.available += hold.cost;
    hold.state = 'cancelled';
    return { ...hold };
  }
}
