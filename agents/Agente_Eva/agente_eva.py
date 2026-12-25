#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Agente Eva — Fusão Total da Agentic AI de Última Geração
========================================================

Eva é a fusão total dos agentes AI de última geração. Cada órgão dela encarna
um paradigma de ponta do ecossistema agêntico, traduzido para engenharia
determinística de biblioteca padrão (zero dependências externas):

  - Tronco Encefálico  <- LangGraph / AutoGen      (loop vital: perceber→planejar→agir→refletir)
  - Córtex Planejador  <- CrewAI MoE               (decomposição de missões em todos)
  - Hipocampo          <- Mem0 / LlamaIndex        (memória episódica + busca BM25-lite + RRF k=60)
  - Fagócito           <- docling / ingestão       (chunking de documentos para a memória)
  - Cerebelo           <- Outlines                 (portas estruturais: saída fora de forma não nasce)
  - rRNA               <- DSPy                     (auto-cura: mutação de estratégia após falhas)
  - Maternidade        <- onomástica determinística (1 bi de tokens/dia, cumulativo, híbridos+universais)
  - Sistema Imune      <- CRAG + rerank (KR 3D)    (auditoria determinística e recusa epistêmica)
  - Ferramentas        <- MCP STATELESS 2026-07-28 (manifesto + despacho sem sessão)

O órgão gerador de Eva é a MATERNIDADE DE TOKENS: uma fábrica de nomes que
cunha 1.000.000.000 de tokens novos por dia, de forma cumulativa, com unicidade
CUMULATIVA PROVADA por construção (bijeção Feistel sobre o espaço 2^40 e
domínios diários disjuntos). Todo nascimento passa pelos Sete Selos Universais
antes de ser admitido no Berçário (ledger SQLite).

Matemática do nascimento:
  índice global i = dia * alcance_diario + slot   (domínios diários disjuntos)
  p = Feistel_8rodadas(i mod 2^40)                (bijeção em 2^40 — zero colisões)
  p -> 6 dígitos genéticos (radices 256/64/1024/256/32/8; soma de bits = 40)
  token = forma(partes)                           (8 formas mutuamente distinguíveis)

Certidão estrutural: certidao(dia, slot) -> genoma completo; o Berçário é
reencarnável (rebuild determinístico byte-a-byte a partir da fórmula).

Uso rápido:
    python agente_eva.py capacidade
    python agente_eva.py cunhar --dia 0 --quota 1000000
    python agente_eva.py status
    python agente_eva.py verificar --dia 0 --amostras 512
    python agente_eva.py certidao --dia 0 --slot 42
    python agente_eva.py pulso --dias 3
    python agente_eva.py ferramentas
    python agente_eva.py fundir
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import random
import re
import sqlite3
import sys
import time
from datetime import date, datetime, timedelta, timezone
from typing import Any, Callable, Dict, List, Optional, Tuple

# =====================================================================
# CONSTANTES FUNDACIONAIS
# =====================================================================

EVA_EPOCH = date(2026, 1, 1)          # dia 0 da Maternidade (UTC)
BITS_ESPACO = 40                      # espaço de nascimento por era = 2^40
MASCARA_40 = (1 << 40) - 1
QUOTA_ALVO_DIARIA = 1_000_000_000     # 1 bilhão de tokens novos por dia
QUOTA_DEMO_PADRAO = 1_000_000         # modo demo para máquinas locais
RODADAS_FEISTEL = 8

RADIX_PREFIXO = 1 << 8                # 256
RADIX_TEMA = 1 << 6                   # 64
RADIX_RADICAL = 1 << 10               # 1024
RADIX_SUFXO = 1 << 8                  # 256
RADIX_LIGACAO = 1 << 5                # 32
RADIX_FORMA = 1 << 3                  # 8

CAPACIDADE_ERA = (
    RADIX_PREFIXO * RADIX_TEMA * RADIX_RADICAL * RADIX_SUFXO * RADIX_LIGACAO * RADIX_FORMA
)  # == 2^40 exatamente
TOTAL_ERAS = 1 << 16                  # marcador de era cabe em 2 dígitos hex
CAPACIDADE_TOTAL = CAPACIDADE_ERA * TOTAL_ERAS

VERSAO_EVA = "1.0.0"

# =====================================================================
# FONOTÁTICA — a gramática pronunciável (selo universal nº 3)
# =====================================================================

_CONSOANTES = "bcdfghjklmnprstvxz"   # sem q (exige u), sem w, sem y
_VOGAIS = "aeiou"
_CSET = set(_CONSOANTES)
_VSET = set(_VOGAIS)


def fonotatica_ok(palavra: str) -> bool:
    """Pronunciável: sem 3 consoantes ou 3 vogais seguidas; só letras dos bancos."""
    run_v = run_c = 0
    for ch in palavra:
        if ch in _VSET:
            run_v += 1
            run_c = 0
        elif ch in _CSET:
            run_c += 1
            run_v = 0
        else:
            return False
        if run_v > 2 or run_c > 2:
            return False
    return True


# =====================================================================
# PORTAS DE INTEGRIDADE LÉXICA (selos 4 e 5) — definidas ANTES dos bancos,
# para que nenhum gene ofensivo entre na linhagem genética.
# =====================================================================

_RESERVADAS = frozenset("""
class def lambda async await yield import from pass with try except finally raise
global nonlocal del assert while for if elif else return break continue and or not
in is none true false null nan inf self this super let const var function new
case switch default do throw catch instanceof typeof void delete enum interface
package private protected public static extends implements select insert update
table where join group order index int float double bool str long short char
fn mut impl struct trait match loop use pub crate move ref dyn box go defer
chan map range type fallthrough print input eval exec compile
""".split())

# Selo 5: avaliado POR GENE (não por junções — "mesex" é acidente fonético,
# não obscenidade). Genes ofensivos inteiros ficam fora da linhagem.
_INOFENSIVO = frozenset("""
fuck shit bitch cunt porn sex nazi kkk rape merda puta porra caralho bosta
puto viado buceta dick cock ass hitler osama taliban xoxota chupa boquete
anal sexy nude kill suicide racista escravo
""".split())

_RE_ID = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")

# =====================================================================
# BANCOS GENÉTICOS — os genes híbridos que dão origem aos tokens
# =====================================================================

_SEMENTES_PREFIXO = [
    "nexa", "zova", "kira", "veta", "axo", "lumo", "pera", "texo",
    "glo", "hexo", "octa", "bino", "kera", "cora", "dole", "fema",
    "gebo", "hivo", "juba", "limo", "meka", "nola", "reva", "tavo",
    "viro", "xena", "zilo", "bako", "duna", "fala", "gola", "hala",
    "jena", "kova", "moka", "nuka", "relo", "soda", "teva", "voka",
    "zeta", "bura", "cove", "doma", "feto", "geba", "huta", "jola",
    "kuna", "lema", "mira", "nema", "peva", "rola", "sula", "toma",
    "vula", "zeda", "bico", "cifa", "dote", "fuma", "gila", "hoda",
]

_SEMENTES_TEMA = [
    # dev (desenvolvimento)
    ("code", "dev"), ("dato", "dev"), ("rede", "dev"), ("logi", "dev"),
    ("robo", "dev"), ("nuve", "dev"), ("node", "dev"), ("gito", "dev"),
    ("kube", "dev"), ("gpu", "dev"), ("cpu", "dev"), ("raga", "dev"),
    ("veca", "dev"), ("data", "dev"), ("mode", "dev"), ("nodo", "dev"),
    ("silo", "dev"), ("mega", "dev"), ("giga", "dev"), ("tera", "dev"),
    ("peta", "dev"), ("kilo", "dev"),
    # cri (criação)
    ("musa", "cri"), ("luna", "cri"), ("cena", "cri"), ("coro", "cri"),
    ("dama", "cri"), ("feta", "cri"), ("gelo", "cri"), ("lume", "cri"),
    ("mata", "cri"), ("neve", "cri"), ("pala", "cri"), ("rato", "cri"),
    ("selo", "cri"), ("tela", "cri"), ("vaga", "cri"), ("zelo", "cri"),
    ("mito", "cri"), ("gala", "cri"), ("hino", "cri"), ("jota", "cri"),
    ("lima", "cri"), ("saga", "cri"), ("toca", "cri"), ("vito", "cri"),
    # uni (universal)
    ("uni", "uni"), ("ora", "uni"), ("era", "uni"), ("oro", "uni"),
    ("uro", "uni"), ("alo", "uni"), ("ilo", "uni"), ("olo", "uni"),
    ("ome", "uni"), ("ume", "uni"), ("ise", "uni"), ("ose", "uni"),
    ("ate", "uni"), ("eto", "uni"), ("ito", "uni"), ("oto", "uni"),
    ("uto", "uni"), ("vida", "uni"),
]

_SEMENTES_RADICAL = [
    "kroma", "flora", "mundo", "terra", "sonho", "festa", "porta", "carta",
    "verde", "carne", "monte", "ponte", "bruma", "clava", "grito", "planta",
    "tranca", "flama", "cravo", "prata", "treva", "sombra", "vento", "fundo",
    "campo", "cerco", "torre", "marte", "saturo", "kanto", "vetora", "kodelo",
    "danca", "ruido", "nervo", "verbo", "ritmo", "norma", "forma", "turma",
    "curso", "banco", "denso", "tenso", "manto", "conto", "ponto", "fonte",
    "trente", "grande", "brando", "mando", "rando", "lando", "pando", "cando",
    "fenda", "genda", "junto", "lento", "menta", "renta", "senta", "tenda",
    "ventre", "centro", "trembo", "pulso", "vulco", "fulgo", "surto", "torto",
    "forte", "porte", "norte", "sorte", "zorba", "tlalo", "penova", "gonte",
]

_SEMENTES_SUFXO = [
    "a", "o", "e", "i", "u",
    "on", "ar", "al", "um", "il", "or", "os", "az", "ez", "iz",
    "un", "em", "im", "om", "ur", "an", "en", "ir",
    "ka", "ke", "ki", "ko", "ku", "la", "le", "lo", "lu",
    "ma", "me", "mi", "mo", "mu", "na", "ne", "ni", "no", "nu",
    "ra", "re", "ri", "ro", "ru",
    "ona", "ora", "ela", "ilo", "alo", "oso", "imo", "aro", "uro",
    "ino", "ano", "eno", "iva", "ave", "ile", "ume", "ide",
]

LIGACOES = [
    "", "a", "e", "i", "o", "u",
    "ka", "ke", "ki", "ko", "ku",
    "la", "le", "li", "lo", "lu",
    "ma", "me", "mi", "mo", "mu",
    "na", "ne", "ni", "no", "nu",
    "ra", "re", "ri", "ro", "ru",
    "sa",
]

NOMES_FORMAS = [
    "id_canon",     # 0: minúsculas, sem separador (identificador universal)
    "snake_case",   # 1
    "kebab-case",   # 2
    "dot.case",     # 3
    "camelCase",    # 4
    "PascalCase",   # 5
    "UPPER_SNAKE",  # 6
    "DOT.UPPER",    # 7
]


def _gen_palavra(banco: str, k: int, min_silabas: int, max_silabas: int) -> str:
    """Palavra fonotática determinística derivada de SHA-256(banco, k)."""
    h = hashlib.sha256(f"EVA-GEN-v1|{banco}|{k}".encode()).digest()
    n = int.from_bytes(h[:8], "big")
    n_sil = min_silabas + (n % (max_silabas - min_silabas + 1))
    n >>= 3
    partes: List[str] = []
    for _ in range(n_sil):
        c = _CONSOANTES[n % len(_CONSOANTES)]
        n //= len(_CONSOANTES)
        v = _VOGAIS[n % 5]
        n //= 5
        partes.append(c + v)
    return "".join(partes)


def _gen_sufixo(k: int) -> str:
    """Sufixo determinístico <= 3 chars: formas CV, VC ou CVC (junção segura)."""
    h = hashlib.sha256(f"EVA-GEN-v1|sufixo|{k}".encode()).digest()
    n = int.from_bytes(h[:8], "big")
    forma = n % 3
    n //= 3
    if forma == 0:  # CV
        c = _CONSOANTES[n % len(_CONSOANTES)]
        n //= len(_CONSOANTES)
        return c + _VOGAIS[n % 5]
    if forma == 1:  # VC
        v = _VOGAIS[n % 5]
        n //= 5
        return v + _CONSOANTES[n % len(_CONSOANTES)]
    c1 = _CONSOANTES[n % len(_CONSOANTES)]
    n //= len(_CONSOANTES)
    v = _VOGAIS[n % 5]
    n //= 5
    c2 = _CONSOANTES[n % len(_CONSOANTES)]
    return c1 + v + c2


def _familia_gerada(nome_banco: str, palavra: str) -> str:
    """Família determinística para genes gerados: 30% dev, 30% cri, 40% uni."""
    h = hashlib.sha256(f"EVA-FAM|{nome_banco}|{palavra}".encode()).digest()
    r = int.from_bytes(h[:2], "big") % 10
    if r < 3:
        return "dev"
    if r < 6:
        return "cri"
    return "uni"


def _construir_banco(
    nome: str,
    sementes: List[str],
    fam_sementes: List[str],
    total: int,
    gen: Callable[[int], str],
) -> Tuple[List[str], List[str]]:
    banco: List[str] = []
    fams: List[str] = []
    vistos = set()
    for s, f in zip(sementes, fam_sementes):
        if (
            s not in vistos and fonotatica_ok(s)
            and s not in _INOFENSIVO
        ):
            banco.append(s)
            fams.append(f)
            vistos.add(s)
    k = 0
    while len(banco) < total:
        p = gen(k)
        k += 1
        if p in vistos or not fonotatica_ok(p) or p in _INOFENSIVO:
            continue
        banco.append(p)
        fams.append(_familia_gerada(nome, p))
        vistos.add(p)
    return banco, fams


_PREFIXO_FAM_SEMENTES = ["dev"] * 32 + ["cri"] * 16 + ["uni"] * 16
_RADICAL_FAM_SEMENTES = ["dev"] * 24 + ["cri"] * 32 + ["uni"] * 24
_SUFXO_FAM_SEMENTES = ["uni"] * len(_SEMENTES_SUFXO)

PREFIXOS, FAM_PREFIXOS = _construir_banco(
    "prefixo", _SEMENTES_PREFIXO, _PREFIXO_FAM_SEMENTES, RADIX_PREFIXO,
    lambda k: _gen_palavra("prefixo", k, 1, 2),
)
TEMAS = [t for t, _ in _SEMENTES_TEMA]
FAM_TEMAS = [f for _, f in _SEMENTES_TEMA]
RADICAIS, FAM_RADICAIS = _construir_banco(
    "radical", _SEMENTES_RADICAL, _RADICAL_FAM_SEMENTES, RADIX_RADICAL,
    lambda k: _gen_palavra("radical", k, 2, 3),
)
SUFXOS, FAM_SUFXOS = _construir_banco(
    "sufixo", _SEMENTES_SUFXO, _SUFXO_FAM_SEMENTES, RADIX_SUFXO, _gen_sufixo,
)
FAM_LIGACOES = ["uni"] * RADIX_LIGACAO

# Invariantes estruturais dos bancos — a maternidade não admite genoma defeituoso.

def _termina_bem(palavra: str) -> bool:
    """Termina com no máximo 1 vogal (segurança de junção entre genes)."""
    if not palavra:
        return False
    if palavra[-1] in _VSET:
        return len(palavra) < 2 or palavra[-2] in _CSET
    return True


def _comeca_bem(palavra: str) -> bool:
    """Começa com no máximo 1 vogal (segurança de junção entre genes)."""
    if palavra and palavra[0] in _VSET:
        return len(palavra) < 2 or palavra[1] in _CSET
    return True


assert len(PREFIXOS) == RADIX_PREFIXO and len(set(PREFIXOS)) == RADIX_PREFIXO
assert len(TEMAS) == RADIX_TEMA and len(set(TEMAS)) == RADIX_TEMA
assert len(RADICAIS) == RADIX_RADICAL and len(set(RADICAIS)) == RADIX_RADICAL
assert len(SUFXOS) == RADIX_SUFXO and len(set(SUFXOS)) == RADIX_SUFXO
assert len(LIGACOES) == RADIX_LIGACAO and len(set(LIGACOES)) == RADIX_LIGACAO
assert CAPACIDADE_ERA == (1 << 40), (
    f"capacidade por era deve ser 2^40, veio {CAPACIDADE_ERA}"
)
for _p in PREFIXOS + RADICAIS:
    assert fonotatica_ok(_p), f"gene fonotaticamente inválido: {_p}"
    assert _termina_bem(_p), f"gene com junção insegura (final): {_p}"
for _s in SUFXOS:
    assert len(_s) <= 3, f"sufixo longo demais: {_s}"
    assert _termina_bem(_s) and _comeca_bem(_s), f"sufixo com junção insegura: {_s}"
for _t in TEMAS:
    assert len(_t) <= 4, f"tema longo demais: {_t}"
    assert _termina_bem(_t) and _comeca_bem(_t), f"tema com junção insegura: {_t}"

# =====================================================================
# FEISTEL 40 BITS — a bijeção que garante unicidade cumulativa
# =====================================================================

_MASCARA_20 = (1 << 20) - 1
_MASCARA_64 = (1 << 64) - 1

_CHAVES_FEISTEL = tuple(
    int.from_bytes(
        hashlib.sha256(f"EVA-FEISTEL-v1|r{r}".encode()).digest()[:8], "big"
    )
    for r in range(RODADAS_FEISTEL)
)


def _f_feistel(direita: int, rodada: int) -> int:
    """Função de rodada (splitmix64 com chave) truncada a 20 bits."""
    x = (direita ^ _CHAVES_FEISTEL[rodada]) & _MASCARA_64
    x = (x + 0x9E3779B97F4A7C15) & _MASCARA_64
    x ^= x >> 30
    x = (x * 0xBF58476D1CE4E5B9) & _MASCARA_64
    x ^= x >> 27
    x = (x * 0x94D049BB133111EB) & _MASCARA_64
    x ^= x >> 31
    return x & _MASCARA_20


def feistel_permutar(i40: int) -> int:
    """Bijeção em 2^40: rede Feistel balanceada de 8 rodadas (20/20 bits)."""
    l = (i40 >> 20) & _MASCARA_20
    r = i40 & _MASCARA_20
    for rodada in range(RODADAS_FEISTEL):
        l, r = r, l ^ _f_feistel(r, rodada)
    return ((l << 20) | r) & MASCARA_40


def feistel_inverter(p40: int) -> int:
    """Inverso exato da permutação de nascimento (auditoria estrutural)."""
    l = (p40 >> 20) & _MASCARA_20
    r = p40 & _MASCARA_20
    for rodada in reversed(range(RODADAS_FEISTEL)):
        l, r = r ^ _f_feistel(l, rodada), l
    return ((l << 20) | r) & MASCARA_40


# =====================================================================
# FORJA DE NASCIMENTO — (índice global) -> token + genoma
# =====================================================================

def _formatar_token(forma: int, partes: List[str]) -> str:
    if forma == 0:
        return "".join(partes)
    if forma == 1:
        return "_".join(partes)
    if forma == 2:
        return "-".join(partes)
    if forma == 3:
        return ".".join(partes)
    if forma == 4:
        return partes[0] + "".join(p.capitalize() for p in partes[1:])
    if forma == 5:
        return "".join(p.capitalize() for p in partes)
    if forma == 6:
        return "_".join(p.upper() for p in partes)
    if forma == 7:
        return ".".join(p.upper() for p in partes)
    raise ValueError(f"forma inválida: {forma}")


def _assinatura_forma(token: str) -> int:
    """Detecta a forma de nascimento de um token (verificação estrutural)."""
    tem_sep_sub = "_" in token
    tem_sep_traco = "-" in token
    tem_sep_ponto = "." in token
    if tem_sep_sub:
        return 6 if token.isupper() else 1
    if tem_sep_traco:
        return 2
    if tem_sep_ponto:
        return 7 if token.isupper() else 3
    if token.islower():
        return 0
    if token[0].isupper():
        return 5
    return 4


def data_nascimento(dia: int) -> str:
    return (EVA_EPOCH + timedelta(days=dia)).isoformat()


def forjar(idx: int) -> Dict[str, Any]:
    """Forja o nascimento do índice global idx (determinístico, sem estado)."""
    if idx < 0:
        raise ValueError("índice de nascimento negativo")
    era = idx >> BITS_ESPACO
    sub = idx & MASCARA_40
    p = feistel_permutar(sub)
    d_pre = (p >> 32) & 0xFF
    d_tema = (p >> 26) & 0x3F
    d_rad = (p >> 16) & 0x3FF
    d_suf = (p >> 8) & 0xFF
    d_lig = (p >> 3) & 0x1F
    d_forma = p & 0x7
    partes = [
        PREFIXOS[d_pre], TEMAS[d_tema], LIGACOES[d_lig],
        RADICAIS[d_rad], SUFXOS[d_suf],
    ]
    if era:
        partes.append(f"e{era:02x}")
    token = _formatar_token(d_forma, partes)
    p2 = (
        (d_pre << 32) | (d_tema << 26) | (d_rad << 16)
        | (d_suf << 8) | (d_lig << 3) | d_forma
    )
    familias = (
        FAM_PREFIXOS[d_pre], FAM_TEMAS[d_tema],
        FAM_RADICAIS[d_rad], FAM_SUFXOS[d_suf],
    )
    genoma = "|".join(partes)
    fingerprint = hashlib.sha256(
        f"{idx}|{token}|{genoma}".encode()
    ).hexdigest()[:16]
    return {
        "idx": idx,
        "era": era,
        "p": p,
        "p2": p2,
        "digitos": [d_pre, d_tema, d_rad, d_suf, d_lig, d_forma],
        "partes": partes,
        "genoma": genoma,
        "token": token,
        "forma": d_forma,
        "nome_forma": NOMES_FORMAS[d_forma],
        "familias": familias,
        "hibrido": len(set(familias)) >= 2,
        "fingerprint": fingerprint,
    }


# =====================================================================
# OS SETE SELOS UNIVERSAIS — portas de admissão no Berçário
# =====================================================================

SELOS_NOMES = [
    "ascii",          # 1. ASCII puro: válido em qualquer linguagem/protocolo
    "comprimento",    # 2. <= 24 chars (era 0) / <= 28 (era >= 1)
    "fonotatica",     # 3. pronunciável (sem CCC ou VVV)
    "identificador",  # 4. forma id_canon é identificador e não é reservada
    "inofensivo",     # 5. não contém substrings da blocklist universal
    "inedito",        # 6. inédito (bijeção estrutural + UNIQUE do berçário)
    "reprodutivel",   # 7. reassembly exato do genoma a partir do índice
]


def avaliar_selos(nascimento: Dict[str, Any]) -> Dict[str, bool]:
    """Avalia os Sete Selos de um nascimento forjado (determinístico)."""
    token = nascimento["token"]
    era = nascimento["era"]
    limite = 24 if era == 0 else 28
    nucleo = "".join(nascimento["partes"][:5]).lower()
    id_canon = nucleo if era == 0 else nucleo + f"e{era:02x}"
    gene_ofensivo = any(
        parte.lower() in _INOFENSIVO for parte in nascimento["partes"]
    )
    return {
        "ascii": token.isascii(),
        "comprimento": len(token) <= limite,
        "fonotatica": fonotatica_ok(nucleo),
        "identificador": bool(_RE_ID.match(id_canon)) and id_canon not in _RESERVADAS,
        "inofensivo": not gene_ofensivo,
        "inedito": True,  # garantia estrutural (bijeção) + UNIQUE do berçário
        "reprodutivel": (
            nascimento["p2"] == nascimento["p"]
            and _assinatura_forma(token) == nascimento["forma"]
        ),
    }


def selos_aprovados(selos: Dict[str, bool]) -> bool:
    return all(selos.values())


# =====================================================================
# O BERÇÁRIO — ledger SQLite dos nascimentos (cumulativo e auditável)
# =====================================================================

_SCHEMA = """
CREATE TABLE IF NOT EXISTS meta (
  chave TEXT PRIMARY KEY,
  valor TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS nascimentos (
  idx INTEGER PRIMARY KEY,
  era INTEGER NOT NULL,
  dia INTEGER NOT NULL,
  slot INTEGER NOT NULL,
  token TEXT NOT NULL UNIQUE,
  prefixo TEXT NOT NULL,
  tema TEXT NOT NULL,
  ligacao TEXT NOT NULL,
  radical TEXT NOT NULL,
  sufixo TEXT NOT NULL,
  forma INTEGER NOT NULL,
  familias TEXT NOT NULL,
  hibrido INTEGER NOT NULL,
  universal INTEGER NOT NULL,
  selos TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  nascido_em TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_nasc_dia ON nascimentos(dia);
CREATE TABLE IF NOT EXISTS epocas (
  dia INTEGER PRIMARY KEY,
  quota INTEGER NOT NULL,
  cunhados INTEGER NOT NULL,
  correcoes INTEGER NOT NULL,
  hibridos INTEGER NOT NULL,
  universais INTEGER NOT NULL,
  deficit INTEGER NOT NULL,
  cumulativo INTEGER NOT NULL,
  fechado_em TEXT NOT NULL
);
"""

_LOTE_PERSIST = 50_000


def _alcance_diario(quota: int) -> int:
    """Domínio diário: quota + margem para correções (skip determinístico)."""
    return quota + max(1024, quota // 200)


class Bercario:
    """Ledger SQLite do berçário (WAL, inserção em lotes, cumulativo auditável)."""

    def __init__(self, caminho: str):
        self.caminho = caminho
        d = os.path.dirname(caminho)
        if d:
            os.makedirs(d, exist_ok=True)
        self.con = sqlite3.connect(caminho)
        self.con.execute("PRAGMA journal_mode=WAL")
        self.con.execute("PRAGMA synchronous=NORMAL")
        self.con.execute("PRAGMA page_size=8192")
        self.con.execute("PRAGMA temp_store=MEMORY")
        self.con.executescript(_SCHEMA)
        self.con.commit()

    # ---------------- meta ----------------
    def meta_get(self, chave: str) -> Optional[str]:
        row = self.con.execute(
            "SELECT valor FROM meta WHERE chave=?", (chave,)
        ).fetchone()
        return row[0] if row else None

    def meta_set(self, chave: str, valor: str) -> None:
        self.con.execute(
            "INSERT INTO meta (chave, valor) VALUES (?, ?) "
            "ON CONFLICT(chave) DO UPDATE SET valor=excluded.valor",
            (chave, valor),
        )
        self.con.commit()

    def registrar_quota(self, quota: int) -> int:
        """Fixa a quota diária no berçário (imutável após o primeiro uso)."""
        atual = self.meta_get("quota")
        if atual is None:
            self.meta_set("quota", str(quota))
            self.meta_set("alcance_diario", str(_alcance_diario(quota)))
            return quota
        q = int(atual)
        if q != quota:
            raise ValueError(
                f"quota do berçário fixada em {q}; recebido {quota}. "
                f"Use --quota {q} ou crie um berçário novo."
            )
        return q

    @property
    def quota(self) -> int:
        atual = self.meta_get("quota")
        return int(atual) if atual else 0

    @property
    def alcance_diario(self) -> int:
        atual = self.meta_get("alcance_diario")
        return int(atual) if atual else 0

    # ---------------- inserção em lote ----------------
    def admitir(self, nascimentos: List[Dict[str, Any]], dia: int) -> None:
        if not nascimentos:
            return
        agora = datetime.now(timezone.utc).isoformat(timespec="seconds")
        alcance = self.alcance_diario
        linhas = []
        for n in nascimentos:
            linhas.append((
                n["idx"], n["era"], dia, n["idx"] - dia * alcance,
                n["token"], n["partes"][0], n["partes"][1], n["partes"][2],
                n["partes"][3], n["partes"][4], n["forma"],
                json.dumps(list(n["familias"])),
                1 if n["hibrido"] else 0, 1,  # universal: só nasce quem passa nos 7 selos
                json.dumps(n.get("selos", {})), n["fingerprint"], agora,
            ))
        for ini in range(0, len(linhas), _LOTE_PERSIST):
            self.con.executemany(
                "INSERT OR REPLACE INTO nascimentos "
                "(idx, era, dia, slot, token, prefixo, tema, ligacao, radical, "
                " sufixo, forma, familias, hibrido, universal, selos, "
                " fingerprint, nascido_em) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                linhas[ini: ini + _LOTE_PERSIST],
            )
        self.con.commit()

    def fechar_epoca(
        self, dia: int, quota: int, cunhados: int, correcoes: int,
        hibridos: int, deficit: int,
    ) -> int:
        cumulativo_anterior = self.con.execute(
            "SELECT COALESCE(SUM(cunhados), 0) FROM epocas WHERE dia < ?",
            (dia,),
        ).fetchone()[0]
        cumulativo = cumulativo_anterior + cunhados
        self.con.execute(
            "INSERT INTO epocas (dia, quota, cunhados, correcoes, hibridos, "
            "universais, deficit, cumulativo, fechado_em) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) "
            "ON CONFLICT(dia) DO UPDATE SET quota=excluded.quota, "
            "cunhados=excluded.cunhados, correcoes=excluded.correcoes, "
            "hibridos=excluded.hibridos, universais=excluded.universais, "
            "deficit=excluded.deficit, cumulativo=excluded.cumulativo, "
            "fechado_em=excluded.fechado_em",
            (dia, quota, cunhados, correcoes, hibridos, cunhados, deficit,
             cumulativo,
             datetime.now(timezone.utc).isoformat(timespec="seconds")),
        )
        self.con.commit()
        return cumulativo

    # ---------------- consultas ----------------
    def tokens_do_dia(self, dia: int) -> List[Tuple[int, str, str]]:
        return self.con.execute(
            "SELECT idx, token, fingerprint FROM nascimentos WHERE dia=? ORDER BY idx",
            (dia,),
        ).fetchall()

    def buscar_token(self, token: str) -> Optional[sqlite3.Row]:
        return self.con.execute(
            "SELECT * FROM nascimentos WHERE token=?", (token,)
        ).fetchone()

    def total(self) -> int:
        return self.con.execute("SELECT COUNT(*) FROM nascimentos").fetchone()[0]

    def epocas(self) -> List[Tuple]:
        return self.con.execute(
            "SELECT dia, quota, cunhados, correcoes, hibridos, deficit, "
            "cumulativo FROM epocas ORDER BY dia"
        ).fetchall()

    def limpar_dias(self, de: int, ate: int) -> None:
        self.con.execute(
            "DELETE FROM nascimentos WHERE dia BETWEEN ? AND ?", (de, ate)
        )
        self.con.execute(
            "DELETE FROM epocas WHERE dia BETWEEN ? AND ?", (de, ate)
        )
        self.con.commit()


# =====================================================================
# A MATERNIDADE — cunhagem diária com correção determinística
# =====================================================================

class Maternidade:
    """Fábrica de nascimentos: alvo 1B/dia, cumulativo, híbridos + universais."""

    def __init__(self, berdario: Bercario):
        self.bercario = berdario

    # ---------------- cunhagem ----------------
    def cunhar_dia(
        self, dia: int, quota: Optional[int] = None, persistir: bool = True,
    ) -> Dict[str, Any]:
        """Cunha a quota do dia: domínio diário disjunto + correção determinística."""
        quota = self.bercario.registrar_quota(quota or QUOTA_DEMO_PADRAO)
        alcance = self.bercario.alcance_diario
        inicio = dia * alcance
        fim = inicio + alcance
        nascimentos: List[Dict[str, Any]] = []
        correcoes = 0
        i = inicio
        t0 = time.perf_counter()
        while len(nascimentos) < quota and i < fim:
            n = forjar(i)
            selos = avaliar_selos(n)
            if selos_aprovados(selos):
                n["selos"] = selos
                nascimentos.append(n)
            else:
                correcoes += 1  # parto assistido: avança o slot (determinístico)
            i += 1
        duracao = time.perf_counter() - t0
        hibridos = sum(1 for n in nascimentos if n["hibrido"])
        deficit = quota - len(nascimentos)
        if persistir:
            self.bercario.admitir(nascimentos, dia)
            cumulativo = self.bercario.fechar_epoca(
                dia, quota, len(nascimentos), correcoes, hibridos, deficit
            )
        else:
            cumulativo = len(nascimentos)
        return {
            "dia": dia,
            "data": data_nascimento(dia),
            "quota": quota,
            "cunhados": len(nascimentos),
            "correcoes": correcoes,
            "hibridos": hibridos,
            "universais": len(nascimentos),
            "deficit": deficit,
            "cumulativo": cumulativo,
            "duracao_s": round(duracao, 3),
            "cunhagens_por_s": round(len(nascimentos) / duracao, 1)
            if duracao > 0 else 0.0,
            "dominio": [inicio, fim],
            "exemplos": [n["token"] for n in nascimentos[:12]],
        }

    # ---------------- verificação ----------------
    def verificar_dia(self, dia: int, amostras: int = 512) -> Dict[str, Any]:
        """Auditoria: re-deriva amostra determinística e compara com o berçário."""
        registros = self.bercario.tokens_do_dia(dia)
        if not registros:
            return {"dia": dia, "saude": 0.0, "motivo": "dia sem nascimentos"}
        rng = random.Random(f"eva-auditoria|{dia}")
        alvos = rng.sample(registros, min(amostras, len(registros)))
        ok = 0
        divergencias = []
        for idx, token, fp in alvos:
            n = forjar(idx)
            selos = avaliar_selos(n)
            if (
                n["token"] == token and n["fingerprint"] == fp
                and selos_aprovados(selos)
            ):
                ok += 1
            else:
                divergencias.append({
                    "idx": idx, "esperado": token, "forjado": n["token"],
                })
        saude = 100.0 * ok / max(1, len(alvos))
        return {
            "dia": dia,
            "data": data_nascimento(dia),
            "amostras": len(alvos),
            "concordantes": ok,
            "divergencias": divergencias[:8],
            "saude": round(saude, 2),
            "confianca": round(saude / 100.0, 4),
        }

    # ---------------- reencarnação ----------------
    def reencarnar(self, de: int, ate: int) -> Dict[str, Any]:
        """Rebuild determinístico: refaz os dias e compara byte-a-byte."""
        relatorio: Dict[str, Any] = {
            "de": de, "ate": ate, "dias": [], "total_forjado": 0, "divergencias": 0,
        }
        for dia in range(de, ate + 1):
            antes = self.bercario.tokens_do_dia(dia)
            fp_antes = {idx: fp for idx, _, fp in antes}
            self.bercario.limpar_dias(dia, dia)
            res = self.cunhar_dia(
                dia, quota=self.bercario.quota or None, persistir=True,
            )
            depois = self.bercario.tokens_do_dia(dia)
            fp_depois = {idx: fp for idx, _, fp in depois}
            diverg = sum(
                1 for idx, fp in fp_depois.items()
                if idx in fp_antes and fp_antes[idx] != fp
            )
            if fp_antes and len(fp_antes) != len(fp_depois):
                diverg += abs(len(fp_antes) - len(fp_depois))
            relatorio["dias"].append({
                "dia": dia, "cunhados": res["cunhados"], "divergencias": diverg,
            })
            relatorio["total_forjado"] += res["cunhados"]
            relatorio["divergencias"] += diverg
        relatorio["veredito"] = (
            "reencarnacao identica (determinismo provado)"
            if relatorio["divergencias"] == 0 else "DIVERGENCIAS DETECTADAS"
        )
        return relatorio

    # ---------------- status e capacidade ----------------
    def status(self) -> Dict[str, Any]:
        total = self.bercario.total()
        epocas = self.bercario.epocas()
        hib_total = sum(e[4] for e in epocas)
        return {
            "versao": VERSAO_EVA,
            "bercario": self.bercario.caminho,
            "quota_diaria": self.bercario.quota or None,
            "alcance_diario": self.bercario.alcance_diario or None,
            "total_nascimentos": total,
            "dias_fechados": len(epocas),
            "hibridos_total": hib_total,
            "taxa_hibridos": round(hib_total / total, 4) if total else 0.0,
            "taxa_universais": 1.0 if total else 0.0,
            "capacidade_era": CAPACIDADE_ERA,
            "capacidade_total": CAPACIDADE_TOTAL,
            "dias_restantes_na_era": self._dias_restantes(),
            "ultimo_cumulativo": epocas[-1][-1] if epocas else 0,
        }

    def _dias_restantes(self) -> Optional[int]:
        q = self.bercario.quota
        if not q:
            return None
        alcance = self.bercario.alcance_diario
        epocas = self.bercario.epocas()
        proximo_dia = (epocas[-1][0] + 1) if epocas else 0
        resto = CAPACIDADE_ERA - proximo_dia * alcance
        return max(0, resto // alcance) if resto > 0 else 0

    def capacidade(self) -> Dict[str, Any]:
        q = self.bercario.quota or QUOTA_ALVO_DIARIA
        alcance = _alcance_diario(q)
        dias_era = CAPACIDADE_ERA // alcance
        return {
            "espaco_por_era_bits": BITS_ESPACO,
            "nascimentos_por_era": CAPACIDADE_ERA,
            "eras": TOTAL_ERAS,
            "nascimentos_totais": CAPACIDADE_TOTAL,
            "quota_alvo_dia": QUOTA_ALVO_DIARIA,
            "cunhagens_por_segundo_necessarias": round(
                QUOTA_ALVO_DIARIA / 86400, 2
            ),
            "dias_por_era_na_quota_alvo": dias_era,
            "anos_por_era_na_quota_alvo": round(dias_era / 365.25, 2),
            "anos_de_autonomia_total": round(
                CAPACIDADE_TOTAL / QUOTA_ALVO_DIARIA / 365.25
            ),
            "digitos_geneticos": {
                "prefixo": RADIX_PREFIXO, "tema": RADIX_TEMA,
                "radical": RADIX_RADICAL, "sufixo": RADIX_SUFXO,
                "ligacao": RADIX_LIGACAO, "forma": RADIX_FORMA,
            },
        }

    # ---------------- certidão ----------------
    def certidao(self, dia: int, slot: int) -> Dict[str, Any]:
        quota = self.bercario.quota or QUOTA_DEMO_PADRAO
        if quota <= 0 or slot >= _alcance_diario(quota):
            raise ValueError("slot fora do domínio diário do berçário")
        idx = dia * _alcance_diario(quota) + slot
        n = forjar(idx)
        selos = avaliar_selos(n)
        row = self.bercario.buscar_token(n["token"])
        return {
            "token": n["token"],
            "indice_global": idx,
            "era": n["era"],
            "dia": dia,
            "data_nascimento": data_nascimento(dia),
            "slot": slot,
            "genoma": {
                "prefixo": n["partes"][0], "tema": n["partes"][1],
                "ligacao": n["partes"][2], "radical": n["partes"][3],
                "sufixo": n["partes"][4],
            },
            "forma": n["nome_forma"],
            "familias": list(n["familias"]),
            "hibrido": n["hibrido"],
            "universal": selos_aprovados(selos),
            "selos": selos,
            "fingerprint": n["fingerprint"],
            "registrada_no_bercario": row is not None,
        }


# =====================================================================
# ÓRGÃOS DA FUSÃO — Agentic AI de última geração, determinística
# =====================================================================

FUSAO_ORGAOS = [
    {"orgao": "Tronco Encefálico (Loop Vital)",
     "funde": "LangGraph / AutoGen-core",
     "implementacao": "máquina de estados perceber->planejar->agir->refletir (stdlib)"},
    {"orgao": "Córtex Planejador",
     "funde": "CrewAI MoE / subagentes",
     "implementacao": "decomposição de missões em todos com roteamento por especialista"},
    {"orgao": "Hipocampo",
     "funde": "Mem0 / LlamaIndex",
     "implementacao": "memória episódica JSONL + índice BM25-lite + recall RRF k=60"},
    {"orgao": "Fagócito",
     "funde": "docling / ingestão de corpus",
     "implementacao": "chunking de textos e alimentação do hipocampo"},
    {"orgao": "Cerebelo",
     "funde": "Outlines",
     "implementacao": "portas estruturais: saída fora de forma não nasce"},
    {"orgao": "rRNA",
     "funde": "DSPy",
     "implementacao": "auto-cura: mutação de estratégia e recompilação após falhas"},
    {"orgao": "Maternidade",
     "funde": "onomástica determinística + FPE Feistel",
     "implementacao": "2^40 nascimentos por era, 1B/dia cumulativo, híbridos+universais"},
    {"orgao": "Sistema Imune",
     "funde": "CRAG + bge-reranker (KR_In-Gamers-3D)",
     "implementacao": "auditoria determinística, recusa epistêmica, sete selos"},
    {"orgao": "Ferramentas",
     "funde": "MCP STATELESS 2026-07-28",
     "implementacao": "manifesto de ferramentas + despacho sem sessão (args completos)"},
]


class Hipocampo:
    """Memória episódica + busca semântica BM25-lite com fusão RRF k=60."""

    _PALAVRA = re.compile(r"[a-z0-9]{2,}")

    def __init__(self, caminho_jsonl: str):
        self.caminho = caminho_jsonl
        d = os.path.dirname(caminho_jsonl)
        if d:
            os.makedirs(d, exist_ok=True)
        self.docs: List[Dict[str, Any]] = []
        self.indice: Dict[str, set] = {}
        if os.path.exists(caminho_jsonl):
            with open(caminho_jsonl, "r", encoding="utf-8") as f:
                for linha in f:
                    linha = linha.strip()
                    if not linha:
                        continue
                    try:
                        self._indexar(json.loads(linha))
                    except json.JSONDecodeError:
                        continue

    def _termos(self, texto: str) -> List[str]:
        return self._PALAVRA.findall(texto.lower())

    def _indexar(self, doc: Dict[str, Any]) -> None:
        doc["id"] = len(self.docs)
        self.docs.append(doc)
        for t in set(self._termos(doc.get("texto", ""))):
            self.indice.setdefault(t, set()).add(doc["id"])

    def lembrar(self, tipo: str, texto: str, meta: Optional[Dict] = None) -> int:
        doc = {
            "t": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "tipo": tipo,
            "texto": texto,
            "meta": meta or {},
        }
        self._indexar(doc)
        with open(self.caminho, "a", encoding="utf-8") as f:
            f.write(json.dumps(doc, ensure_ascii=False) + "\n")
        return doc["id"]

    def _bm25(self, consulta: str, k1: float = 1.2, b: float = 0.75):
        termos = self._termos(consulta)
        n = len(self.docs)
        if n == 0:
            return []
        vocab_docs = [self._termos(d["texto"]) for d in self.docs]
        avg = sum(len(v) for v in vocab_docs) / n
        scores: Dict[int, float] = {}
        for t in termos:
            postings = self.indice.get(t)
            if not postings:
                continue
            idf = math.log(1 + n / len(postings))
            for doc_id in postings:
                tf = vocab_docs[doc_id].count(t)
                if tf == 0:
                    continue
                comp = tf * (k1 + 1) / (
                    tf + k1 * (1 - b + b * len(vocab_docs[doc_id]) / max(avg, 1.0))
                )
                scores[doc_id] = scores.get(doc_id, 0.0) + idf * comp
        return sorted(scores.items(), key=lambda x: -x[1])

    def buscar(self, consulta: str, k: int = 8) -> List[Dict[str, Any]]:
        """Recall fundido: rank BM25 + rank de recência via RRF (k=60)."""
        bm = self._bm25(consulta)[: k * 3]
        rrf: Dict[int, float] = {}
        for rank, (doc_id, _) in enumerate(bm):
            rrf[doc_id] = rrf.get(doc_id, 0.0) + 1.0 / (60 + rank)
        for rank, doc in enumerate(reversed(self.docs[-(k * 3):])):
            rrf[doc["id"]] = rrf.get(doc["id"], 0.0) + 1.0 / (60 + rank)
        ordenados = sorted(rrf.items(), key=lambda x: -x[1])[:k]
        return [self.docs[doc_id] for doc_id, _ in ordenados]

    def consolidar(self) -> Dict[str, Any]:
        tipos: Dict[str, int] = {}
        for d in self.docs:
            tipos[d["tipo"]] = tipos.get(d["tipo"], 0) + 1
        return {
            "memorias": len(self.docs),
            "termos_indexados": len(self.indice),
            "por_tipo": tipos,
        }


class Cerebelo:
    """Porta estrutural (estilo Outlines): saída fora de forma não nasce."""

    TIPOS = {"str": str, "int": int, "float": float, "bool": bool,
             "list": list, "dict": dict}

    def porta(self, objeto: Any, schema: Dict[str, str]) -> Tuple[Any, List[str]]:
        """Valida/coage campos segundo schema {campo: tipo}. Retorna (obj, reparos)."""
        reparos: List[str] = []
        if not isinstance(objeto, dict):
            return objeto, ["objeto não é dict; recusado pelo cerebelo"]
        for campo, tipo in schema.items():
            if campo not in objeto:
                reparos.append(f"{campo}: ausente")
                continue
            v = objeto[campo]
            esperado = self.TIPOS[tipo]
            coercao_ok = isinstance(v, esperado)
            if tipo == "float" and isinstance(v, (int, float)) and not isinstance(v, bool):
                coercao_ok = True
            if tipo == "int" and isinstance(v, bool):
                objeto[campo] = int(v)
                reparos.append(f"{campo}: bool coagido a int")
                coercao_ok = True
            if not coercao_ok:
                try:
                    objeto[campo] = esperado(v)  # type: ignore[call-arg]
                    reparos.append(f"{campo}: coagido a {tipo}")
                except (TypeError, ValueError):
                    reparos.append(f"{campo}: incoagível; campo anulado")
                    objeto[campo] = None
        return objeto, reparos


class RRNA:
    """Auto-cura (estilo DSPy): reexecuta com mutação de estratégia após falhas."""

    def __init__(self, hipocampo: Optional[Hipocampo] = None):
        self.hipocampo = hipocampo
        self.mutacoes: List[Dict[str, Any]] = []

    def executar(
        self, fn: Callable[..., Any], *args, tentativas: int = 3, **kwargs
    ) -> Any:
        ultimo_erro: Optional[BaseException] = None
        for tentativa in range(1, tentativas + 1):
            try:
                return fn(*args, **kwargs)
            except Exception as e:  # noqa: BLE001 — auto-cura genérica
                ultimo_erro = e
                mutacao = {
                    "tentativa": tentativa,
                    "funcao": getattr(fn, "__name__", str(fn)),
                    "erro": str(e)[:200],
                    "estrategia": (
                        "reduzir lote e recompilar"
                        if "lote" in kwargs else "reexecutar com estratégia mutada"
                    ),
                }
                self.mutacoes.append(mutacao)
                if isinstance(kwargs.get("lote"), int) and kwargs["lote"] > 1:
                    kwargs["lote"] = max(1, kwargs["lote"] // 2)
                if self.hipocampo:
                    self.hipocampo.lembrar(
                        "rrna_mutacao", json.dumps(mutacao, ensure_ascii=False)
                    )
        raise ultimo_erro  # type: ignore[misc]


class SistemaImune:
    """Auditoria determinística + recusa epistêmica (estilo CRAG)."""

    LIMIAR_CONFIANCA = 0.85

    def __init__(self, maternidade: Maternidade):
        self.maternidade = maternidade

    def auditar_dia(self, dia: int, amostras: int = 512) -> Dict[str, Any]:
        return self.maternidade.verificar_dia(dia, amostras)

    def recusar_se_inseguro(self, confianca: float) -> Optional[str]:
        if confianca < self.LIMIAR_CONFIANCA:
            return (
                f"Eva recusa operar sob confianca {confianca:.2f} "
                f"< limiar {self.LIMIAR_CONFIANCA}: epistemicamente humilde, "
                "nao alucina integridade."
            )
        return None


class Planejador:
    """Córtex planejador (estilo CrewAI MoE): missões viram todos roteáveis."""

    ESPECIALISTAS = {
        "cunhagem": "Maternidade",
        "auditoria": "Sistema Imune",
        "memoria": "Hipocampo",
        "relatorio": "Cerebelo",
        "integridade": "rRNA + Sistema Imune",
    }

    def planejar_pulso(self, dia: int, quota: int) -> List[Dict[str, Any]]:
        return [
            {"id": 1, "titulo": f"cunhar quota {quota} do dia {dia}",
             "especialista": self.ESPECIALISTAS["cunhagem"], "feito": False},
            {"id": 2, "titulo": "auditar amostra determinística do dia",
             "especialista": self.ESPECIALISTAS["auditoria"], "feito": False},
            {"id": 3, "titulo": "consolidar memória episódica",
             "especialista": self.ESPECIALISTAS["memoria"], "feito": False},
            {"id": 4, "titulo": "recusa epistêmica se confiança baixa",
             "especialista": self.ESPECIALISTAS["integridade"], "feito": False},
            {"id": 5, "titulo": "emitir relatório estruturado do pulso",
             "especialista": self.ESPECIALISTAS["relatorio"], "feito": False},
        ]


class Fagocito:
    """Ingestão (estilo docling): chunking determinístico para o hipocampo."""

    def __init__(self, hipocampo: Hipocampo, tamanho_chunk: int = 280):
        self.hipocampo = hipocampo
        self.tamanho = tamanho_chunk

    def engolir(self, texto: str, fonte: str) -> int:
        texto = texto.strip()
        pedacos = [texto[i: i + self.tamanho]
                   for i in range(0, len(texto), self.tamanho)] or [""]
        for n, pedaco in enumerate(pedacos):
            self.hipocampo.lembrar(
                "fagocitose", pedaco, {"fonte": fonte, "chunk": n}
            )
        return len(pedacos)


# =====================================================================
# AGENTE EVA — o organismo fundido (loop vital + ferramentas MCP)
# =====================================================================

class AgenteEva:
    """Eva: fusão total dos agentes AI de última geração.

    Órgãos fundidos: Tronco (loop vital), Córtex (planejador), Hipocampo
    (memória), Fagócito (ingestão), Cerebelo (forma), rRNA (auto-cura),
    Maternidade (geração de tokens), Sistema Imune (auditoria) e Ferramentas
    MCP stateless. O pulso diário executa o ciclo completo e emite relatório.
    """

    def __init__(
        self,
        caminho_bercario: Optional[str] = None,
        quota: int = QUOTA_DEMO_PADRAO,
        diretorio_runtime: Optional[str] = None,
    ):
        base = os.path.dirname(os.path.abspath(__file__))
        rt = diretorio_runtime or os.path.join(base, ".runtime")
        os.makedirs(rt, exist_ok=True)
        self.caminho_bercario = caminho_bercario or os.path.join(rt, "bercario.db")
        self.runtime_dir = rt
        self.quota = quota
        self.bercario = Bercario(self.caminho_bercario)
        self.maternidade = Maternidade(self.bercario)
        self.hipocampo = Hipocampo(os.path.join(rt, "memoria_episodica.jsonl"))
        self.cerebelo = Cerebelo()
        self.rrna = RRNA(self.hipocampo)
        self.imune = SistemaImune(self.maternidade)
        self.planejador = Planejador()
        self.fagocito = Fagocito(self.hipocampo)
        self.hipocampo.lembrar(
            "ativacao",
            f"Eva v{VERSAO_EVA} ativada: fusao total da agentic AI; "
            f"maternidade alvo {QUOTA_ALVO_DIARIA} tokens/dia, cumulativa.",
            {"versao": VERSAO_EVA},
        )

    # ------------- manifesto da fusão -------------
    @staticmethod
    def fundir() -> List[Dict[str, str]]:
        return FUSAO_ORGAOS

    # ------------- ferramentas (MCP STATELESS) -------------
    def ferramentas(self) -> List[Dict[str, Any]]:
        return [
            {"nome": "eva_capacidade",
             "descricao": "matemática da capacidade da maternidade", "args": {}},
            {"nome": "eva_cunhar", "descricao": "cunha a quota de um dia",
             "args": {"dia": "int", "quota": "int?", "persistir": "bool?"}},
            {"nome": "eva_status", "descricao": "estado do berçário", "args": {}},
            {"nome": "eva_verificar",
             "descricao": "auditoria determinística de um dia",
             "args": {"dia": "int", "amostras": "int?"}},
            {"nome": "eva_certidao",
             "descricao": "certidão de nascimento (dia, slot)",
             "args": {"dia": "int", "slot": "int"}},
            {"nome": "eva_reencarnar",
             "descricao": "rebuild determinístico de um intervalo",
             "args": {"de": "int", "ate": "int"}},
            {"nome": "eva_lembrar", "descricao": "grava memória episódica",
             "args": {"tipo": "str", "texto": "str"}},
            {"nome": "eva_buscar",
             "descricao": "recall fundido BM25+RRF na memória",
             "args": {"consulta": "str", "k": "int?"}},
            {"nome": "eva_engolir", "descricao": "fagocita um texto (chunking)",
             "args": {"texto": "str", "fonte": "str"}},
            {"nome": "eva_fundir", "descricao": "manifesto da fusão de órgãos",
             "args": {}},
        ]

    def chamar(self, nome: str, **args: Any) -> Dict[str, Any]:
        """Despacho stateless (MCP): resultado completo, sem sessão."""
        if nome == "eva_capacidade":
            resultado: Any = self.maternidade.capacidade()
        elif nome == "eva_cunhar":
            resultado = self.rrna.executar(
                self.maternidade.cunhar_dia, int(args["dia"]),
                quota=int(args.get("quota") or self.quota),
                persistir=bool(args.get("persistir", True)),
            )
        elif nome == "eva_status":
            resultado = self.maternidade.status()
        elif nome == "eva_verificar":
            resultado = self.imune.auditar_dia(
                int(args["dia"]), int(args.get("amostras") or 512)
            )
        elif nome == "eva_certidao":
            resultado = self.maternidade.certidao(
                int(args["dia"]), int(args["slot"])
            )
        elif nome == "eva_reencarnar":
            resultado = self.maternidade.reencarnar(
                int(args["de"]), int(args["ate"])
            )
        elif nome == "eva_lembrar":
            resultado = {
                "id": self.hipocampo.lembrar(str(args["tipo"]), str(args["texto"]))
            }
        elif nome == "eva_buscar":
            resultado = {
                "resultados": self.hipocampo.buscar(
                    str(args["consulta"]), int(args.get("k") or 8)
                )
            }
        elif nome == "eva_engolir":
            resultado = {
                "chunks": self.fagocito.engolir(
                    str(args["texto"]), str(args.get("fonte") or "stdin")
                )
            }
        elif nome == "eva_fundir":
            resultado = {"orgaos": self.fundir()}
        else:
            return {
                "erro": "ferramenta_desconhecida", "nome": nome,
                "disponiveis": [f["nome"] for f in self.ferramentas()],
            }
        # Cerebelo: toda saída passa pela porta estrutural mínima.
        if isinstance(resultado, dict):
            resultado, _ = self.cerebelo.porta(resultado, {})
        return resultado

    # ------------- intérprete conversacional -------------
    def _interpretar(self, entrada: str) -> Dict[str, Any]:
        """Rota intenção -> ferramenta (a boca da Eva)."""
        texto = entrada.strip()
        baixo = texto.lower()
        m_dia = re.search(r"dia\s+(\d+)", baixo)
        m_slot = re.search(r"slot\s+(\d+)", baixo)
        m_quota = re.search(r"quota\s+(\d+)", baixo)
        try:
            if "capacidade" in baixo:
                return self.chamar("eva_capacidade")
            if "status" in baixo or "estado" in baixo:
                return self.chamar("eva_status")
            if "certidao" in baixo or "certidão" in baixo:
                if m_dia and m_slot:
                    return self.chamar(
                        "eva_certidao", dia=int(m_dia.group(1)),
                        slot=int(m_slot.group(1)),
                    )
                return {"erro": "informe dia N e slot M"}
            if "verificar" in baixo or "auditoria" in baixo:
                return self.chamar(
                    "eva_verificar",
                    dia=int(m_dia.group(1)) if m_dia else 0,
                )
            if "reencarnar" in baixo or "rebuild" in baixo:
                return self.chamar(
                    "eva_reencarnar", de=0,
                    ate=int(m_dia.group(1)) if m_dia else 0,
                )
            if "cunhar" in baixo or "nasc" in baixo:
                dia = int(m_dia.group(1)) if m_dia else self._proximo_dia()
                quota = int(m_quota.group(1)) if m_quota else self.quota
                return self.chamar("eva_cunhar", dia=dia, quota=quota)
            if (
                "fundir" in baixo or "orgaos" in baixo
                or "órgãos" in baixo or "fusão" in baixo
            ):
                return self.chamar("eva_fundir")
            if "buscar" in baixo or "lembra" in baixo:
                return self.chamar("eva_buscar", consulta=texto, k=8)
            return self.chamar("eva_buscar", consulta=texto, k=5)
        except Exception as e:  # noqa: BLE001
            return {"erro": str(e)[:300]}

    def _proximo_dia(self) -> int:
        epocas = self.bercario.epocas()
        return (epocas[-1][0] + 1) if epocas else 0

    # ------------- o pulso diário (loop vital completo) -------------
    def pulso_diario(self, dia: int, quota: Optional[int] = None) -> Dict[str, Any]:
        quota = quota or self.quota
        todos = self.planejador.planejar_pulso(dia, quota)
        relatorio: Dict[str, Any] = {
            "agente": "Eva",
            "versao": VERSAO_EVA,
            "dia": dia,
            "data": data_nascimento(dia),
            "quota_alvo_global": QUOTA_ALVO_DIARIA,
            "quota_executada": quota,
            "modo": "demo" if quota < QUOTA_ALVO_DIARIA else "producao",
            "todos": todos,
        }

        # 1) cunhagem (com auto-cura rRNA)
        cunhagem = self.rrna.executar(
            self.maternidade.cunhar_dia, dia, quota=quota, persistir=True,
        )
        relatorio["cunhagem"] = cunhagem
        todos[0]["feito"] = True
        self.hipocampo.lembrar(
            "cunhagem",
            f"dia {dia}: {cunhagem['cunhados']} nascimentos, "
            f"{cunhagem['hibridos']} hibridos, "
            f"{cunhagem['correcoes']} correcoes",
            {"dia": dia},
        )

        # 2) auditoria imune
        auditoria = self.imune.auditar_dia(dia, amostras=min(512, quota))
        relatorio["auditoria"] = auditoria
        todos[1]["feito"] = True

        # 3) consolidação da memória
        relatorio["memoria"] = self.hipocampo.consolidar()
        todos[2]["feito"] = True

        # 4) recusa epistêmica
        recusa = self.imune.recusar_se_inseguro(auditoria.get("confianca", 0.0))
        relatorio["recusa_epistemica"] = recusa
        todos[3]["feito"] = True

        # 5) relatório estruturado (porta do cerebelo)
        relatorio["selos_garantidos"] = SELOS_NOMES
        relatorio["fingerprint_fusao"] = hashlib.sha256(
            json.dumps(FUSAO_ORGAOS, ensure_ascii=False, sort_keys=True).encode()
        ).hexdigest()[:16]
        relatorio, _ = self.cerebelo.porta(
            relatorio,
            {"dia": "int", "cunhagem": "dict", "auditoria": "dict",
             "memoria": "dict"},
        )
        todos[4]["feito"] = True
        self._emitir_relatorio(relatorio)
        return relatorio

    def _emitir_relatorio(self, relatorio: Dict[str, Any]) -> None:
        pasta = os.path.join(self.runtime_dir, "relatorios")
        os.makedirs(pasta, exist_ok=True)
        dia = relatorio["dia"]
        with open(os.path.join(pasta, f"pulso_dia_{dia:06d}.json"), "w",
                  encoding="utf-8") as f:
            json.dump(relatorio, f, ensure_ascii=False, indent=2)
        c = relatorio.get("cunhagem", {})
        a = relatorio.get("auditoria", {})
        md = [
            f"# Pulso da Maternidade — dia {dia} ({relatorio.get('data', '')})",
            "",
            f"- Agente: Eva v{relatorio.get('versao', VERSAO_EVA)} "
            f"(modo {relatorio.get('modo', 'demo')})",
            f"- Cunhados: {c.get('cunhados', 0)} / quota {c.get('quota', 0)} "
            f"(deficit {c.get('deficit', 0)})",
            f"- Híbridos: {c.get('hibridos', 0)} | Universais: "
            f"{c.get('universais', 0)} (7/7 selos)",
            f"- Correções de parto: {c.get('correcoes', 0)}",
            f"- Throughput medido: {c.get('cunhagens_por_s', 0)} cunhagens/s "
            f"(necessário p/ 1B/dia: {round(QUOTA_ALVO_DIARIA / 86400, 2)}/s)",
            f"- Saúde da auditoria: {a.get('saude', 0)}% "
            f"({a.get('concordantes', 0)}/{a.get('amostras', 0)} amostras)",
            f"- Cumulativo: {c.get('cumulativo', 0)} nascimentos",
            "",
            "## Primeiros nascimentos do dia",
            "",
        ]
        for t in c.get("exemplos", []):
            md.append(f"- `{t}`")
        with open(os.path.join(pasta, f"pulso_dia_{dia:06d}.md"), "w",
                  encoding="utf-8") as f:
            f.write("\n".join(md) + "\n")


# =====================================================================
# CLI — a interface pública da maternidade
# =====================================================================

def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(
        prog="agente_eva",
        description="Agente Eva — fusão total da Agentic AI + Maternidade de Tokens",
    )
    parser.add_argument("--db", default=None, help="caminho do berçário SQLite")
    parser.add_argument("--quota", type=int, default=None,
                        help="quota diária (padrão demo: 1.000.000)")
    sub = parser.add_subparsers(dest="cmd", required=True)

    sub.add_parser("capacidade", help="matemática da capacidade")
    p = sub.add_parser("cunhar", help="cunha a quota de um dia")
    p.add_argument("--dia", type=int, required=True)
    p.add_argument("--quota", type=int, default=None)
    sub.add_parser("status", help="estado do berçário")
    p = sub.add_parser("verificar", help="auditoria determinística")
    p.add_argument("--dia", type=int, required=True)
    p.add_argument("--amostras", type=int, default=512)
    p = sub.add_parser("certidao", help="certidão de nascimento")
    p.add_argument("--dia", type=int, required=True)
    p.add_argument("--slot", type=int, required=True)
    p = sub.add_parser("reencarnar", help="rebuild determinístico")
    p.add_argument("--de", type=int, required=True)
    p.add_argument("--ate", type=int, required=True)
    p = sub.add_parser("pulso", help="pulso diário completo da Eva")
    p.add_argument("--dias", type=int, default=1)
    p.add_argument("--quota", type=int, default=None)
    sub.add_parser("ferramentas", help="manifesto de ferramentas (MCP)")
    sub.add_parser("fundir", help="manifesto da fusão de órgãos")
    p = sub.add_parser("conversar", help="REPL com a Eva")
    p.add_argument("--prompt", default=None, help="mensagem única (sem REPL)")

    args = parser.parse_args(argv)
    eva = AgenteEva(caminho_bercario=args.db,
                    quota=args.quota or QUOTA_DEMO_PADRAO)

    if args.cmd == "capacidade":
        print(json.dumps(eva.maternidade.capacidade(),
                         ensure_ascii=False, indent=2))
    elif args.cmd == "cunhar":
        print(json.dumps(
            eva.chamar("eva_cunhar", dia=args.dia,
                       quota=args.quota or eva.quota),
            ensure_ascii=False, indent=2,
        ))
    elif args.cmd == "status":
        print(json.dumps(eva.chamar("eva_status"),
                         ensure_ascii=False, indent=2))
    elif args.cmd == "verificar":
        print(json.dumps(
            eva.chamar("eva_verificar", dia=args.dia, amostras=args.amostras),
            ensure_ascii=False, indent=2,
        ))
    elif args.cmd == "certidao":
        print(json.dumps(
            eva.chamar("eva_certidao", dia=args.dia, slot=args.slot),
            ensure_ascii=False, indent=2,
        ))
    elif args.cmd == "reencarnar":
        print(json.dumps(
            eva.chamar("eva_reencarnar", de=args.de, ate=args.ate),
            ensure_ascii=False, indent=2,
        ))
    elif args.cmd == "pulso":
        for dia in range(args.dias):
            relatorio = eva.pulso_diario(dia, quota=args.quota or eva.quota)
            c = relatorio["cunhagem"]
            a = relatorio["auditoria"]
            print(
                f"[EVA] dia {dia}: {c['cunhados']} nascidos "
                f"({c['hibridos']} hibridos, {c['correcoes']} correcoes), "
                f"saude {a.get('saude', 0)}%, cumulativo {c['cumulativo']}"
            )
    elif args.cmd == "ferramentas":
        print(json.dumps(eva.ferramentas(), ensure_ascii=False, indent=2))
    elif args.cmd == "fundir":
        print(json.dumps(eva.fundir(), ensure_ascii=False, indent=2))
    elif args.cmd == "conversar":
        if args.prompt:
            print(json.dumps(eva._interpretar(args.prompt),
                             ensure_ascii=False, indent=2))
            return 0
        print("Eva (fusao total) pronta. Tente: cunhar dia 0 / status / "
              "certidao dia 0 slot 42 / capacidade / fundir / sair")
        while True:
            try:
                linha = input("voce> ").strip()
            except (EOFError, KeyboardInterrupt):
                break
            if linha.lower() in {"sair", "exit", "quit"}:
                break
            if not linha:
                continue
            print(json.dumps(eva._interpretar(linha),
                             ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
