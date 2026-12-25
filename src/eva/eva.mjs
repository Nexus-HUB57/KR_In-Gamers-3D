// EVA · espelho JS da maternidade de nomes (cunhagem pura).
//
// Mesma matemática de agents/Agente_Eva/agente_eva.py, byte a byte:
// bancos gerados combinatorialmente (enumeração explícita, filtro
// anti-blocklist por fragmentos, stride coprimo), Feistel 20+20 de
// 8 rodadas em 2^40 (BigInt por dentro), genes de comprimento fixo
// (4/4/2/5/3 = 18 chars), 8 formas mutuamente distinguíveis, certidão
// com genoma/famílias/híbrido/7 selos/fingerprint SHA-256.
// A paridade com o Python é provada por vetores dourados em
// test/eva.test.mjs. "Token" = nome/identificador — não é criptoativo
// nem token de LLM. Sem rede, sem aleatoriedade, sem estado.
import { createHash } from 'node:crypto';

export const ALCANCE_DIARIO = 1_005_000_000;
export const QUOTA_ALVO = 1_000_000_000;
export const ESPACO_ERA = 2 ** 40;
export const ERAS = 256; // marcador _eXX (2 dígitos hex)
export const INDICE_MAXIMO = ESPACO_ERA * ERAS; // 2^48, inteiro exato
const MASCARA20 = (1n << 20n) - 1n;
const VERSAO_GENOMA = 'eva1';

export const CONSOANTES = 'bcdfgjklmnp' + 'rstvz'; // 16
export const VOGAIS = 'aeiou';

export const BLOCKLIST = [
  'puta', 'puto', 'nazi', 'rape', 'buceta', 'boceta', 'piroca', 'foder',
  'fode', 'penis', 'vagina', 'safada', 'cagar', 'mijar', 'satanas',
  'lucifer', 'ejacula', 'caralho', 'porra', 'merda', 'sexo', 'porno',
  'viado', 'bicha', 'fuck', 'shit', 'bitch', 'cunt', 'dick', 'pussy',
  'whore', 'slut', 'nigger', 'nigga', 'faggot', 'hitler', 'estupro',
];
const RESERVADAS = new Set([
  'class', 'function', 'return', 'select', 'table', 'where', 'group',
  'order', 'insert', 'update', 'delete', 'create', 'drop', 'index',
  'public', 'private', 'static', 'void', 'int', 'new', 'this', 'self',
  'None', 'True', 'False', 'lambda', 'async', 'await', 'yield', 'global',
]);

export const PADROES = {
  prefixo: 'CVCV', tema: 'CVCV', ligacao: 'CV', radical: 'CVCVC', sufixo: 'VCV',
};
export const RADICES = {
  prefixo: 256, tema: 64, ligacao: 32, radical: 1024, sufixo: 256, forma: 8,
};
export const ORDEM_PARTES = ['prefixo', 'tema', 'ligacao', 'radical', 'sufixo'];
export const FORMAS = ['id_canon', 'snake_case', 'kebab-case', 'UPPER_SNAKE',
  'camelCase', 'PascalCase', 'UPPER', 'dot.case'];

function familiasBanco(tamanho) {
  // ~30% dev, ~30% cri, ~40% uni por maior déficit (como o Python)
  const pesos = [['dev', 3], ['cri', 3], ['uni', 4]];
  const contagem = { dev: 0, cri: 0, uni: 0 };
  const resultado = [];
  for (let i = 0; i < tamanho; i++) {
    let melhor = null;
    for (const [nome, peso] of pesos) {
      const deficit = (i + 1) * peso - 10 * contagem[nome];
      if (melhor === null || deficit > melhor.deficit) melhor = { nome, deficit };
    }
    contagem[melhor.nome] += 1;
    resultado.push(melhor.nome);
  }
  return resultado;
}

function possivel(w) {
  for (const c of w) if (!CONSOANTES.includes(c) && !VOGAIS.includes(c)) return false;
  for (let i = 0; i + 1 < w.length; i++) {
    if (CONSOANTES.includes(w[i]) === CONSOANTES.includes(w[i + 1])) return false;
  }
  return true;
}
const POSSIVEIS = BLOCKLIST.filter(possivel);
const FRAGMENTOS = new Set();
for (const w of POSSIVEIS) for (let i = 0; i + 1 < w.length; i++) FRAGMENTOS.add(w.slice(i, i + 2));
const SUFIXOS_VETADOS = new Set(POSSIVEIS.filter((w) => w.length === 4).map((w) => w.slice(1)));

function mdc(a, b) { while (b) { [a, b] = [b, a % b]; } return a; }

function gerarBanco(nome) {
  const padrao = PADROES[nome];
  const tamanho = RADICES[nome];
  const alfabetos = [...padrao].map((ch) => (ch === 'C' ? CONSOANTES : VOGAIS));
  const total = alfabetos.reduce((acc, a) => acc * a.length, 1);
  const candidatos = [];
  // Enumeração explícita, último gene variando mais rápido (como o
  // itertools.product do Python) — ordem idêntica nos dois lados.
  for (let idx = 0; idx < total; idx++) {
    let resto = idx;
    const chars = new Array(padrao.length);
    for (let pos = padrao.length - 1; pos >= 0; pos--) {
      chars[pos] = alfabetos[pos][resto % alfabetos[pos].length];
      resto = Math.floor(resto / alfabetos[pos].length);
    }
    const gene = chars.join('');
    if (nome === 'sufixo') {
      if (!SUFIXOS_VETADOS.has(gene)) candidatos.push(gene);
    } else if (![...FRAGMENTOS].some((f) => gene.includes(f))) {
      candidatos.push(gene);
    }
  }
  const n = candidatos.length;
  if (n < tamanho) throw new Error(`banco ${nome}: só ${n} candidatos p/ ${tamanho}`);
  let passo = Math.max(1, Math.floor((n * 618) / 1000));
  while (mdc(passo, n) !== 1) { passo += 1; if (passo >= n) passo = 1; }
  const inicio = (Math.floor(n / 7) + tamanho) % n;
  return Array.from({ length: tamanho }, (_, k) => candidatos[(inicio + k * passo) % n]);
}

export const BANCOS = Object.fromEntries(ORDEM_PARTES.map((nome) => [nome, gerarBanco(nome)]));
export const FAMILIAS = Object.fromEntries(ORDEM_PARTES.map((nome) => [
  nome,
  nome === 'ligacao' ? Array(RADICES[nome]).fill('uni') : familiasBanco(RADICES[nome]),
]));
const REVERSO = Object.fromEntries(ORDEM_PARTES.map((nome) => [
  nome, new Map(BANCOS[nome].map((gene, i) => [gene, i])),
]));

// --- Feistel balanceada 20+20, 8 rodadas (bijeção em 2^40) ---
function f(r, rodada) {
  let x = (r + BigInt(rodada + 1) * 0x9E377n) & MASCARA20;
  x ^= x >> 10n;
  x = (x * 0x85EBn) & MASCARA20;
  x ^= x >> 7n;
  x = (x * 0x27D4n) & MASCARA20;
  x ^= x >> 9n;
  return x;
}

export function feistel(s) {
  let l = (BigInt(s) >> 20n) & MASCARA20;
  let r = BigInt(s) & MASCARA20;
  for (let rodada = 0; rodada < 8; rodada++) [l, r] = [r, l ^ f(r, rodada)];
  return Number((l << 20n) | r);
}

export function feistelInversa(p) {
  let l = (BigInt(p) >> 20n) & MASCARA20;
  let r = BigInt(p) & MASCARA20;
  for (let rodada = 7; rodada >= 0; rodada--) [l, r] = [r ^ f(l, rodada), l];
  return Number((l << 20n) | r);
}

function digitosDe(p) {
  const b = BigInt(p);
  return {
    prefixo: Number((b >> 32n) & 0xFFn),
    tema: Number((b >> 26n) & 0x3Fn),
    radical: Number((b >> 16n) & 0x3FFn),
    sufixo: Number((b >> 8n) & 0xFFn),
    ligacao: Number((b >> 3n) & 0x1Fn),
    forma: Number(b & 0x7n),
  };
}

function blocoDe(d) {
  return Number((BigInt(d.prefixo) << 32n) | (BigInt(d.tema) << 26n) |
    (BigInt(d.radical) << 16n) | (BigInt(d.sufixo) << 8n) |
    (BigInt(d.ligacao) << 3n) | BigInt(d.forma));
}

function formatar(partes, forma, era) {
  const cap = (s) => s[0].toUpperCase() + s.slice(1);
  let token;
  if (forma === 0) token = partes.join('');
  else if (forma === 1) token = partes.join('_');
  else if (forma === 2) token = partes.join('-');
  else if (forma === 3) token = partes.map((p) => p.toUpperCase()).join('_');
  else if (forma === 4) token = partes[0] + partes.slice(1).map(cap).join('');
  else if (forma === 5) token = partes.map(cap).join('');
  else if (forma === 6) token = partes.join('').toUpperCase();
  else token = partes.join('.');
  if (era) token += `_e${era.toString(16).padStart(2, '0')}`;
  return token;
}

function classificarEra0(t) {
  if (t.length === 18 && /^[A-Za-z]+$/.test(t)) {
    if (t === t.toLowerCase()) return 0;
    if (t === t.toUpperCase()) return 6;
    const maiusculas = new Set([...t].flatMap((c, i) => (c >= 'A' && c <= 'Z' ? [i] : [])));
    const igual = (s) => maiusculas.size === s.size && [...s].every((i) => maiusculas.has(i));
    if (igual(new Set([4, 8, 10, 15]))) return 4;
    if (igual(new Set([0, 4, 8, 10, 15]))) return 5;
    return null;
  }
  if (t.length === 22 && t[4] === t[9] && t[9] === t[12] && t[12] === t[18] && '_-.'.includes(t[4])) {
    const corpo = t.slice(0, 4) + t.slice(5, 9) + t.slice(10, 12) + t.slice(13, 18) + t.slice(19);
    if (!/^[A-Za-z]+$/.test(corpo)) return null;
    if (t[4] === '-') return corpo === corpo.toLowerCase() ? 2 : null;
    if (t[4] === '.') return corpo === corpo.toLowerCase() ? 7 : null;
    if (corpo === corpo.toLowerCase()) return 1;
    if (corpo === corpo.toUpperCase()) return 3;
  }
  return null;
}

export function classificarForma(token) {
  const forma = classificarEra0(token);
  if (forma !== null) return [forma, 0];
  if (token.length >= 5 && token.slice(-4, -2) === '_e' && /^[0-9a-f]{2}$/.test(token.slice(-2))) {
    const f0 = classificarEra0(token.slice(0, -4));
    if (f0 !== null) return [f0, parseInt(token.slice(-2), 16)];
  }
  return [null, null];
}

function selos(token, partes, forma, era, indice, bloco) {
  const idCanon = partes.join('');
  const [formaDet, eraDet] = classificarForma(token);
  const volta = {};
  let completo = true;
  ORDEM_PARTES.forEach((nome, i) => {
    volta[nome] = REVERSO[nome].get(partes[i]);
    if (volta[nome] === undefined) completo = false;
  });
  const reproduzivel = formaDet === forma && eraDet === era && completo &&
    blocoDe({ ...volta, forma }) === bloco &&
    feistelInversa(bloco) === indice % ESPACO_ERA;
  return {
    ascii: /^[\x00-\x7F]*$/.test(token),
    comprimento: token.length <= (era === 0 ? 24 : 28),
    fonotatica: [...idCanon].every((c, i) =>
      i % 2 === 0 ? CONSOANTES.includes(c) : VOGAIS.includes(c)),
    identificador: /^[A-Za-z_][A-Za-z0-9_]*$/.test(idCanon) && !RESERVADAS.has(idCanon),
    inofensivo: !BLOCKLIST.some((w) => idCanon.includes(w)),
    inedito: true, // estrutural (bijeção + domínios diários disjuntos)
    reproduzivel,
  };
}

function validarInt(nome, valor) {
  if (!Number.isSafeInteger(valor) || valor < 0) {
    throw new TypeError(`${nome} deve ser inteiro >= 0: ${valor}`);
  }
  return valor;
}

export function nascimentoPorIndice(indice) {
  validarInt('indice', indice);
  if (indice >= INDICE_MAXIMO) {
    throw new RangeError(`índice ${indice} fora do espaço definido (256 eras x 2^40 = ${INDICE_MAXIMO})`);
  }
  const era = Math.floor(indice / ESPACO_ERA);
  const sub = indice % ESPACO_ERA;
  const bloco = feistel(sub);
  const digitos = digitosDe(bloco);
  const partes = ORDEM_PARTES.map((nome) => BANCOS[nome][digitos[nome]]);
  const forma = digitos.forma;
  const token = formatar(partes, forma, era);
  const familias = Object.fromEntries(
    ORDEM_PARTES.map((nome) => [nome, FAMILIAS[nome][digitos[nome]]]));
  const hibrido = new Set(['prefixo', 'tema', 'radical', 'sufixo']
    .map((n) => familias[n])).size >= 2;
  const s = selos(token, partes, forma, era, indice, bloco);
  const canonico = [VERSAO_GENOMA, String(indice), token, ...partes, String(forma)].join('|');
  return {
    token,
    dia: Math.floor(indice / ALCANCE_DIARIO),
    slot: indice % ALCANCE_DIARIO,
    indice,
    era,
    forma,
    forma_nome: FORMAS[forma],
    genoma: { ...Object.fromEntries(ORDEM_PARTES.map((n, i) => [n, partes[i]])), forma },
    digitos,
    familias,
    hibrido,
    universal: Object.values(s).every(Boolean),
    selos: s,
    fingerprint: createHash('sha256').update(canonico).digest('hex'),
  };
}

export function nascimento(dia, slot) {
  validarInt('dia', dia);
  validarInt('slot', slot);
  if (slot >= ALCANCE_DIARIO) {
    throw new RangeError(`slot ${slot} fora do alcance diário ${ALCANCE_DIARIO}`);
  }
  return nascimentoPorIndice(dia * ALCANCE_DIARIO + slot);
}

export function nascimentoAdmissivel(dia, slot) {
  validarInt('dia', dia);
  validarInt('slot', slot);
  let correcoes = 0;
  for (let s = slot; s < ALCANCE_DIARIO; s++) {
    const cert = nascimento(dia, s);
    if (cert.universal) return { ...cert, slot_solicitado: slot, correcoes };
    correcoes += 1;
  }
  throw new RangeError(`domínio do dia ${dia} esgotado a partir do slot ${slot}`);
}

export function sugestaoParaHash(hashHex) {
  const h = String(hashHex).toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(h)) {
    throw new TypeError('hash deve ser SHA-256 hex de 64 caracteres');
  }
  const dia = parseInt(h.slice(0, 8), 16) % 1094; // sugestão na era 0
  const slot = parseInt(h.slice(8, 16), 16) % ALCANCE_DIARIO;
  const cert = nascimentoAdmissivel(dia, slot);
  return {
    nome: cert.token, dia: cert.dia, slot: cert.slot,
    fingerprint: cert.fingerprint,
    nota: 'sugestão determinística derivada do SHA-256 do asset; ' +
      'alocação oficial é só via registro EVA (nomear)',
  };
}

export function capacidade() {
  return {
    bits_genoma: 40,
    radices: RADICES,
    nascimentos_por_era: ESPACO_ERA,
    alcance_diario: ALCANCE_DIARIO,
    quota_alvo_diaria: QUOTA_ALVO,
    margem_correcoes_dia: ALCANCE_DIARIO - QUOTA_ALVO,
    dias_por_era_no_alcance: Math.round((ESPACO_ERA / ALCANCE_DIARIO) * 100) / 100,
    eras_marcador_eXX: ERAS,
    nascimentos_totais: INDICE_MAXIMO,
    anos_a_1b_por_dia: Math.round((INDICE_MAXIMO / QUOTA_ALVO / 365.25) * 10) / 10,
    ritmo_exigido_por_segundo_1b_dia: Math.round((QUOTA_ALVO / 86400) * 100) / 100,
    nota: 'a especificação original dizia 65.536 eras com marcador de ' +
      '2 dígitos hex — inconsistente (2 hex = 256 eras); aqui a ' +
      'conta é a do marcador _eXX de verdade',
  };
}
