#!/usr/bin/env python3
# Agente Eva — maternidade de nomes determinística + órgãos mínimos reais.
#
# O que isto É: um gerador determinístico de nomes/identificadores únicos
# ("tokens" aqui = nomes, NÃO criptoativo, NÃO token de LLM, nada de
# BAIT/KRC/cripto), com certidão auditável por (dia, slot), berçário SQLite
# de registro single-writer e órgãos determinísticos pequenos mas reais
# (memória BM25+RRF, chunking, validação de forma, retry com mutação,
# auditoria com recusa, planejamento por regras, manifesto de ferramentas).
#
# O que isto NÃO É: não é um LLM, não tem autonomia, daemon, schedule nem
# rede — pulso só roda manualmente, sob comando. Bancos de genes são
# morfemas gerados combinatorialmente (fonotática por construção), não um
# dicionário semântico curado: as "famílias" dev/cri/uni são rótulos de
# posição no banco, não significado. Ver GOVERNANCA_BEN57.md.
#
# Correção de engenharia sobre a especificação original: concatenar genes
# de comprimento variável NÃO é injetivo (ambiguidade de fronteira) e
# formas podem colidir entre si. Aqui os genes têm comprimento FIXO por
# posição (prefixo 4 CVCV, tema 4 CVCV, ligação 2 CV, radical 5 CVCVC,
# sufixo 3 VCV; total 18 chars em alternância C/V perfeita) e as 8 formas
# são mutuamente distinguíveis por padrão (separador/caixa/comprimento).
# Assim a unicidade é prova: índice -> Feistel (bijeção em 2^40) -> dígitos
# (rebinalhamento exato de 40 bits) -> genes fixos -> forma distinguível.
# Só biblioteca padrão do Python 3. Sem `random`, sem hash randomization.
from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import platform
import re
import sqlite3
import sys
import tempfile
import time
from collections import Counter
from datetime import datetime, timezone
from itertools import product
from pathlib import Path

# --- Constantes do genoma -------------------------------------------------
ALCANCE_DIARIO = 1_005_000_000          # domínio de índices por dia (quota+0,5%)
QUOTA_ALVO = 1_000_000_000              # meta de cunhagem/dia da especificação
LIMITE_SEM_CONFIRMACAO = 10_000_000     # acima disto exige flag explícita
ESPACO_ERA = 1 << 40                    # nascimentos por era
ERAS = 256                              # marcador _eXX (2 dígitos hex) => 256 eras
INDICE_MAXIMO = ESPACO_ERA * ERAS       # 2^48; além disto, erro explícito
MASCARA20 = (1 << 20) - 1
VERSAO_GENOMA = "eva1"

CONSOANTES = "bcdfgjklmnp" + "rstvz"    # 16 consoantes (sem h/q/w/x/y)
VOGAIS = "aeiou"                        # 5 vogais
_CONJ_C = frozenset(CONSOANTES)
_CONJ_V = frozenset(VOGAIS)

# Blocklist curada mínima (não exaustiva): substrings ofensivas vetadas na
# geração dos bancos e re-checadas no selo "inofensivo" sobre o nome inteiro
# (ocorrência cruzando fronteira de gene reprova o selo e dispara a
# correção de parto — é o único selo que pode reprovar; os demais valem
# por construção).
BLOCKLIST = (
    "puta", "puto", "nazi", "rape", "buceta", "boceta", "piroca", "foder",
    "fode", "penis", "vagina", "safada", "cagar", "mijar", "satanas",
    "lucifer", "ejacula", "caralho", "porra", "merda", "sexo", "porno",
    "viado", "bicha", "fuck", "shit", "bitch", "cunt", "dick", "pussy",
    "whore", "slut", "nigger", "nigga", "faggot", "hitler", "estupro",
)

# Palavras reservadas (o id_canon tem 18 chars, nunca colide; a checagem
# existe para o selo ser verificável, não decorativo).
RESERVADAS = frozenset({
    "class", "function", "return", "select", "table", "where", "group",
    "order", "insert", "update", "delete", "create", "drop", "index",
    "public", "private", "static", "void", "int", "new", "this", "self",
    "None", "True", "False", "lambda", "async", "await", "yield", "global",
})

PADROES = {           # gene -> padrão fonotático de comprimento fixo
    "prefixo": "CVCV",    # 4 chars, radix 256 (8 bits)
    "tema": "CVCV",       # 4 chars, radix 64  (6 bits)
    "ligacao": "CV",      # 2 chars, radix 32  (5 bits)
    "radical": "CVCVC",   # 5 chars, radix 1024 (10 bits)
    "sufixo": "VCV",      # 3 chars, radix 256 (8 bits)
}                     # forma: radix 8 (3 bits) — total 40 bits, 18 chars
RADICES = {"prefixo": 256, "tema": 64, "ligacao": 32, "radical": 1024,
           "sufixo": 256, "forma": 8}
ORDEM_PARTES = ("prefixo", "tema", "ligacao", "radical", "sufixo")
FORMAS = ("id_canon", "snake_case", "kebab-case", "UPPER_SNAKE",
          "camelCase", "PascalCase", "UPPER", "dot.case")
TIPOS_ALOCACAO = ("asset", "job", "agente", "variante")


def _familias_banco(tamanho: int) -> tuple:
    """Famílias por posição no banco: ~30% dev, ~30% cri, ~40% uni para
    qualquer tamanho, por maior déficit (aritmética inteira, desempate
    dev > cri > uni) — idêntico no espelho JS."""
    pesos = (("dev", 3), ("cri", 3), ("uni", 4))
    contagem = {nome: 0 for nome, _ in pesos}
    resultado = []
    for i in range(tamanho):
        nome = max(pesos, key=lambda p: ((i + 1) * p[1]
                                         - 10 * contagem[p[0]],
                                         -pesos.index(p)))[0]
        contagem[nome] += 1
        resultado.append(nome)
    return tuple(resultado)


def _possivel(w: str) -> bool:
    """Palavra da blocklist que poderia ocorrer num nome (alternância C/V
    com o alfabeto da Eva). As demais já são impossíveis por construção."""
    return (all(c in CONSOANTES + VOGAIS for c in w)
            and all((w[i] in CONSOANTES) != (w[i + 1] in CONSOANTES)
                    for i in range(len(w) - 1)))


_POSSIVEIS = tuple(w for w in BLOCKLIST if _possivel(w))
# Fragmentos de 2 chars das palavras possíveis. Filtrar genes que contêm
# qualquer fragmento torna o selo "inofensivo" válido POR CONSTRUÇÃO,
# inclusive cruzando fronteiras: numa ocorrência da palavra no nome, cada
# par de chars vizinhos ou está dentro de um gene (vetado pelo filtro) ou
# cruza uma fronteira — e as fronteiras (posições 4, 8, 10, 15) não são
# consecutivas, logo nenhum posicionamento cruza fronteira em todos os
# pares. Exceção: o sufixo (último gene, 3 chars) só pode completar uma
# palavra de 4 chars começando no último char do radical, então ele veta
# exatamente os sufixos w[1:] dessas palavras.
_FRAGMENTOS = frozenset(w[i:i + 2] for w in _POSSIVEIS
                        for i in range(len(w) - 1))
_SUFIXOS_VETADOS = frozenset(w[1:] for w in _POSSIVEIS if len(w) == 4)


def _gerar_banco(nome: str) -> tuple:
    """Banco determinístico: enumeração explícita de todos os morfemas do
    padrão (ordem lexicográfica do alfabeto), filtro anti-blocklist (acima)
    e seleção por stride coprimo com o total de candidatos (espalha pelo
    espaço sem sorteio e sem hash). Mesma saída em qualquer máquina."""
    padrao, tamanho = PADROES[nome], RADICES[nome]
    alfabetos = [CONSOANTES if ch == "C" else VOGAIS for ch in padrao]
    if nome == "sufixo":
        candidatos = [g for g in ("".join(t) for t in product(*alfabetos))
                      if g not in _SUFIXOS_VETADOS]
    else:
        candidatos = [g for g in ("".join(t) for t in product(*alfabetos))
                      if not any(f in g for f in _FRAGMENTOS)]
    n = len(candidatos)
    if n < tamanho:
        raise RuntimeError(f"banco {nome}: só {n} candidatos p/ {tamanho}")
    passo = max(1, (n * 618) // 1000)
    while math.gcd(passo, n) != 1:
        passo += 1
        if passo >= n:
            passo = 1
    inicio = (n // 7 + tamanho) % n   # desloca bancos de mesmo padrão
    return tuple(candidatos[(inicio + k * passo) % n] for k in range(tamanho))


BANCOS = {nome: _gerar_banco(nome) for nome in ORDEM_PARTES}
FAMILIAS = {nome: (("uni",) * RADICES[nome] if nome == "ligacao"
                   else _familias_banco(RADICES[nome]))
            for nome in ORDEM_PARTES}
_REVERSO = {nome: {gene: i for i, gene in enumerate(BANCOS[nome])}
            for nome in ORDEM_PARTES}


# --- Feistel balanceada 20+20, 8 rodadas (bijeção em 2^40) ---------------
def _f(r: int, rodada: int) -> int:
    x = (r + (rodada + 1) * 0x9E377) & MASCARA20
    x ^= x >> 10
    x = (x * 0x85EB) & MASCARA20
    x ^= x >> 7
    x = (x * 0x27D4) & MASCARA20
    x ^= x >> 9
    return x


def feistel(s: int) -> int:
    """Bijeção em 2^40: cada rodada (L,R)->(R, L^F(R)) é invertível."""
    l, r = (s >> 20) & MASCARA20, s & MASCARA20
    for rodada in range(8):
        l, r = r, l ^ _f(r, rodada)
    return (l << 20) | r


def feistel_inversa(p: int) -> int:
    l, r = (p >> 20) & MASCARA20, p & MASCARA20
    for rodada in range(7, -1, -1):
        l, r = r ^ _f(l, rodada), l
    return (l << 20) | r


def _digitos(p: int) -> dict:
    # Rebinalhamento exato dos 40 bits (layout da especificação).
    return {
        "prefixo": (p >> 32) & 0xFF,     # p[39:32]
        "tema": (p >> 26) & 0x3F,        # p[31:26]
        "radical": (p >> 16) & 0x3FF,    # p[25:16]
        "sufixo": (p >> 8) & 0xFF,       # p[15:8]
        "ligacao": (p >> 3) & 0x1F,      # p[7:3]
        "forma": p & 0x7,                # p[2:0]
    }


def _bloco(digitos: dict) -> int:
    return ((digitos["prefixo"] << 32) | (digitos["tema"] << 26) |
            (digitos["radical"] << 16) | (digitos["sufixo"] << 8) |
            (digitos["ligacao"] << 3) | digitos["forma"])


def _formatar(partes: list, forma: int, era: int) -> str:
    if forma == 0:
        token = "".join(partes)
    elif forma == 1:
        token = "_".join(partes)
    elif forma == 2:
        token = "-".join(partes)
    elif forma == 3:
        token = "_".join(p.upper() for p in partes)
    elif forma == 4:
        token = partes[0] + "".join(p.capitalize() for p in partes[1:])
    elif forma == 5:
        token = "".join(p.capitalize() for p in partes)
    elif forma == 6:
        token = "".join(partes).upper()
    else:  # 7 dot.case
        token = ".".join(partes)
    if era:
        token += f"_e{era:02x}"
    return token


def _classificar_era0(t: str):
    """Forma (0-7) de um token de era 0, ou None. As 8 formas são disjuntas
    por comprimento/separador/caixa — é o que torna a forma detectável e a
    codificação injetiva entre formas."""
    if len(t) == 18 and t.isascii() and t.isalpha():
        if t.islower():
            return 0
        if t.isupper():
            return 6
        maiusculas = {i for i, c in enumerate(t) if c.isupper()}
        if maiusculas == {4, 8, 10, 15}:
            return 4
        if maiusculas == {0, 4, 8, 10, 15}:
            return 5
        return None
    if len(t) == 22 and t[4] == t[9] == t[12] == t[18] and t[4] in "_-.":
        corpo = t[:4] + t[5:9] + t[10:12] + t[13:18] + t[19:]
        if not (corpo.isascii() and corpo.isalpha()):
            return None
        if t[4] == "-":
            return 2 if corpo.islower() else None
        if t[4] == ".":
            return 7 if corpo.islower() else None
        if corpo.islower():
            return 1
        if corpo.isupper():
            return 3
    return None


def classificar_forma(token: str):
    """(forma, era) detectados no token, ou (None, None). Era 0 é tentada
    primeiro: um snake_case de era 0 pode terminar em `_eba` sem ser era."""
    forma = _classificar_era0(token)
    if forma is not None:
        return forma, 0
    if (len(token) >= 5 and token[-4:-2] == "_e"
            and all(c in "0123456789abcdef" for c in token[-2:])):
        forma = _classificar_era0(token[:-4])
        if forma is not None:
            return forma, int(token[-2:], 16)
    return None, None


def _selos(token, partes, forma, era, indice, bloco):
    id_canon = "".join(partes)
    forma_det, era_det = classificar_forma(token)
    digitos_volta = {nome: _REVERSO[nome].get(parte)
                     for nome, parte in zip(ORDEM_PARTES, partes)}
    reproduzivel = (
        forma_det == forma and era_det == era
        and all(v is not None for v in digitos_volta.values())
        and _bloco({**digitos_volta, "forma": forma}) == bloco
        and feistel_inversa(bloco) == (indice & (ESPACO_ERA - 1)))
    return {
        "ascii": token.isascii(),
        "comprimento": len(token) <= (24 if era == 0 else 28),
        "fonotatica": (_CONJ_C.issuperset(id_canon[0::2])
                       and _CONJ_V.issuperset(id_canon[1::2])),
        "identificador": (id_canon.isidentifier()
                          and id_canon not in RESERVADAS),
        "inofensivo": not any(w in id_canon for w in BLOCKLIST),
        # Inédito é estrutural (bijeção + domínios diários disjuntos); no
        # berçário é reforçado pela constraint UNIQUE do token/índice.
        "inedito": True,
        "reproduzivel": reproduzivel,
    }


def _validar_int(nome, valor, minimo=0):
    if isinstance(valor, bool) or not isinstance(valor, int) or valor < minimo:
        raise ValueError(f"{nome} deve ser inteiro >= {minimo}: {valor!r}")
    return valor


def nascimento_por_indice(indice: int) -> dict:
    """Nascimento puro: função determinística do índice global, sem estado,
    sem relógio, sem sorteio. Devolve a certidão completa."""
    _validar_int("indice", indice)
    if indice >= INDICE_MAXIMO:
        raise ValueError(
            f"índice {indice} fora do espaço definido (256 eras x 2^40 = "
            f"{INDICE_MAXIMO}); marcador _eXX não comporta era maior")
    era, sub = indice >> 40, indice & (ESPACO_ERA - 1)
    bloco = feistel(sub)
    digitos = _digitos(bloco)
    partes = [BANCOS[nome][digitos[nome]] for nome in ORDEM_PARTES]
    forma = digitos["forma"]
    token = _formatar(partes, forma, era)
    familias = {nome: FAMILIAS[nome][digitos[nome]] for nome in ORDEM_PARTES}
    # Híbrido: genes de assinatura atravessam >= 2 famílias (a ligação é
    # costura universal e não conta; a forma não é gene de família).
    hibrido = len({familias[n] for n in
                   ("prefixo", "tema", "radical", "sufixo")}) >= 2
    selos = _selos(token, partes, forma, era, indice, bloco)
    canonico = "|".join([VERSAO_GENOMA, str(indice), token] + partes
                        + [str(forma)])
    return {
        "token": token,
        "dia": indice // ALCANCE_DIARIO,
        "slot": indice % ALCANCE_DIARIO,
        "indice": indice,
        "era": era,
        "forma": forma,
        "forma_nome": FORMAS[forma],
        "genoma": {**dict(zip(ORDEM_PARTES, partes)), "forma": forma},
        "digitos": digitos,
        "familias": familias,
        "hibrido": hibrido,
        "universal": all(selos.values()),
        "selos": selos,
        "fingerprint": hashlib.sha256(canonico.encode()).hexdigest(),
    }


def nascimento(dia: int, slot: int) -> dict:
    _validar_int("dia", dia)
    _validar_int("slot", slot)
    if slot >= ALCANCE_DIARIO:
        raise ValueError(f"slot {slot} fora do alcance diário {ALCANCE_DIARIO}")
    return nascimento_por_indice(dia * ALCANCE_DIARIO + slot)


def nascimento_admissivel(dia: int, slot: int) -> dict:
    """Correção de parto: se um selo reprovar, avança deterministicamente
    dentro do domínio do dia até o primeiro nascimento admissível. A quota
    é contagem e o alcance tem margem de 0,5% justamente para absorver as
    correções sem reusar índice nem quebrar a bijeção."""
    _validar_int("dia", dia)
    _validar_int("slot", slot)
    correcoes = 0
    s = slot
    while s < ALCANCE_DIARIO:
        cert = nascimento(dia, s)
        if cert["universal"]:
            return {**cert, "slot_solicitado": slot, "correcoes": correcoes}
        correcoes += 1
        s += 1
    raise ValueError(f"domínio do dia {dia} esgotado a partir do slot {slot}")


def sugestao_para_hash(hash_hex: str) -> dict:
    """Sugestão determinística de nome a partir de um SHA-256 (ex.: de um
    asset). Sugestão NÃO é alocação: alocação oficial é só via `nomear`."""
    h = str(hash_hex).lower()
    if not re.fullmatch(r"[0-9a-f]{64}", h):
        raise ValueError("hash deve ser SHA-256 hex de 64 caracteres")
    dia = int(h[:8], 16) % 1094            # mantém a sugestão na era 0
    slot = int(h[8:16], 16) % ALCANCE_DIARIO
    cert = nascimento_admissivel(dia, slot)
    return {"nome": cert["token"], "dia": cert["dia"], "slot": cert["slot"],
            "fingerprint": cert["fingerprint"],
            "nota": "sugestão determinística derivada do SHA-256 do asset; "
                    "alocação oficial é só via registro EVA (nomear)"}


def capacidade() -> dict:
    dias_era = ESPACO_ERA / ALCANCE_DIARIO
    return {
        "bits_genoma": 40,
        "radices": RADICES,
        "nascimentos_por_era": ESPACO_ERA,
        "alcance_diario": ALCANCE_DIARIO,
        "quota_alvo_diaria": QUOTA_ALVO,
        "margem_correcoes_dia": ALCANCE_DIARIO - QUOTA_ALVO,
        "dias_por_era_no_alcance": round(dias_era, 2),
        "eras_marcador_eXX": ERAS,
        "nascimentos_totais": INDICE_MAXIMO,
        "anos_a_1b_por_dia": round(INDICE_MAXIMO / QUOTA_ALVO / 365.25, 1),
        "ritmo_exigido_por_segundo_1b_dia": round(QUOTA_ALVO / 86400, 2),
        "nota": "a especificação original dizia 65.536 eras com marcador de "
                "2 dígitos hex — inconsistente (2 hex = 256 eras); aqui a "
                "conta é a do marcador _eXX de verdade",
    }


# --- Berçário: ledger SQLite (registro single-writer) ----------------------
def _agora() -> str:
    return datetime.now(timezone.utc).isoformat()


class Bercario:
    """Ledger cumulativo. Um único escritor por vez (transações
    BEGIN IMMEDIATE); a unicidade é estrutural (bijeção) e reforçada pelas
    constraints UNIQUE. A quota diária é fixada no primeiro uso e recusada
    se mudar depois: não é necessidade matemática (o domínio é o alcance,
    fixo), é trava de governança do registro — mudar a quota no meio da
    história tornaria as épocas incomparáveis."""

    def __init__(self, db_path):
        self.db_path = str(db_path)
        if self.db_path != ":memory:":
            Path(self.db_path).parent.mkdir(parents=True, exist_ok=True)
        self.conn = sqlite3.connect(self.db_path, timeout=30)
        self.conn.row_factory = sqlite3.Row
        self.conn.execute("PRAGMA journal_mode=WAL")
        self.conn.execute("PRAGMA page_size=8192")
        self.conn.execute("PRAGMA synchronous=NORMAL")
        self.conn.executescript("""
            CREATE TABLE IF NOT EXISTS nascimentos (
                indice INTEGER PRIMARY KEY, era INTEGER NOT NULL,
                dia INTEGER NOT NULL, slot INTEGER NOT NULL,
                token TEXT NOT NULL UNIQUE,
                prefixo TEXT NOT NULL, tema TEXT NOT NULL,
                ligacao TEXT NOT NULL, radical TEXT NOT NULL,
                sufixo TEXT NOT NULL, forma INTEGER NOT NULL,
                familias TEXT NOT NULL, hibrido INTEGER NOT NULL,
                universal INTEGER NOT NULL, selos INTEGER NOT NULL,
                fingerprint TEXT NOT NULL, criado_em TEXT NOT NULL);
            CREATE INDEX IF NOT EXISTS idx_nasc_dia
                ON nascimentos(dia, slot);
            CREATE TABLE IF NOT EXISTS epocas (
                dia INTEGER PRIMARY KEY, quota INTEGER NOT NULL,
                cunhados INTEGER NOT NULL, correcoes INTEGER NOT NULL,
                hibridos INTEGER NOT NULL, deficit INTEGER NOT NULL,
                cumulativo INTEGER NOT NULL, fechado_em TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS meta (
                chave TEXT PRIMARY KEY, valor TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS alocacoes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                tipo TEXT NOT NULL, rotulo TEXT NOT NULL, hash TEXT NOT NULL,
                dia INTEGER NOT NULL, slot INTEGER NOT NULL,
                indice INTEGER NOT NULL UNIQUE, token TEXT NOT NULL UNIQUE,
                fingerprint TEXT NOT NULL, criado_em TEXT NOT NULL,
                UNIQUE(tipo, rotulo, hash));
        """)
        self.conn.commit()

    def close(self):
        self.conn.close()

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()

    def _meta_get(self, chave):
        row = self.conn.execute(
            "SELECT valor FROM meta WHERE chave=?", (chave,)).fetchone()
        return row["valor"] if row else None

    def _meta_set(self, chave, valor):
        self.conn.execute(
            "INSERT INTO meta(chave, valor) VALUES(?, ?) "
            "ON CONFLICT(chave) DO UPDATE SET valor=excluded.valor",
            (chave, str(valor)))

    @property
    def quota_registrada(self):
        v = self._meta_get("quota_diaria")
        return int(v) if v is not None else None

    def _fixar_quota(self, quota):
        atual = self.quota_registrada
        if atual is None:
            self._meta_set("quota_diaria", quota)
            self._meta_set("versao_genoma", VERSAO_GENOMA)
            self._meta_set("alcance_diario", ALCANCE_DIARIO)
        elif atual != quota:
            raise ValueError(
                f"quota imutável: berçário fixado em {atual}/dia, "
                f"recusado {quota}/dia (use outro --db para outra quota)")

    # Armazenamento compacto: famílias como código de 5 chars (d/c/u na
    # ordem das partes) e selos como bitmask — JSON por linha inflava o
    # berçário sem agregar prova (o fingerprint amarra a certidão).
    _FAM_COD = {"dev": "d", "cri": "c", "uni": "u"}
    _SELOS_ORDEM = ("ascii", "comprimento", "fonotatica", "identificador",
                    "inofensivo", "inedito", "reproduzivel")

    @classmethod
    def _linha(cls, cert):
        g = cert["genoma"]
        familias = "".join(cls._FAM_COD[cert["familias"][n]]
                           for n in ORDEM_PARTES)
        selos = sum(1 << i for i, nome in enumerate(cls._SELOS_ORDEM)
                    if cert["selos"][nome])
        return (cert["indice"], cert["era"], cert["dia"], cert["slot"],
                cert["token"], g["prefixo"], g["tema"], g["ligacao"],
                g["radical"], g["sufixo"], cert["forma"], familias,
                int(cert["hibrido"]), int(cert["universal"]), selos,
                cert["fingerprint"], _agora())

    @classmethod
    def _selos_de(cls, bitmask):
        return {nome: bool(bitmask & (1 << i))
                for i, nome in enumerate(cls._SELOS_ORDEM)}

    def cunhar(self, dia, quota, confirmar_grande=False, lote=50_000):
        """Cunha até `quota` nascimentos admissíveis no dia (contagem, não
        faixa de slots): varre slots em ordem, pula os já registrados, os
        alocados via `nomear` e os que reprovam selo (correção de parto),
        dentro do alcance do dia. Idempotente: repetir a mesma chamada não
        duplica nem muda o conjunto."""
        _validar_int("dia", dia)
        _validar_int("quota", quota, minimo=1)
        if quota > ALCANCE_DIARIO:
            raise ValueError(f"quota {quota} excede o alcance {ALCANCE_DIARIO}")
        if quota > LIMITE_SEM_CONFIRMACAO and not confirmar_grande:
            raise ValueError(
                f"cunhagem grande ({quota} > {LIMITE_SEM_CONFIRMACAO}) exige "
                "confirmação explícita (--confirmar-grande)")
        if dia * ALCANCE_DIARIO >= INDICE_MAXIMO:
            raise ValueError(f"dia {dia} fora do espaço de 256 eras")
        cur = self.conn.cursor()
        cur.execute("BEGIN IMMEDIATE")
        try:
            self._fixar_quota(quota)
            existentes = {r[0] for r in cur.execute(
                "SELECT slot FROM nascimentos WHERE dia=?", (dia,))}
            alocados = {r[0] for r in cur.execute(
                "SELECT slot FROM alocacoes WHERE dia=?", (dia,))}
            total = len(existentes)
            novos = correcoes = pulados_alocacao = 0
            buffer = []
            slot = 0
            while total < quota and slot < ALCANCE_DIARIO:
                if slot in existentes:
                    slot += 1
                    continue
                if slot in alocados:
                    pulados_alocacao += 1
                    slot += 1
                    continue
                cert = nascimento(dia, slot)
                slot += 1
                if not cert["universal"]:
                    correcoes += 1
                    continue
                buffer.append(self._linha(cert))
                novos += 1
                total += 1
                if len(buffer) >= lote:
                    cur.executemany(
                        "INSERT INTO nascimentos VALUES"
                        "(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", buffer)
                    buffer = []
            if buffer:
                cur.executemany(
                    "INSERT INTO nascimentos VALUES"
                    "(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", buffer)
            hibridos = cur.execute(
                "SELECT COALESCE(SUM(hibrido),0) FROM nascimentos "
                "WHERE dia=?", (dia,)).fetchone()[0]
            cumulativo = cur.execute(
                "SELECT COUNT(*) FROM nascimentos").fetchone()[0]
            deficit = quota - total
            cur.execute(
                "INSERT INTO epocas VALUES(?,?,?,?,?,?,?,?) "
                "ON CONFLICT(dia) DO UPDATE SET quota=excluded.quota, "
                "cunhados=excluded.cunhados, correcoes=excluded.correcoes, "
                "hibridos=excluded.hibridos, deficit=excluded.deficit, "
                "cumulativo=excluded.cumulativo, "
                "fechado_em=excluded.fechado_em",
                (dia, quota, total, correcoes, hibridos, deficit,
                 cumulativo, _agora()))
            self.conn.commit()
        except BaseException:
            self.conn.rollback()
            raise
        return {"dia": dia, "quota": quota, "cunhados": total,
                "novos": novos, "correcoes": correcoes,
                "pulados_alocacao": pulados_alocacao,
                "hibridos": hibridos,
                "hibridos_pct": round(100 * hibridos / total, 3) if total else 0,
                "deficit": deficit, "cumulativo": cumulativo}

    def status(self):
        total = self.conn.execute(
            "SELECT COUNT(*) FROM nascimentos").fetchone()[0]
        alocacoes = self.conn.execute(
            "SELECT COUNT(*) FROM alocacoes").fetchone()[0]
        epocas = [dict(r) for r in self.conn.execute(
            "SELECT * FROM epocas ORDER BY dia")]
        tamanho = (os.path.getsize(self.db_path)
                   if self.db_path != ":memory:"
                   and os.path.exists(self.db_path) else 0)
        return {"db": self.db_path, "bytes": tamanho,
                "quota_diaria": self.quota_registrada,
                "alcance_diario": ALCANCE_DIARIO,
                "nascimentos": total, "alocacoes": alocacoes,
                "epocas": epocas}

    def verificar(self, dia, amostras=512):
        """Auditoria por re-derivação: amostra determinística do dia é
        recalculada da fórmula e comparada token+fingerprint+selos."""
        _validar_int("dia", dia)
        _validar_int("amostras", amostras, minimo=1)
        total = self.conn.execute(
            "SELECT COUNT(*) FROM nascimentos WHERE dia=?",
            (dia,)).fetchone()[0]
        rows = self.conn.execute(
            "SELECT * FROM nascimentos WHERE dia=? "
            "ORDER BY (slot * 2654435761 + ?) % 1000003 LIMIT ?",
            (dia, dia, amostras)).fetchall()
        falhas = []
        for row in rows:
            cert = nascimento(row["dia"], row["slot"])
            if (cert["token"] != row["token"]
                    or cert["fingerprint"] != row["fingerprint"]
                    or self._selos_de(row["selos"]) != cert["selos"]
                    or not cert["universal"]):
                falhas.append({"slot": row["slot"], "token": row["token"]})
        verificados = len(rows)
        saude = (verificados - len(falhas)) / verificados if verificados else 0
        return {"dia": dia, "registrados": total,
                "amostras_pedidas": amostras, "verificados": verificados,
                "falhas": falhas, "saude": saude,
                "integro": bool(verificados) and not falhas}

    def reencarnar(self, de, ate):
        """Rebuild determinístico: apaga os dias e recunha da fórmula com a
        quota de cada época, comparando token+fingerprint por índice."""
        _validar_int("de", de)
        _validar_int("ate", ate)
        if ate < de:
            raise ValueError("ate deve ser >= de")
        resultado = {}
        for dia in range(de, ate + 1):
            epoca = self.conn.execute(
                "SELECT quota FROM epocas WHERE dia=?", (dia,)).fetchone()
            if epoca is None:
                resultado[dia] = {"sem_epoca": True, "identico": None}
                continue
            antes = {r["indice"]: (r["token"], r["fingerprint"])
                     for r in self.conn.execute(
                         "SELECT indice, token, fingerprint FROM "
                         "nascimentos WHERE dia=?", (dia,))}
            self.conn.execute("DELETE FROM nascimentos WHERE dia=?", (dia,))
            self.conn.execute("DELETE FROM epocas WHERE dia=?", (dia,))
            self.conn.commit()
            # Rebuild do que já foi autorizado: confirmação herdada da época.
            self.cunhar(dia, epoca["quota"], confirmar_grande=True)
            depois = {r["indice"]: (r["token"], r["fingerprint"])
                      for r in self.conn.execute(
                          "SELECT indice, token, fingerprint FROM "
                          "nascimentos WHERE dia=?", (dia,))}
            resultado[dia] = {"registros": len(depois),
                              "identico": antes == depois}
        return {"de": de, "ate": ate, "dias": resultado,
                "identico": all(v["identico"] for v in resultado.values()
                                 if v["identico"] is not None)}

    def nomear(self, tipo, rotulo, hash_hex):
        """Alocação oficial (single-writer): consome o próximo índice livre
        do espaço global, pulando registrados/alocados e reprovações de
        selo. Idempotente por (tipo, rótulo, hash): repetir devolve o
        mesmo nome, sem consumir índice novo. Nome alocado nunca é reusado
        para outro (tipo, rótulo, hash)."""
        if tipo not in TIPOS_ALOCACAO:
            raise ValueError(f"tipo deve ser um de {TIPOS_ALOCACAO}: {tipo!r}")
        rotulo = str(rotulo).strip()
        if not rotulo or len(rotulo) > 128:
            raise ValueError("rótulo deve ter 1-128 caracteres")
        h = str(hash_hex).lower()
        if not re.fullmatch(r"[0-9a-f]{64}", h):
            raise ValueError("hash deve ser SHA-256 hex de 64 caracteres")
        cur = self.conn.cursor()
        cur.execute("BEGIN IMMEDIATE")
        try:
            existente = cur.execute(
                "SELECT * FROM alocacoes WHERE tipo=? AND rotulo=? AND hash=?",
                (tipo, rotulo, h)).fetchone()
            if existente is not None:
                self.conn.commit()
                cert = nascimento(existente["dia"], existente["slot"])
                return {**cert, "alocacao": {
                    "tipo": tipo, "rotulo": rotulo, "hash": h,
                    "ja_existia": True, "correcoes": 0}}
            ponteiro = int(self._meta_get("alocacao_proximo_indice") or 0)
            correcoes = 0
            while True:
                if ponteiro >= INDICE_MAXIMO:
                    raise ValueError("espaço de nomes esgotado (256 eras)")
                ocupado = cur.execute(
                    "SELECT 1 FROM nascimentos WHERE indice=? UNION "
                    "SELECT 1 FROM alocacoes WHERE indice=?",
                    (ponteiro, ponteiro)).fetchone()
                if ocupado:
                    ponteiro += 1
                    continue
                cert = nascimento_por_indice(ponteiro)
                if not cert["universal"]:
                    correcoes += 1
                    ponteiro += 1
                    continue
                break
            cur.execute(
                "INSERT INTO alocacoes(tipo, rotulo, hash, dia, slot, "
                "indice, token, fingerprint, criado_em) "
                "VALUES(?,?,?,?,?,?,?,?,?)",
                (tipo, rotulo, h, cert["dia"], cert["slot"], cert["indice"],
                 cert["token"], cert["fingerprint"], _agora()))
            self._meta_set("alocacao_proximo_indice", ponteiro + 1)
            self.conn.commit()
        except BaseException:
            self.conn.rollback()
            raise
        return {**cert, "alocacao": {"tipo": tipo, "rotulo": rotulo,
                                     "hash": h, "ja_existia": False,
                                     "correcoes": correcoes}}


def medir(n=100_000):
    """Benchmark real desta máquina: cunhagem pura (certidão completa com
    selos+fingerprint) e com persistência SQLite em banco temporário."""
    _validar_int("n", n, minimo=1)
    t0 = time.perf_counter()
    hibridos = correcoes = 0
    for slot in range(n):
        cert = nascimento(0, slot)
        hibridos += cert["hibrido"]
        correcoes += not cert["universal"]
    dt_pura = time.perf_counter() - t0
    with tempfile.TemporaryDirectory() as tmp:
        db = os.path.join(tmp, "medir.db")
        t0 = time.perf_counter()
        with Bercario(db) as b:
            resultado = b.cunhar(0, n, confirmar_grande=True)
        dt_sqlite = time.perf_counter() - t0
    return {
        "n": n, "data": _agora(), "maquina": platform.platform(),
        "python": platform.python_version(),
        "pura_por_segundo": round(n / dt_pura),
        "pura_segundos": round(dt_pura, 3),
        "sqlite_por_segundo": round(n / dt_sqlite),
        "sqlite_segundos": round(dt_sqlite, 3),
        "hibridos_pct_amostra": round(100 * hibridos / n, 3),
        "correcoes_amostra": correcoes,
        "correcoes_persistidas": resultado["correcoes"],
        "ritmo_exigido_1b_dia": round(QUOTA_ALVO / 86400, 2),
        "nota": "cunhagem pura = nascimento() público completo (selos + "
                "fingerprint); sqlite = cunhar() em banco temporário novo, "
                "incluindo abertura/schema",
    }


# --- Órgãos determinísticos (mínimos, reais, sem LLM) ----------------------
def _tokenizar(texto: str):
    return re.findall(r"[a-z0-9]+", texto.lower())


class Hipocampo:
    """Memória episódica JSONL + busca BM25 com recall fundido por RRF
    (k=60) entre rank BM25 e rank de recência. Sem embeddings: é busca
    lexical honesta, não semântica."""

    def __init__(self, caminho):
        self.caminho = Path(caminho)
        self.caminho.parent.mkdir(parents=True, exist_ok=True)

    def _docs(self):
        if not self.caminho.exists():
            return []
        docs = []
        for linha in self.caminho.read_text(encoding="utf-8").splitlines():
            if linha.strip():
                docs.append(json.loads(linha))
        return docs

    def lembrar(self, texto, tags=None):
        docs = self._docs()
        doc = {"id": len(docs) + 1, "ts": _agora(), "texto": str(texto),
               "tags": list(tags or [])}
        with self.caminho.open("a", encoding="utf-8") as fh:
            fh.write(json.dumps(doc, ensure_ascii=False) + "\n")
        return doc

    def buscar(self, consulta, k=5):
        docs = self._docs()
        termos = _tokenizar(consulta)
        if not docs or not termos:
            return []
        tokenizados = [_tokenizar(d["texto"]) for d in docs]
        n = len(docs)
        media_len = sum(len(t) for t in tokenizados) / n or 1
        df = Counter()
        for toks in tokenizados:
            df.update(set(toks))
        k1, b = 1.5, 0.75
        scores = []
        for i, toks in enumerate(tokenizados):
            freq = Counter(toks)
            score = 0.0
            for termo in termos:
                if termo not in freq:
                    continue
                idf = math.log(1 + (n - df[termo] + 0.5) / (df[termo] + 0.5))
                tf = freq[termo]
                score += idf * tf * (k1 + 1) / (
                    tf + k1 * (1 - b + b * len(toks) / media_len))
            scores.append(score)
        relevantes = [i for i, s in enumerate(scores) if s > 0]
        rank_bm25 = {i: r + 1 for r, i in enumerate(
            sorted(relevantes, key=lambda i: -scores[i]))}
        rank_recencia = {i: r + 1 for r, i in enumerate(
            sorted(relevantes, key=lambda i: -i))}
        resultados = []
        for i in relevantes:
            rrf = 1 / (60 + rank_bm25[i]) + 1 / (60 + rank_recencia[i])
            resultados.append({**docs[i], "bm25": round(scores[i], 4),
                               "rrf": round(rrf, 6)})
        return sorted(resultados, key=lambda d: -d["rrf"])[:k]

    def estatisticas(self):
        docs = self._docs()
        return {"memorias": len(docs), "arquivo": str(self.caminho)}


def engolir(hipocampo: Hipocampo, texto: str, fonte: str = "manual",
            palavras_por_chunk: int = 80, overlap: int = 10):
    """Fagócito: chunking determinístico por palavras com overlap,
    alimentando o hipocampo. Devolve os ids memorizados."""
    palavras = str(texto).split()
    if not palavras:
        return {"fonte": fonte, "chunks": 0, "ids": []}
    passo = max(1, palavras_por_chunk - overlap)
    ids = []
    for inicio in range(0, len(palavras), passo):
        chunk = " ".join(palavras[inicio:inicio + palavras_por_chunk])
        ids.append(hipocampo.lembrar(chunk, tags=["fagocito", fonte])["id"])
        if inicio + palavras_por_chunk >= len(palavras):
            break
    return {"fonte": fonte, "chunks": len(ids), "ids": ids}


_TIPOS = {"str": str, "int": int, "float": (int, float), "bool": bool,
          "list": list, "dict": dict}


def validar_forma(obj, campos: dict, obrigatorios=()):
    """Cerebelo: porta estrutural. `campos` = {nome: tipo}; coage int/float
    a partir de string numérica e bool a partir de 'true'/'false'. Saída
    fora de forma não passa: devolve {ok, erros, valor}."""
    if not isinstance(obj, dict):
        return {"ok": False, "erros": ["objeto esperado"], "valor": None}
    erros, valor = [], {}
    for nome in obrigatorios:
        if nome not in obj:
            erros.append(f"campo obrigatório ausente: {nome}")
    for nome, v in obj.items():
        tipo = campos.get(nome)
        if tipo is None:
            erros.append(f"campo não permitido: {nome}")
            continue
        if tipo == "int" and isinstance(v, str) and re.fullmatch(r"-?\d+", v):
            v = int(v)
        elif tipo == "float" and isinstance(v, str):
            try:
                v = float(v)
            except ValueError:
                pass
        elif tipo == "bool" and isinstance(v, str) and v in ("true", "false"):
            v = v == "true"
        if tipo == "int" and isinstance(v, bool):
            erros.append(f"{nome}: bool não é int")
        elif not isinstance(v, _TIPOS[tipo]):
            erros.append(f"{nome}: esperado {tipo}, veio {type(v).__name__}")
        else:
            valor[nome] = v
    return {"ok": not erros, "erros": erros, "valor": valor if not erros else None}


def executar_com_mutacao(fn, estrategias, registrar=None):
    """rRNA: tenta fn(estrategia); em falha, muta para a próxima estratégia
    e registra a mutação. Sem estratégia restante, propaga o último erro."""
    mutacoes = []
    ultimo_erro = None
    for estrategia in estrategias:
        try:
            return {"resultado": fn(estrategia), "estrategia": estrategia,
                    "mutacoes": mutacoes}
        except Exception as exc:  # mutação registrada, nunca silenciosa
            ultimo_erro = exc
            mutacao = {"estrategia_falha": estrategia, "erro": str(exc)}
            mutacoes.append(mutacao)
            if registrar:
                registrar(mutacao)
    raise RuntimeError(
        f"todas as estratégias falharam: {mutacoes}") from ultimo_erro


def planejar(missao: str):
    """Córtex: decomposição determinística por regras (palavras-chave) em
    tarefas roteáveis por especialista. Não é planejamento de LLM."""
    texto = missao.lower()
    tarefas = [{"especialista": "tronco", "acao": "perceber",
                "detalhe": missao}]
    if any(p in texto for p in ("cunhar", "gerar nomes", "maternidade")):
        tarefas += [
            {"especialista": "maternidade", "acao": "cunhar"},
            {"especialista": "imune", "acao": "auditar"},
            {"especialista": "hipocampo", "acao": "consolidar"},
        ]
    if "nomear" in texto or "alocar" in texto:
        tarefas.append({"especialista": "maternidade", "acao": "nomear"})
    if any(p in texto for p in ("verificar", "auditar", "integridade")):
        tarefas.append({"especialista": "imune", "acao": "auditar"})
    if any(p in texto for p in ("lembrar", "buscar", "memoria", "memória")):
        tarefas.append({"especialista": "hipocampo", "acao": "buscar"})
    tarefas.append({"especialista": "cerebelo", "acao": "validar_relatorio"})
    return tarefas


def auditar(bercario: Bercario, dia, amostras=512, limiar=0.85):
    """Sistema imune: auditoria por re-derivação + recusa epistêmica sob
    confiança baixa (não declara integridade que não provou)."""
    v = bercario.verificar(dia, amostras)
    confianca = v["saude"] if v["verificados"] else 0.0
    recusa = confianca < limiar or v["verificados"] == 0
    return {**v, "confianca": confianca, "limiar": limiar,
            "recusa_declarar_integridade": recusa,
            "veredito": ("RECUSA: confiança insuficiente para declarar "
                         "integridade" if recusa else
                         "íntegro na amostra re-derivada")}


ORGAOS = [
    {"orgao": "tronco", "paradigma": "loop vital (máquina de estados)",
     "implementacao": "pulso manual perceber->planejar->agir->refletir"},
    {"orgao": "cortex", "paradigma": "planejador por especialistas",
     "implementacao": "decomposição por regras determinísticas"},
    {"orgao": "hipocampo", "paradigma": "memória episódica + recall fundido",
     "implementacao": "JSONL + BM25 + RRF k=60 (lexical, sem embeddings)"},
    {"orgao": "fagocito", "paradigma": "ingestão de corpus",
     "implementacao": "chunking por palavras com overlap"},
    {"orgao": "cerebelo", "paradigma": "saída estruturada validada",
     "implementacao": "validação/coação de forma com schema fechado"},
    {"orgao": "rrna", "paradigma": "auto-cura por mutação de estratégia",
     "implementacao": "retry com estratégias registradas"},
    {"orgao": "maternidade", "paradigma": "onomástica determinística (FPE)",
     "implementacao": "Feistel 8 rodadas em 2^40, genes fixos, 7 selos"},
    {"orgao": "imune", "paradigma": "auditoria + recusa sob baixa confiança",
     "implementacao": "re-derivação amostral, limiar 0,85"},
    {"orgao": "ferramentas", "paradigma": "despacho stateless estilo MCP",
     "implementacao": "manifesto + schemas + chamar() sem sessão"},
]


def fundir() -> dict:
    canonico = json.dumps(ORGAOS, sort_keys=True, ensure_ascii=False)
    return {"orgaos": ORGAOS, "total_orgaos": len(ORGAOS),
            "fingerprint_fusao": hashlib.sha256(
                canonico.encode()).hexdigest(),
            "nota": "órgãos determinísticos mínimos e reais; paradigmas "
                    "citados são inspiração de desenho, não os frameworks"}


class Eva:
    """Organismo completo, sob controle manual: sem daemon, sem schedule,
    sem rede. Estado só nos arquivos explícitos (berçário + hipocampo)."""

    def __init__(self, db_path=None, runtime_dir=None):
        base = Path(runtime_dir) if runtime_dir else (
            Path(__file__).resolve().parent / ".runtime")
        base.mkdir(parents=True, exist_ok=True)
        self.runtime_dir = base
        self.bercario = Bercario(db_path or (base / "bercario.db"))
        self.hipocampo = Hipocampo(base / "hipocampo.jsonl")

    def close(self):
        self.bercario.close()

    def pulso(self, dia=None, quota=100_000, confirmar_grande=False,
              amostras=512):
        """Loop vital manual: planejar -> cunhar (rRNA) -> auditar (imune)
        -> consolidar (hipocampo) -> relatório validado (cerebelo)."""
        if dia is None:
            epocas = self.bercario.status()["epocas"]
            dia = (max(e["dia"] for e in epocas) + 1) if epocas else 0
        plano = planejar(f"cunhar dia {dia} e auditar integridade")
        mutacoes = []
        execucao = executar_com_mutacao(
            lambda lote: self.bercario.cunhar(
                dia, quota, confirmar_grande=confirmar_grande, lote=lote),
            estrategias=[50_000, 10_000, 1_000],
            registrar=lambda m: (mutacoes.append(m),
                                 self.hipocampo.lembrar(
                                     f"mutação rRNA dia {dia}: {m}",
                                     tags=["rrna"])))
        cunhagem = execucao["resultado"]
        auditoria = auditar(self.bercario, dia, amostras)
        self.hipocampo.lembrar(
            f"pulso dia {dia}: cunhados {cunhagem['cunhados']} "
            f"(novos {cunhagem['novos']}, correções "
            f"{cunhagem['correcoes']}, híbridos {cunhagem['hibridos_pct']}%), "
            f"auditoria saúde {auditoria['saude']}",
            tags=["pulso", f"dia-{dia}"])
        relatorio = {
            "dia": dia, "quota": quota, "plano": plano,
            "cunhagem": cunhagem, "auditoria": auditoria,
            "mutacoes_rrna": mutacoes,
            "hipocampo": self.hipocampo.estatisticas(),
            "fingerprint_fusao": fundir()["fingerprint_fusao"],
            "gerado_em": _agora(),
        }
        forma = validar_forma(
            relatorio,
            {"dia": "int", "quota": "int", "plano": "list",
             "cunhagem": "dict", "auditoria": "dict",
             "mutacoes_rrna": "list", "hipocampo": "dict",
             "fingerprint_fusao": "str", "gerado_em": "str"},
            obrigatorios=("dia", "cunhagem", "auditoria"))
        if not forma["ok"]:
            raise RuntimeError(f"cerebelo recusou o relatório: {forma['erros']}")
        pasta = self.runtime_dir / "relatorios"
        pasta.mkdir(parents=True, exist_ok=True)
        (pasta / f"pulso_dia{dia}.json").write_text(
            json.dumps(relatorio, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8")
        (pasta / f"pulso_dia{dia}.md").write_text(
            f"# Pulso EVA — dia {dia}\n\n"
            f"- cunhados: {cunhagem['cunhados']} (novos {cunhagem['novos']}, "
            f"correções {cunhagem['correcoes']}, "
            f"híbridos {cunhagem['hibridos_pct']}%)\n"
            f"- cumulativo: {cunhagem['cumulativo']}\n"
            f"- auditoria: saúde {auditoria['saude']} — "
            f"{auditoria['veredito']}\n"
            f"- fingerprint da fusão: {relatorio['fingerprint_fusao']}\n",
            encoding="utf-8")
        return relatorio


# --- Ferramentas (despacho stateless estilo MCP) ----------------------------
MANIFESTO = [
    {"nome": "eva_capacidade", "descricao": "matemática da capacidade",
     "schema": {}, "obrigatorios": []},
    {"nome": "eva_cunhar", "descricao": "cunhar quota do dia no berçário",
     "schema": {"dia": "int", "quota": "int", "confirmar_grande": "bool"},
     "obrigatorios": ["dia", "quota"]},
    {"nome": "eva_status", "descricao": "estado cumulativo do berçário",
     "schema": {}, "obrigatorios": []},
    {"nome": "eva_verificar", "descricao": "auditoria por re-derivação",
     "schema": {"dia": "int", "amostras": "int"}, "obrigatorios": ["dia"]},
    {"nome": "eva_certidao", "descricao": "certidão pura de (dia, slot)",
     "schema": {"dia": "int", "slot": "int"},
     "obrigatorios": ["dia", "slot"]},
    {"nome": "eva_reencarnar", "descricao": "rebuild determinístico",
     "schema": {"de": "int", "ate": "int"}, "obrigatorios": ["de", "ate"]},
    {"nome": "eva_nomear", "descricao": "alocação oficial idempotente",
     "schema": {"tipo": "str", "rotulo": "str", "hash": "str"},
     "obrigatorios": ["tipo", "rotulo", "hash"]},
    {"nome": "eva_lembrar", "descricao": "memorizar no hipocampo",
     "schema": {"texto": "str"}, "obrigatorios": ["texto"]},
    {"nome": "eva_buscar", "descricao": "buscar no hipocampo (BM25+RRF)",
     "schema": {"consulta": "str", "k": "int"},
     "obrigatorios": ["consulta"]},
    {"nome": "eva_engolir", "descricao": "fagócito: chunking + memória",
     "schema": {"texto": "str", "fonte": "str"},
     "obrigatorios": ["texto"]},
    {"nome": "eva_fundir", "descricao": "manifesto dos nove órgãos",
     "schema": {}, "obrigatorios": []},
]


def ferramentas():
    return {"ferramentas": MANIFESTO, "total": len(MANIFESTO),
            "transporte": "despacho stateless em processo (sem servidor, "
                          "sem rede); estado só nos arquivos do runtime"}


def chamar(nome, db_path=None, runtime_dir=None, **args):
    """Despacho sem sessão: cada chamada carrega todos os argumentos; o
    cerebelo valida a forma antes de qualquer órgão agir."""
    spec = next((f for f in MANIFESTO if f["nome"] == nome), None)
    if spec is None:
        raise ValueError(f"ferramenta desconhecida: {nome}")
    forma = validar_forma(args, spec["schema"], spec["obrigatorios"])
    if not forma["ok"]:
        raise ValueError(f"argumentos fora de forma: {forma['erros']}")
    a = forma["valor"]
    if nome == "eva_capacidade":
        return capacidade()
    if nome == "eva_certidao":
        return nascimento(a["dia"], a["slot"])
    if nome == "eva_fundir":
        return fundir()
    eva = Eva(db_path=db_path, runtime_dir=runtime_dir)
    try:
        if nome == "eva_cunhar":
            return eva.bercario.cunhar(
                a["dia"], a["quota"],
                confirmar_grande=a.get("confirmar_grande", False))
        if nome == "eva_status":
            return eva.bercario.status()
        if nome == "eva_verificar":
            return auditar(eva.bercario, a["dia"], a.get("amostras", 512))
        if nome == "eva_reencarnar":
            return eva.bercario.reencarnar(a["de"], a["ate"])
        if nome == "eva_nomear":
            return eva.bercario.nomear(a["tipo"], a["rotulo"], a["hash"])
        if nome == "eva_lembrar":
            return eva.hipocampo.lembrar(a["texto"])
        if nome == "eva_buscar":
            return {"resultados": eva.hipocampo.buscar(
                a["consulta"], a.get("k", 5))}
        if nome == "eva_engolir":
            return engolir(eva.hipocampo, a["texto"],
                           a.get("fonte", "manual"))
    finally:
        eva.close()
    raise AssertionError(nome)  # inalcançável: manifesto fechado


def interpretar(comando: str, eva: Eva):
    """Intérprete conversacional determinístico (regras, não LLM)."""
    texto = comando.strip().lower()
    if texto in ("sair", "exit", "quit"):
        return {"sair": True}
    if texto in ("ajuda", "help", "?"):
        return {"comandos": ["capacidade", "status", "cunhar dia N [quota Q]",
                             "certidao dia N slot S", "verificar dia N",
                             "fundir", "ferramentas", "sair"]}
    if texto == "capacidade":
        return capacidade()
    if texto == "status":
        return eva.bercario.status()
    if texto == "fundir":
        return fundir()
    if texto == "ferramentas":
        return ferramentas()
    m = re.fullmatch(r"cunhar dia (\d+)(?: quota (\d+))?", texto)
    if m:
        quota = int(m.group(2)) if m.group(2) else (
            eva.bercario.quota_registrada or 100_000)
        return eva.bercario.cunhar(int(m.group(1)), quota)
    m = re.fullmatch(r"certidao dia (\d+) slot (\d+)", texto)
    if m:
        return nascimento(int(m.group(1)), int(m.group(2)))
    m = re.fullmatch(r"verificar dia (\d+)", texto)
    if m:
        return auditar(eva.bercario, int(m.group(1)))
    return {"erro": f"comando não reconhecido: {comando!r} (tente 'ajuda')"}


# --- CLI --------------------------------------------------------------------
def _emit(obj):
    print(json.dumps(obj, ensure_ascii=False, indent=2))


def main(argv=None) -> int:
    pai = argparse.ArgumentParser(add_help=False)
    pai.add_argument("--db", default=None,
                     help="berçário SQLite (padrão: .runtime/bercario.db)")
    pai.add_argument("--runtime", default=None,
                     help="pasta de runtime (hipocampo/relatórios)")
    parser = argparse.ArgumentParser(
        prog="agente_eva.py",
        description="Agente Eva — maternidade de nomes determinística "
                    "(token = nome/identificador; sem cripto, sem rede, "
                    "sem autonomia: tudo sob comando manual)")
    sub = parser.add_subparsers(dest="comando", required=True)

    sub.add_parser("capacidade", parents=[pai],
                   help="matemática da capacidade (2^40/era, 256 eras)")
    p = sub.add_parser("cunhar", parents=[pai], help="cunhar a quota do dia")
    p.add_argument("--dia", type=int, required=True)
    p.add_argument("--quota", type=int, required=True)
    p.add_argument("--confirmar-grande", action="store_true",
                   help=f"obrigatório acima de {LIMITE_SEM_CONFIRMACAO}")
    sub.add_parser("status", parents=[pai], help="estado do berçário")
    p = sub.add_parser("verificar", parents=[pai],
                       help="auditoria por re-derivação amostral")
    p.add_argument("--dia", type=int, required=True)
    p.add_argument("--amostras", type=int, default=512)
    p = sub.add_parser("certidao", parents=[pai],
                       help="certidão pura de (dia, slot), sem tocar o berçário")
    p.add_argument("--dia", type=int, required=True)
    p.add_argument("--slot", type=int, required=True)
    p = sub.add_parser("reencarnar", parents=[pai],
                       help="rebuild determinístico dos dias")
    p.add_argument("--de", type=int, required=True)
    p.add_argument("--ate", type=int, required=True)
    p = sub.add_parser("nomear", parents=[pai],
                       help="alocação oficial idempotente (single-writer)")
    p.add_argument("--tipo", required=True, choices=TIPOS_ALOCACAO)
    p.add_argument("--rotulo", required=True)
    p.add_argument("--hash", required=True, help="SHA-256 hex do artefato")
    p = sub.add_parser("pulso", parents=[pai],
                       help="loop vital manual (cunhar+auditar+consolidar)")
    p.add_argument("--dias", type=int, default=1)
    p.add_argument("--dia", type=int, default=None,
                   help="dia inicial (padrão: próximo sem época)")
    p.add_argument("--quota", type=int, default=100_000,
                   help="quota/dia (padrão demo 100000; a quota do berçário "
                        "é imutável após o primeiro uso)")
    p.add_argument("--confirmar-grande", action="store_true")
    sub.add_parser("ferramentas", parents=[pai],
                   help="manifesto de ferramentas (despacho stateless)")
    sub.add_parser("fundir", parents=[pai], help="manifesto dos nove órgãos")
    p = sub.add_parser("medir", parents=[pai],
                       help="benchmark real desta máquina")
    p.add_argument("--n", type=int, default=100_000)
    sub.add_parser("conversar", parents=[pai],
                   help="REPL determinístico ('ajuda' lista comandos)")

    args = parser.parse_args(argv)
    try:
        if args.comando == "capacidade":
            _emit(capacidade())
        elif args.comando == "certidao":
            _emit(nascimento(args.dia, args.slot))
        elif args.comando == "ferramentas":
            _emit(ferramentas())
        elif args.comando == "fundir":
            _emit(fundir())
        elif args.comando == "medir":
            _emit(medir(args.n))
        elif args.comando == "conversar":
            eva = Eva(db_path=args.db, runtime_dir=args.runtime)
            try:
                while True:
                    try:
                        linha = input("voce> ")
                    except EOFError:
                        break
                    resposta = interpretar(linha, eva)
                    if resposta.get("sair"):
                        break
                    _emit(resposta)
            finally:
                eva.close()
        else:
            eva = Eva(db_path=args.db, runtime_dir=args.runtime)
            try:
                if args.comando == "cunhar":
                    _emit(eva.bercario.cunhar(
                        args.dia, args.quota,
                        confirmar_grande=args.confirmar_grande))
                elif args.comando == "status":
                    _emit(eva.bercario.status())
                elif args.comando == "verificar":
                    resultado = auditar(eva.bercario, args.dia,
                                        args.amostras)
                    _emit(resultado)
                    return 0 if resultado["integro"] else 1
                elif args.comando == "reencarnar":
                    resultado = eva.bercario.reencarnar(args.de, args.ate)
                    _emit(resultado)
                    return 0 if resultado["identico"] else 1
                elif args.comando == "nomear":
                    _emit(eva.bercario.nomear(args.tipo, args.rotulo,
                                              args.hash))
                elif args.comando == "pulso":
                    if args.dias < 1:
                        raise ValueError("--dias deve ser >= 1")
                    relatorios = []
                    dia = args.dia
                    for _ in range(args.dias):
                        rel = eva.pulso(
                            dia=dia, quota=args.quota,
                            confirmar_grande=args.confirmar_grande)
                        relatorios.append(rel)
                        dia = rel["dia"] + 1
                    _emit(relatorios if len(relatorios) > 1
                          else relatorios[0])
            finally:
                eva.close()
    except (ValueError, RuntimeError) as exc:
        print(json.dumps({"erro": str(exc)}, ensure_ascii=False),
              file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
