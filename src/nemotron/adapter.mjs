// Nemotron × Forge3D — Gate 1 (comunidade, experimental, honesto)
//
// Autorização: Lucas, 2026-12-30 15:10 BRT — "se você achar que tem a
// agregar ... tá autorizado", sobre a sincronia Nemotron × Forge3D.
// Lucas participa da COMUNIDADE Nemotron; isto NÃO é integração oficial
// NVIDIA, não há acordo, credencial ou endosso da NVIDIA aqui.
//
// O que este adaptador faz de verdade:
//   crítica de receita de asset (antes de forjar), via endpoint
//   OpenAI-compatível OPCIONAL configurado pelo operador (ex.: NIM/vLLM
//   auto-hospedado servindo um modelo Nemotron, ou API com chave própria
//   do operador). Sem endpoint configurado, sem rede, com erro ou com
//   resposta inválida, cai para um fallback DETERMINÍSTICO por regras de
//   orçamento — e o recibo diz, sem maquiagem, qual caminho rodou.
//
// O que ele NÃO faz: não inventa credencial, não afirma que um modelo
// rodou quando não rodou, não aloca nome oficial EVA (só sugestão
// determinística derivada do hash; alocação oficial é single-writer via
// registro EVA), não decide merge nem veredito — crítica é conselho
// medido, o auditor e o olho de Lucas no G100 continuam sendo a régua.
import { createHash } from 'node:crypto';
import { sugestaoParaHash } from '../eva/eva.mjs';

export const NEMOTRON_GATE1 = Object.freeze({
  status: 'community-experimental-gate1',
  officialNvidiaIntegration: false,
  operator: 'Lucas Thomaz (comunidade Nemotron)',
  env: Object.freeze({
    baseUrl: 'NEMOTRON_BASE_URL', // ex.: https://host/v1  (operador)
    model: 'NEMOTRON_MODEL', // ex.: nome do modelo servido no endpoint
    apiKey: 'NEMOTRON_API_KEY', // opcional; só do operador, nunca logada
  }),
});

const MAX_RESPONSE_BYTES = 64 * 1024;
const VERDICTS = new Set(['approve', 'revise', 'reject']);

export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
}

export function sha256Hex(data) {
  return createHash('sha256').update(typeof data === 'string' ? data : canonicalJson(data)).digest('hex');
}

// Fallback determinístico: regras de orçamento da Forge, sem modelo.
// Mesma entrada => mesma crítica, byte a byte. É o caminho do CI.
export function deterministicCritique(recipe = {}, budget = {}) {
  const risks = [];
  const suggestions = [];
  const tris = Number(recipe.tris ?? recipe.triangles);
  const maxTris = Number(budget.maxTris ?? 8000);
  if (!Number.isFinite(tris)) {
    risks.push('receita sem contagem de triângulos declarada');
    suggestions.push('declarar tris estimados antes de forjar');
  } else if (tris > maxTris) {
    risks.push(`tris ${tris} acima do orçamento ${maxTris}`);
    suggestions.push('reduzir LOD0 ou justificar orçamento maior com medição');
  }
  const materials = Number(recipe.materials ?? 1);
  if (materials > 1) {
    risks.push(`${materials} materiais quebram o padrão 1 material/1 imagem dos assets provados`);
    suggestions.push('fundir materiais ou provar custo de draw calls');
  }
  const tex = Number(recipe.textureSize ?? 512);
  if (tex > 1024) {
    risks.push(`textura ${tex}px acima de 1024 para prop mobile`);
    suggestions.push('reduzir textura ou provar orçamento de memória no G100');
  }
  if (recipe.pivotY !== undefined && Number(recipe.pivotY) !== 0) {
    risks.push(`pivô y=${recipe.pivotY} fora da base (padrão provado: y=0)`);
    suggestions.push('ancorar pivô na base para assentamento determinístico');
  }
  if (!recipe.family) {
    risks.push('família de asset não declarada');
    suggestions.push('declarar família; família nova exige receita própria provada');
  }
  const verdict = risks.length === 0 ? 'approve' : (tris > maxTris * 2 ? 'reject' : 'revise');
  return { verdict, risks, suggestions };
}

function validateCritique(c) {
  if (!c || typeof c !== 'object') return null;
  if (!VERDICTS.has(c.verdict)) return null;
  const strs = (a) => Array.isArray(a) && a.every((s) => typeof s === 'string' && s.length <= 500);
  if (!strs(c.risks) || !strs(c.suggestions)) return null;
  return { verdict: c.verdict, risks: [...c.risks], suggestions: [...c.suggestions] };
}

function endpointConfig(env) {
  const baseUrl = env?.NEMOTRON_BASE_URL?.trim();
  const model = env?.NEMOTRON_MODEL?.trim();
  if (!baseUrl || !model) return { ok: false, reason: 'endpoint não configurado (NEMOTRON_BASE_URL/NEMOTRON_MODEL ausentes)' };
  let url;
  try { url = new URL(baseUrl); } catch { return { ok: false, reason: 'NEMOTRON_BASE_URL inválida' }; }
  const local = ['localhost', '127.0.0.1', '::1'].includes(url.hostname);
  if (url.protocol !== 'https:' && !local) {
    return { ok: false, reason: 'endpoint remoto exige HTTPS' };
  }
  return { ok: true, url: `${baseUrl.replace(/\/$/, '')}/chat/completions`, model, apiKey: env.NEMOTRON_API_KEY?.trim() || null };
}

// Crítica de receita com recibo de proveniência.
// Nunca lança por indisponibilidade do modelo: fallback nomeado no recibo.
export async function critiqueRecipe(recipe, budget = {}, {
  env = process.env, fetchImpl = globalThis.fetch, timeoutMs = 15000,
} = {}) {
  const input = { recipe, budget };
  const inputHash = sha256Hex(input);
  const started = performance.now();
  const cfg = endpointConfig(env);
  let critique = null;
  let source = 'deterministic-fallback';
  let model = null;
  let fallbackReason = cfg.ok ? null : cfg.reason;

  if (cfg.ok && typeof fetchImpl === 'function') {
    try {
      const res = await fetchImpl(cfg.url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(cfg.apiKey ? { authorization: `Bearer ${cfg.apiKey}` } : {}),
        },
        body: JSON.stringify({
          model: cfg.model,
          temperature: 0,
          messages: [
            { role: 'system', content: 'Você critica receitas de asset 3D mobile. Responda SOMENTE JSON {"verdict":"approve|revise|reject","risks":[],"suggestions":[]}.' },
            { role: 'user', content: canonicalJson(input) },
          ],
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      if (text.length > MAX_RESPONSE_BYTES) throw new Error('resposta acima do teto de 64 KiB');
      const content = JSON.parse(text)?.choices?.[0]?.message?.content;
      critique = validateCritique(JSON.parse(content));
      if (!critique) throw new Error('resposta do modelo fora do schema de crítica');
      source = 'nemotron-endpoint';
      model = cfg.model;
    } catch (err) {
      // Mensagem sem credencial: só o tipo do erro, nunca headers/chave.
      fallbackReason = `endpoint indisponível ou inválido: ${err?.name === 'TimeoutError' ? 'timeout' : String(err?.message ?? err).slice(0, 120)}`;
      critique = null;
    }
  } else if (cfg.ok) {
    fallbackReason = 'fetch indisponível neste runtime';
  }

  if (!critique) critique = deterministicCritique(recipe, budget);
  const latencyMs = Math.round((performance.now() - started) * 100) / 100;
  const outputHash = sha256Hex(critique);
  return {
    critique,
    receipt: {
      gate: NEMOTRON_GATE1.status,
      officialNvidiaIntegration: false,
      source, // 'nemotron-endpoint' só quando o modelo respondeu e validou
      model, // null no fallback — nunca inventado
      fallbackReason,
      latencyMs, // medido nesta chamada, não estimado
      inputHash,
      outputHash,
      evaSuggestion: sugestaoParaHash(outputHash), // sugestão, NÃO alocação oficial
    },
  };
}

// Verificação de recibo: recomputa hashes; adulteração quebra.
export function verifyCritiqueReceipt(recipe, budget, result) {
  if (!result?.critique || !result?.receipt) return false;
  if (result.receipt.inputHash !== sha256Hex({ recipe, budget })) return false;
  if (result.receipt.outputHash !== sha256Hex(result.critique)) return false;
  if (result.receipt.source === 'deterministic-fallback' && result.receipt.model !== null) return false;
  return true;
}
