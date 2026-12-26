#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
SERE — Sistema de Engenharia Reversa de Eva
============================================

Ciclo de absorção em Engenharia Harness Obscura (offline, hash-first,
segredo-zero, single-writer, recusa epistêmica):

    RECONHECER → DESTILAR → TRADUZIR → ABSORVER → SELAR → SINCRONIZAR

O SERE revisa o catálogo `sere_catalogo.json` (85 artefatos destilados de
9 fontes do ecossistema Nexus-HUB57: 7 repositórios + julgamento PZ do
Protocolo Zetta + RECON Moltbook/myLink-AI), valida cada artefato contra os
limites da governança (GOVERNANCA_BEN57.md), mapeia cada absorção para um
órgão da Agente Eva, consolida os algoritmos dos clusters numa ordem
pseudo-aleatória reprodutível e emite o estado sincronizado
FullNode/Fulltime, com convite de nascimento para os 9 órgãos-fusão.

Só biblioteca padrão. Sem rede, sem daemon, sem schedule, sem economia.
Cada ciclo é um comando manual: `python3 sere_engine.py sincronizar`.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

VERSAO = "1.0.0"

SERE_DIR = Path(__file__).resolve().parent
CATALOGO_PATH = SERE_DIR / "sere_catalogo.json"
RUNTIME_DIR = Path(os.environ.get("SERE_RUNTIME_DIR", SERE_DIR / ".runtime"))
ESTADO_PATH = RUNTIME_DIR / "sere_estado.json"
RELATORIO_PATH = RUNTIME_DIR / "relatorios.jsonl"

ORGANOS = {
    "tronco", "cortex", "hipocampo", "fagocito", "cerebelo",
    "rrna", "maternidade", "imune", "ferramentas",
}
TIPOS = {"skill", "rag", "llm", "algoritmo", "parametro", "protocolo", "doutrina"}
STATUS = {"absorvido", "declarativo", "recusado"}

ALCANCE_DIARIO = 1_005_000_000  # Maternidade: quota 1B + margem 0.5%

# Limites da governança (GOVERNANCA_BEN57.md), verificáveis por regex:
# "cripto(?!grafia)" distingue criptoeconomia de criptografia (cifra).
PADROES_ECONOMIA = [re.compile(p, re.IGNORECASE) for p in (
    r"\bbtc\b", r"\bbitcoin\b", r"\bsatoshi\b", r"\bwallet\b",
    r"\bcarteira\b", r"\butxo\b", r"\bpsbt\b", r"\bmainnet\b",
    r"\bbinance\b", r"\bcripto(?!grafia)", r"\bcust[oó]dia\b",
)]
PADROES_DAEMON = [re.compile(p, re.IGNORECASE) for p in (
    r"\bdaemon\b", r"\bcron\b", r"\bschedule\b", r"\b24/7\b",
    r"\bloop perp[eé]tuo\b",
)]
PADROES_REDE = [re.compile(p, re.IGNORECASE) for p in (
    r"\bsocket\b", r"\bhttp client\b", r"\brequests\.get\b",
    r"\burllib\.request\b",
)]
PADROES_SEGREDO = [re.compile(re.escape(p), re.IGNORECASE) for p in (
    "ghp_", "sk-", "AKIA", "API_KEY=\"", "password=\"",
)]


class RecusaImune(Exception):
    """O Sistema Imune recusou o ciclo (governança ou integridade)."""


# ------------------------------------------------------------------ util


def carregar_catalogo(path: Path = CATALOGO_PATH) -> dict:
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def hash_canonico(obj) -> str:
    payload = json.dumps(obj, ensure_ascii=False, sort_keys=True,
                         separators=(",", ":"))
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def _negado(texto: str, pos: int) -> bool:
    """Match imediatamente negado ("sem daemon", "não reserva") não é violação."""
    janela = texto[max(0, pos - 15):pos].lower()
    return ("sem " in janela) or ("não " in janela) or ("nao " in janela)


def contem_padrao(texto: str, padroes) -> str | None:
    """Primeira ocorrência NÃO negada de qualquer padrão (ou None)."""
    for p in padroes:
        for m in p.finditer(texto):
            if not _negado(texto, m.start()):
                return m.group(0)
    return None


# ------------------------------------------------- 1. RECONHECER


def reconhecer(catalogo: dict) -> list:
    """Valida schema e completude das fontes. Recusa qualquer inconsistência."""
    erros = []
    artefatos = catalogo.get("artefatos", [])
    if not artefatos:
        raise RecusaImune("catálogo sem artefatos")
    ids = set()
    for a in artefatos:
        for campo in ("id", "fonte", "origem_path", "tipo", "nome",
                      "status", "essencia", "traducao_eva"):
            if not a.get(campo):
                erros.append(f"{a.get('id', '?')}: campo ausente '{campo}'")
        if a["id"] in ids:
            erros.append(f"{a['id']}: id duplicado")
        ids.add(a["id"])
        if a["tipo"] not in TIPOS:
            erros.append(f"{a['id']}: tipo inválido '{a['tipo']}'")
        if a["status"] not in STATUS:
            erros.append(f"{a['id']}: status inválido '{a['status']}'")
        if a["status"] != "recusado" and a.get("alvo") not in ORGANOS:
            erros.append(f"{a['id']}: órgão alvo inválido '{a.get('alvo')}'")
    prefixos = {f["prefixo"] for f in catalogo.get("fontes", [])}
    cobertos = {a["fonte"] for a in artefatos}
    if prefixos - cobertos:
        erros.append(f"fontes sem artefatos: {sorted(prefixos - cobertos)}")
    if erros:
        raise RecusaImune("RECONHECER recusou o catálogo: " + "; ".join(erros))
    return artefatos


# --------------------------------------------------- 2. DESTILAR


def destilar(artefatos: list) -> dict:
    """Fingerprint canônico por artefato (hash-first: nada sem hash)."""
    return {a["id"]: hash_canonico(a) for a in artefatos}


# --------------------------------------------------- 3. TRADUZIR


def traduzir(artefatos: list) -> dict:
    """Filtra pela governança e agrupa artefatos por órgão alvo."""
    por_orgao: dict[str, list] = {org: [] for org in ORGANOS}
    declarativos: list = []
    recusados: list = []
    for a in artefatos:
        if a["status"] == "recusado":
            recusados.append(a["id"])
            continue
        if a["tipo"] == "llm":
            if a["status"] != "declarativo":
                raise RecusaImune(
                    f"TRADUZIR: LLM '{a['id']}' precisa ser declarativo (sem rede)")
            declarativos.append(a["id"])
            continue
        # Economia (limite 3): checada em nome+essência+tradução — uma absorção
        # legítima nunca precisa citar moeda; recusados citam no motivo, e já
        # foram despachados acima.
        padrao = contem_padrao(
            " ".join([a["nome"], a["essencia"], a["traducao_eva"]]),
            PADROES_ECONOMIA)
        if padrao:
            raise RecusaImune(
                f"TRADUZIR: '{a['id']}' cita '{padrao}' (economia é limite 3)")
        if a["status"] == "absorvido":
            # Daemon/rede (limites 1-2): checados no compromisso operativo
            # (tradução), pois nomes/essências citam legítimamente a doutrina
            # da fonte que a tradução neutraliza (ZHP: rastreabilidade).
            for padroes, limite in ((PADROES_DAEMON, "1"), (PADROES_REDE, "2")):
                padrao = contem_padrao(a["traducao_eva"], padroes)
                if padrao:
                    raise RecusaImune(
                        f"TRADUZIR: '{a['id']}' opera '{padrao}' "
                        f"(limite {limite}: sem daemon/rede)")
        por_orgao[a["alvo"]].append(a["id"])
    return {"por_orgao": por_orgao, "declarativos": declarativos,
            "recusados": recusados}


# --------------------------------------------------- 4. ABSORVER


def absorver(catalogo: dict, mapeamento: dict, estado: dict) -> dict:
    """Aplica o mapeamento ao estado do organismo e funde parâmetros."""
    artefatos = {a["id"]: a for a in catalogo["artefatos"]}
    parametros: dict = {}
    for org, ids in mapeamento["por_orgao"].items():
        for aid in ids:
            for chave, valor in (artefatos[aid].get("parametros") or {}).items():
                parametros[chave] = valor
    estado["orgaos"] = {org: len(ids) for org, ids in
                        mapeamento["por_orgao"].items() if ids}
    estado["parametros"] = parametros
    estado["declarativos"] = mapeamento["declarativos"]
    estado["recusados"] = mapeamento["recusados"]
    esperados = estado.get("cobertura_recusados_esperados", 0)
    novas_recusas = max(0, len(mapeamento["recusados"]) - esperados)
    estado["karma"] = estado.get("karma", 0) \
        + sum(1 for ids in mapeamento["por_orgao"].values() if ids) \
        - 3 * novas_recusas
    # Sentinel Mesh (AN-002) e Q-Learning (NO-002) como estado vivo:
    estado["sentinel_level"] = parametros.get("sentinel_level",
                                              estado.get("sentinel_level", 5))
    tabela_q = estado.setdefault("tabela_q", {})
    for org, ids in mapeamento["por_orgao"].items():
        if ids:
            tabela_q[org] = round(tabela_q.get(org, 0.0)
                                  + 1.0 / (1.0 + len(ids)), 4)
    return estado


# ------------------------------------------------------ 5. SELAR


def selar(artefatos: list, hashes: dict) -> dict:
    """Deriva (dia, slot) na Maternidade para cada artefato absorvido.

    Derivação pura: NÃO reserva nome. Alocação oficial é só via
    `agente_eva.py nomear`, single-writer, decisão de Lucas/Ben57.
    """
    vinculos = {}
    slots = set()
    for a in artefatos:
        if a["status"] not in ("absorvido", "declarativo"):
            continue
        h = hashes[a["id"]]
        dia = 0
        slot = int(h[:8], 16) % ALCANCE_DIARIO
        if slot in slots:
            raise RecusaImune(f"SELAR: colisão de slot {slot} para {a['id']}")
        slots.add(slot)
        vinculos[a["id"]] = {"dia": dia, "slot": slot, "fingerprint": h}
    return vinculos


# ------------------------------------------------- 6. SINCRONIZAR


def sincronizar(catalogo_path: Path = CATALOGO_PATH, persistir: bool = True) -> dict:
    """Um ciclo completo, manual (Fulltime). Retorna o relatório do ciclo."""
    catalogo = carregar_catalogo(catalogo_path)
    artefatos = reconhecer(catalogo)
    hashes = destilar(artefatos)
    mapeamento = traduzir(artefatos)
    estado = ESTADO_PATH and _carregar_estado() or _estado_inicial(catalogo)
    estado = absorver(catalogo, mapeamento, estado)
    estado["consolidacao"] = consolidar(artefatos, mapeamento, hashes)
    estado["vinculos"] = selar(artefatos, hashes)
    estado["hashes_catalogo"] = hash_canonico(hashes)
    total = len(artefatos)
    governados = sum(len(v) for v in mapeamento["por_orgao"].values()) \
        + len(mapeamento["declarativos"])
    recusados = len(mapeamento["recusados"])
    estado["cobertura"] = {
        "total": total,
        "absorvidos": total - len(mapeamento["declarativos"]) - recusados,
        "declarativos": len(mapeamento["declarativos"]),
        "recusados": recusados,
        "fullnode": recusados == estado["cobertura_recusados_esperados"]
        if "cobertura_recusados_esperados" in estado else recusados <= 5,
    }
    estado["ciclos"] = estado.get("ciclos", 0) + 1
    estado["ultimo_ciclo_utc"] = datetime.now(timezone.utc).isoformat(
        timespec="seconds")
    if persistir:
        RUNTIME_DIR.mkdir(parents=True, exist_ok=True)
        ESTADO_PATH.write_text(json.dumps(estado, ensure_ascii=False,
                                          indent=1, sort_keys=True),
                               encoding="utf-8")
        with open(RELATORIO_PATH, "a", encoding="utf-8") as f:
            f.write(json.dumps({
                "ciclo": estado["ciclos"],
                "utc": estado["ultimo_ciclo_utc"],
                "hashes_catalogo": estado["hashes_catalogo"],
                "fullnode": estado["cobertura"]["fullnode"],
            }, ensure_ascii=False, sort_keys=True) + "\n")
    return estado


# --------------------------------- consolidação sistêmica randômica


def _xorshift64(semente: int):
    """PRNG determinístico (xorshift64*, sem módulo `random` e sem
    relógio): a mesma semente produz a mesma sequência em qualquer
    máquina — é o que torna a consolidação 'randômica' REPRODUZÍVEL."""
    estado = semente & 0xFFFFFFFFFFFFFFFF or 0x9E3779B97F4A7C15
    while True:
        estado ^= (estado << 13) & 0xFFFFFFFFFFFFFFFF
        estado ^= estado >> 7
        estado ^= (estado << 17) & 0xFFFFFFFFFFFFFFFF
        yield estado


def _embaralhar_semeado(itens: list, semente: int) -> list:
    """Fisher-Yates com xorshift64*: ordem pseudo-aleatória reprodutível."""
    rng = _xorshift64(semente)
    itens = list(itens)
    for i in range(len(itens) - 1, 0, -1):
        j = next(rng) % (i + 1)
        itens[i], itens[j] = itens[j], itens[i]
    return itens


def consolidar(artefatos: list, mapeamento: dict, hashes: dict) -> dict:
    """Consolidação sistêmica randômica dos algoritmos povoados nos
    Clusters (grupos de algoritmos/parâmetros por órgão, incluindo a
    fonte GLB G3D) e nas camadas declarativas.

    A ordem de fusão é sorteada de forma REPRODUTÍVEL (Fisher-Yates
    semeado pelo fingerprint do catálogo): mesmo catálogo → mesma ordem →
    mesmo fingerprint de consolidação. Conflito de parâmetro resolve-se
    por último-vence na ordem semeada, e a procedência de cada chave fica
    registrada (ZHP: nada sem fonte)."""
    semente = int(hash_canonico(hashes)[:16], 16)
    por_id = {a["id"]: a for a in artefatos}
    ordem = _embaralhar_semeado(
        [aid for ids in mapeamento["por_orgao"].values() for aid in ids],
        semente)
    parametros: dict = {}
    procedencia: dict = {}
    for aid in ordem:
        for chave, valor in (por_id[aid].get("parametros") or {}).items():
            parametros[chave] = valor
            procedencia[chave] = aid
    clusters = {org: sorted(ids) for org, ids in
                mapeamento["por_orgao"].items() if ids}
    return {
        "semente": f"{semente:016x}",
        "clusters": clusters,
        "declarativos": sorted(mapeamento["declarativos"]),
        "parametros_consolidados": parametros,
        "procedencia_parametros": procedencia,
        "fingerprint": hash_canonico({"semente": semente, "ordem": ordem,
                                      "parametros": parametros,
                                      "procedencia": procedencia}),
    }


# --------------------------------- convite de nascimento dos órgãos


def convite_nascimento(mapeamento: dict, hashes: dict) -> dict:
    """Convite de nascimento dos 9 órgãos-fusão: fingerprint por órgão
    (hash canônico do conjunto de artefatos absorvidos) e (dia, slot)
    derivado da fórmula da Maternidade; colisão de slot = recusa.

    Derivação pura — NÃO reserva nome: o batismo oficial é só via
    `agente_eva.py nomear` (single-writer, decisão de Lucas/Ben57)."""
    convites = {}
    slots = set()
    for org in sorted(ORGANOS):
        ids = sorted(mapeamento["por_orgao"].get(org, []))
        if not ids:
            raise RecusaImune(f"CONVITE: órgão-fusão sem absorção: {org}")
        fp = hash_canonico({"orgao": org, "artefatos": ids,
                            "fingerprints": [hashes[i] for i in ids]})
        slot = int(fp[:8], 16) % ALCANCE_DIARIO
        if slot in slots:
            raise RecusaImune(f"CONVITE: colisão de slot {slot} ({org})")
        slots.add(slot)
        convites[org] = {"rotulo": f"orgao-fusao/{org}", "hash": fp,
                         "artefatos": ids,
                         "convite": {"dia": 0, "slot": slot}}
    return convites


def convites_da_ancora(doc: dict) -> dict:
    """Re-deriva convites da âncora gravada no berçário.

    A autenticidade não depende do catálogo vivo: a âncora precisa fechar
    com `hashes_catalogo`, e os artefatos de cada batismo precisam existir
    nela. Catálogo que evoluiu depois vira drift declarado, não recusa.
    """
    hashes = doc.get("hashes_artefatos") or {}
    if not hashes:
        raise RecusaImune("BERCÁRIO sem âncora: hashes_artefatos ausente")
    if hash_canonico(hashes) != doc.get("hashes_catalogo"):
        raise RecusaImune(
            "BERCÁRIO âncora adulterada: hashes_artefatos não fecha "
            "com hashes_catalogo")
    mapeamento = {"por_orgao": {
        org: list(b.get("artefatos") or [])
        for org, b in (doc.get("batismos") or {}).items()
    }}
    faltantes = sorted({
        aid for ids in mapeamento["por_orgao"].values() for aid in ids
        if aid not in hashes
    })
    if faltantes:
        raise RecusaImune(
            f"BERCÁRIO âncora incompleta: artefatos ausentes {faltantes}")
    return convite_nascimento(mapeamento, hashes)


def drift_catalogo(doc: dict, convites_vivos: dict) -> list:
    """Declara o que mudou desde a âncora, sem reescrever batismo."""
    saida = []
    for org, b in sorted((doc.get("batismos") or {}).items()):
        vivo = convites_vivos.get(org)
        if not vivo:
            saida.append({"orgao": org,
                          "motivo": "órgão ausente no catálogo vivo"})
            continue
        slot_gravado = (b.get("convite") or {}).get("slot")
        if b.get("hash") != vivo["hash"] or slot_gravado != vivo["convite"]["slot"]:
            antigos = set(b.get("artefatos") or [])
            saida.append({
                "orgao": org,
                "slot_batismo": slot_gravado,
                "slot_catalogo": vivo["convite"]["slot"],
                "artefatos_novos": sorted(set(vivo["artefatos"]) - antigos),
                "artefatos_saidos": sorted(antigos - set(vivo["artefatos"])),
            })
    return saida


def verificar_bercario(batismos: dict, convites: dict) -> list:
    """Auditoria autônoma do berçário versionado: re-deriva os convites
    do catálogo e confere a ligação convite→catálogo→alocação. A
    autenticidade dos tokens é jurisdição do berçário da Eva (SQLite
    single-writer); aqui se verifica a estrutura e os hashes."""
    erros = []
    if set(batismos) != set(convites):
        erros.append("órgãos no berçário ≠ convite: "
                     f"{sorted(set(batismos) ^ set(convites))}")
    for org, b in sorted(batismos.items()):
        c = convites.get(org)
        if not c:
            continue
        if b.get("rotulo") != c["rotulo"]:
            erros.append(f"{org}: rótulo divergente do convite")
        if b.get("hash") != c["hash"]:
            erros.append(f"{org}: hash divergente do convite")
        if b.get("convite", {}).get("slot") != c["convite"]["slot"]:
            erros.append(f"{org}: slot divergente do convite")
        aloc = b.get("alocacao") or {}
        if not aloc.get("token") or not aloc.get("fingerprint"):
            erros.append(f"{org}: alocação oficial ausente (nomear)")
    tokens = [b.get("alocacao", {}).get("token")
              for b in batismos.values()]
    if len(tokens) != len(set(tokens)):
        erros.append("tokens duplicados no berçário")
    return erros


# ------------------------------------------------------- estado


def _estado_inicial(catalogo: dict) -> dict:
    return {
        "versao": VERSAO,
        "sere": catalogo.get("sere", "SERE"),
        "doutrina": catalogo.get("doutrina", ""),
        "regime": catalogo.get("regime", ""),
        "fontes": [f["repo"] for f in catalogo.get("fontes", [])],
        "cobertura_recusados_esperados": sum(
            1 for a in catalogo["artefatos"] if a["status"] == "recusado"),
        "orgaos": {},
        "parametros": {},
        "declarativos": [],
        "recusados": [],
        "vinculos": {},
        "tabela_q": {},
        "karma": 0,
        "sentinel_level": 5,
        "ciclos": 0,
    }


def _carregar_estado() -> dict:
    if ESTADO_PATH.exists():
        return json.loads(ESTADO_PATH.read_text(encoding="utf-8"))
    return {}


# ---------------------------------------------------------- CLI


def _cmd_status(_args) -> int:
    estado = _carregar_estado() or _estado_inicial(carregar_catalogo())
    print(json.dumps(estado, ensure_ascii=False, indent=1, sort_keys=True))
    return 0


def _cmd_sincronizar(_args) -> int:
    estado = sincronizar()
    cov = estado["cobertura"]
    print(f"SERE ciclo #{estado['ciclos']} — FullNode: "
          f"{'SIM' if cov['fullnode'] else 'NÃO'}")
    print(f"  absorvidos={cov['absorvidos']} declarativos={cov['declarativos']} "
          f"recusados={cov['recusados']} (de {cov['total']} artefatos)")
    print(f"  órgãos alimentados: "
          f"{json.dumps(estado['orgaos'], ensure_ascii=False, sort_keys=True)}")
    print(f"  karma={estado['karma']} sentinel_level={estado['sentinel_level']}")
    print(f"  hashes_catalogo={estado['hashes_catalogo'][:16]}…")
    return 0


def _cmd_fundir(catalogo, mapeamento, hashes) -> int:
    print("SERE — fusão órgão ← artefatos (Engenharia Harness Obscura)")
    for org in sorted(ORGANOS):
        ids = mapeamento["por_orgao"].get(org, [])
        if ids:
            print(f"  {org:12s} ← {', '.join(ids)}")
    if mapeamento["declarativos"]:
        print(f"  {'declarativo':12s} ← {', '.join(mapeamento['declarativos'])}")
    if mapeamento["recusados"]:
        print(f"  {'recusado':12s} ← {', '.join(mapeamento['recusados'])}")
    return 0


def _cmd_certidao(args) -> int:
    catalogo = carregar_catalogo()
    artefatos = reconhecer(catalogo)
    hashes = destilar(artefatos)
    if args.id not in hashes:
        print(f"artefato não encontrado: {args.id}", file=sys.stderr)
        return 2
    a = next(x for x in artefatos if x["id"] == args.id)
    h = hashes[args.id]
    slot = int(h[:8], 16) % ALCANCE_DIARIO
    print(json.dumps({
        "id": args.id,
        "nome": a["nome"],
        "fonte": a["fonte"],
        "origem_path": a["origem_path"],
        "fingerprint": h,
        "convite": {"dia": 0, "slot": slot},
        "nota": "derivação pura — NÃO reserva nome; alocação oficial via "
                "agente_eva.py nomear (single-writer, decisão de Lucas/Ben57)",
    }, ensure_ascii=False, indent=1, sort_keys=True))
    return 0


def _cmd_verificar(_args) -> int:
    """Auditoria seca: valida tudo sem persistir nada."""
    catalogo = carregar_catalogo()
    artefatos = reconhecer(catalogo)
    hashes = destilar(artefatos)
    mapeamento = traduzir(artefatos)
    selar(artefatos, hashes)
    consolidar(artefatos, mapeamento, hashes)
    _cmd_fundir(catalogo, mapeamento, hashes)
    # segredo-zero: nenhum padrão de credencial no catálogo inteiro
    texto = json.dumps(catalogo, ensure_ascii=False)
    padrao = contem_padrao(texto, PADROES_SEGREDO)
    if padrao:
        raise RecusaImune(f"segredo detectado no catálogo: '{padrao}'")
    convites = convite_nascimento(mapeamento, hashes)
    print(f"\nAuditoria VERIFICADA: {len(artefatos)} artefatos, "
          f"9 fontes, 9 órgãos, 9 convites de nascimento, segredo-zero, "
          f"sem rede, sem daemon.")
    return 0


def _cmd_consolidar(_args) -> int:
    catalogo = carregar_catalogo()
    artefatos = reconhecer(catalogo)
    hashes = destilar(artefatos)
    mapeamento = traduzir(artefatos)
    c = consolidar(artefatos, mapeamento, hashes)
    print(json.dumps(c, ensure_ascii=False, indent=1, sort_keys=True))
    return 0


def _cmd_convite(args) -> int:
    catalogo = carregar_catalogo()
    artefatos = reconhecer(catalogo)
    hashes = destilar(artefatos)
    mapeamento = traduzir(artefatos)
    convites = convite_nascimento(mapeamento, hashes)
    doc = {
        "sistema": "convite de nascimento dos 9 órgãos-fusão (SERE)",
        "data_recon": catalogo.get("data_recon"),
        "hashes_catalogo": hash_canonico(hashes),
        "batismos": convites,
        "nota": "derivação pura — NÃO reserva nome; batismo oficial é só "
                "via agente_eva.py nomear (single-writer, decisão de "
                "Lucas/Ben57)",
    }
    texto = json.dumps(doc, ensure_ascii=False, indent=1, sort_keys=True)
    if args.saida:
        Path(args.saida).write_text(texto + "\n", encoding="utf-8")
    print(texto)
    return 0


def _cmd_bercario(args) -> int:
    caminho = Path(args.arquivo)
    if not caminho.exists():
        raise RecusaImune(f"berçário não encontrado: {caminho}")
    doc = json.loads(caminho.read_text(encoding="utf-8"))
    catalogo = carregar_catalogo()
    artefatos = reconhecer(catalogo)
    hashes = destilar(artefatos)
    mapeamento = traduzir(artefatos)
    vivos = convite_nascimento(mapeamento, hashes)
    ancorados = convites_da_ancora(doc)
    erros = verificar_bercario(doc.get("batismos", {}), ancorados)
    if not isinstance(doc.get("versao"), int) or doc["versao"] < 1:
        erros.append("versão do berçário inválida")
    if erros:
        raise RecusaImune("BERCÁRIO recusado: " + "; ".join(erros))
    drift = drift_catalogo(doc, vivos)
    print(f"Berçário VERIFICADO: versao {doc['versao']}, "
          f"{len(ancorados)} órgãos-fusão, convite→âncora do batismo→alocação "
          f"ligados por hash (autônomo: re-derivação local, sem rede).")
    print(f"Âncora do batismo: catálogo {doc.get('catalogo_versao', '?')}, "
          f"hashes_catalogo {str(doc.get('hashes_catalogo'))[:12]}…; "
          f"catálogo vivo {catalogo.get('versao')}, {len(artefatos)} artefatos.")
    if drift:
        print(f"DRIFT DECLARADO ({len(drift)} órgãos com convite divergente "
              f"do catálogo vivo — batismo NÃO é reescrito):")
        for d in drift:
            print(f"  {d['orgao']}: slot {d.get('slot_batismo')} → "
                  f"{d.get('slot_catalogo')}; novos={d.get('artefatos_novos')}; "
                  f"saídos={d.get('artefatos_saidos')}")
    else:
        print("Sem drift: o catálogo vivo re-deriva o mesmo convite da âncora.")
    return 0


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(
        prog="sere_engine.py",
        description="SERE — Sistema de Engenharia Reversa de Eva "
                    "(ciclo manual FullNode/Fulltime)")
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("status", help="estado sincronizado atual").set_defaults(fn=_cmd_status)
    sub.add_parser("sincronizar", help="executa um ciclo completo e persiste").set_defaults(fn=_cmd_sincronizar)
    sub.add_parser("verificar", help="auditoria seca (nada é persistido)").set_defaults(fn=_cmd_verificar)
    sub.add_parser("consolidar", help="consolidação sistêmica randômica "
                   "(clusters + GLBs, seca)").set_defaults(fn=_cmd_consolidar)
    p_con = sub.add_parser("convite-nascimento", help="convite de "
                           "nascimento dos 9 órgãos-fusão")
    p_con.add_argument("--saida", default=None,
                       help="escreve o convite JSON neste caminho")
    p_con.set_defaults(fn=_cmd_convite)
    p_ber = sub.add_parser("bercario", help="verifica o berçário "
                           "versionado dos órgãos-fusão")
    p_ber.add_argument("--arquivo",
                       default=str(SERE_DIR / "bercario_orgaos.json"))
    p_ber.set_defaults(fn=_cmd_bercario)
    p_cer = sub.add_parser("certidao", help="convite de nascimento de um artefato")
    p_cer.add_argument("--id", required=True)
    p_cer.set_defaults(fn=_cmd_certidao)
    args = parser.parse_args(argv)
    try:
        return args.fn(args)
    except RecusaImune as e:
        print(f"RECUSA DO SISTEMA IMUNE: {e}", file=sys.stderr)
        return 3


if __name__ == "__main__":
    sys.exit(main())
