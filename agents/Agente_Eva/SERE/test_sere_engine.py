#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Suíte standalone do SERE — Sistema de Engenharia Reversa de Eva.

Roda sem dependências externas:  python3 test_sere_engine.py
Cobertura: integridade do catálogo, doutrina hash-first, limites da
governança (economia/daemon/rede/segredo), mapeamento para os 9 órgãos,
sele Maternidade (derivação pura), determinismo e CLI.
"""

import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

AQUI = Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI))

import sere_engine as sere  # noqa: E402

TESTES = []


def teste(fn):
    TESTES.append(fn)
    return fn


def _runtime_limpo():
    tmp = tempfile.mkdtemp(prefix="sere-test-")
    antigo = os.environ.get("SERE_RUNTIME_DIR")
    os.environ["SERE_RUNTIME_DIR"] = tmp
    sere.RUNTIME_DIR = Path(tmp)
    sere.ESTADO_PATH = Path(tmp) / "sere_estado.json"
    sere.RELATORIO_PATH = Path(tmp) / "relatorios.jsonl"
    return tmp, antigo


def _restaurar_runtime(tmp, antigo):
    shutil.rmtree(tmp, ignore_errors=True)
    if antigo is None:
        os.environ.pop("SERE_RUNTIME_DIR", None)
    else:
        os.environ["SERE_RUNTIME_DIR"] = antigo
    sere.RUNTIME_DIR = Path(os.environ.get(
        "SERE_RUNTIME_DIR", sere.SERE_DIR / ".runtime"))
    sere.ESTADO_PATH = sere.RUNTIME_DIR / "sere_estado.json"
    sere.RELATORIO_PATH = sere.RUNTIME_DIR / "relatorios.jsonl"


def _artefato(**kwargs):
    base = {
        "id": "SERE-TT-999", "fonte": "ZE", "origem_path": "teste.md",
        "tipo": "skill", "nome": "artefato de teste", "alvo": "tronco",
        "status": "absorvido", "essencia": "essência neutra de teste.",
        "traducao_eva": "tradução neutra de teste.",
    }
    base.update(kwargs)
    return base


# ------------------------------------------------------- catálogo


@teste
def catalogo_valido_e_completo():
    cat = sere.carregar_catalogo()
    artefatos = sere.reconhecer(cat)
    assert len(artefatos) >= 50, "catálogo menor que o esperado"
    prefixos = {f["prefixo"] for f in cat["fontes"]}
    assert prefixos == {"ZE", "GF", "AG", "LB", "AN", "NO"}
    repos = {f["repo"] for f in cat["fontes"]}
    assert len(repos) == 6, "as 6 fontes do pedido devem estar presentes"


@teste
def ids_unicos_e_schema_ok():
    cat = sere.carregar_catalogo()
    ids = [a["id"] for a in cat["artefatos"]]
    assert len(ids) == len(set(ids)), "ids duplicados"
    for a in cat["artefatos"]:
        assert a["tipo"] in sere.TIPOS
        assert a["status"] in sere.STATUS


@teste
def todos_os_nove_orgaos_recebem_absorcao():
    cat = sere.carregar_catalogo()
    artefatos = sere.reconhecer(cat)
    mapeamento = sere.traduzir(artefatos)
    vazios = [org for org, ids in mapeamento["por_orgao"].items() if not ids]
    assert not vazios, f"órgãos sem absorção: {vazios}"


@teste
def recusados_sao_todos_limite_3_economia():
    cat = sere.carregar_catalogo()
    for a in cat["artefatos"]:
        if a["status"] == "recusado":
            assert "sem economia" in a["traducao_eva"].lower(), a["id"]


@teste
def segredo_zero_no_catalogo():
    cat = sere.carregar_catalogo()
    texto = json.dumps(cat, ensure_ascii=False)
    assert sere.contem_padrao(texto, sere.PADROES_SEGREDO) is None


# ---------------------------------------------------- hash-first


@teste
def hash_canonico_deterministico():
    a = {"b": 1, "a": 2}
    assert sere.hash_canonico(a) == sere.hash_canonico({"a": 2, "b": 1})


@teste
def hashes_do_catalogo_estaveis_entre_ciclos():
    h1 = sere.hash_canonico(sere.destilar(sere.reconhecer(sere.carregar_catalogo())))
    h2 = sere.hash_canonico(sere.destilar(sere.reconhecer(sere.carregar_catalogo())))
    assert h1 == h2


@teste
def sele_maternidade_slots_unicos_e_sem_alocacao():
    cat = sere.carregar_catalogo()
    artefatos = sere.reconhecer(cat)
    hashes = sere.destilar(artefatos)
    vinculos = sere.selar(artefatos, hashes)
    slots = [(v["dia"], v["slot"]) for v in vinculos.values()]
    assert len(slots) == len(set(slots)), "colisão de (dia, slot)"
    for a in artefatos:
        if a["status"] in ("absorvido", "declarativo"):
            v = vinculos[a["id"]]
            assert 0 <= v["slot"] < sere.ALCANCE_DIARIO
            assert v["fingerprint"] == hashes[a["id"]]


# ------------------------------------------------------ governança


@teste
def economia_e_recusada_em_absorvido():
    ruim = _artefato(nome="coletor de saldo", essencia="monitora wallet.")
    try:
        sere.traduzir([ruim])
        raise AssertionError("economia passou pelo imune")
    except sere.RecusaImune:
        pass


@teste
def daemon_e_rede_sao_recusados_no_compromisso_operativo():
    ruim = _artefato(traducao_eva="roda como daemon 24/7.")
    try:
        sere.traduzir([ruim])
        raise AssertionError("daemon passou pelo imune")
    except sere.RecusaImune:
        pass
    negada = _artefato(id="SERE-TT-998",
                       traducao_eva="roda sem daemon e sem rede, in-process.")
    mapa = sere.traduzir([negada])
    assert mapa["por_orgao"]["tronco"] == ["SERE-TT-998"]


@teste
def criptografia_nao_e_criptoeconomia():
    ok = _artefato(nome="cifra local",
                   essencia="criptografia autenticada em repouso.")
    mapa = sere.traduzir([ok])
    assert mapa["por_orgao"]["tronco"] == ["SERE-TT-999"]


@teste
def llm_sempre_declarativo():
    ruim = _artefato(tipo="llm", status="absorvido")
    try:
        sere.traduzir([ruim])
        raise AssertionError("LLM absorvido passou pelo imune")
    except sere.RecusaImune:
        pass


@teste
def engine_sem_imports_de_rede():
    fonte = (AQUI / "sere_engine.py").read_text(encoding="utf-8")
    for proibido in ("import socket", "import urllib", "import requests",
                     "import http.client", "import ftplib", "import telnetlib"):
        assert proibido not in fonte, f"import de rede encontrado: {proibido}"


@teste
def negacao_evita_falso_positivo():
    assert sere.contem_padrao("roda sem daemon no processo", sere.PADROES_DAEMON) is None
    assert sere.contem_padrao("roda como daemon residente", sere.PADROES_DAEMON) == "daemon"
    assert sere.contem_padrao("não reserva nome nenhum", sere.PADROES_ECONOMIA) is None


# ------------------------------------------------------- ciclo


@teste
def ciclo_completo_fullnode_e_idempotente_em_estado_limpo():
    tmp, antigo = _runtime_limpo()
    try:
        e1 = sere.sincronizar(persistir=False)
        e2 = sere.sincronizar(persistir=False)
        assert e1["hashes_catalogo"] == e2["hashes_catalogo"]
        cov = e1["cobertura"]
        assert cov["fullnode"] is True
        assert cov["total"] == cov["absorvidos"] + cov["declarativos"] + cov["recusados"]
        assert e1["orgaos"] and e1["parametros"]
        assert e1["sentinel_level"] == 5
    finally:
        _restaurar_runtime(tmp, antigo)


@teste
def estado_e_relatorio_persistem_por_ciclo():
    tmp, antigo = _runtime_limpo()
    try:
        sere.sincronizar()
        assert sere.ESTADO_PATH.exists()
        linhas1 = len(sere.RELATORIO_PATH.read_text().strip().splitlines())
        sere.sincronizar()
        linhas2 = len(sere.RELATORIO_PATH.read_text().strip().splitlines())
        assert linhas2 == linhas1 + 1, "relatório fulltime não cresceu por ciclo"
        estado = json.loads(sere.ESTADO_PATH.read_text(encoding="utf-8"))
        assert estado["ciclos"] == 2
        assert estado["karma"] >= 9, "karma deve crescer em ciclos verdes"
    finally:
        _restaurar_runtime(tmp, antigo)


@teste
def recusa_do_imune_nao_persiste_nada():
    tmp, antigo = _runtime_limpo()
    try:
        cat = sere.carregar_catalogo()
        cat["artefatos"].append(_artefato(nome="queima BTC"))
        caminho = Path(tmp) / "catalogo_ruim.json"
        caminho.write_text(json.dumps(cat, ensure_ascii=False), encoding="utf-8")
        try:
            sere.sincronizar(catalogo_path=caminho)
            raise AssertionError("catálogo com economia foi sincronizado")
        except sere.RecusaImune:
            pass
        assert not sere.ESTADO_PATH.exists(), "recusa não deveria persistir estado"
    finally:
        _restaurar_runtime(tmp, antigo)


# ------------------------------------------------------------ CLI


@teste
def cli_verificar_sincronizar_e_certidao():
    tmp, antigo = _runtime_limpo()
    try:
        for args in (["verificar"], ["sincronizar"],
                     ["certidao", "--id", "SERE-LB-001"]):
            r = subprocess.run([sys.executable, "sere_engine.py", *args],
                               cwd=AQUI, capture_output=True, text=True)
            assert r.returncode == 0, f"{args}: {r.stderr}"
        r = subprocess.run([sys.executable, "sere_engine.py", "certidao",
                            "--id", "SERE-NO-009"],
                           cwd=AQUI, capture_output=True, text=True)
        assert "NÃO reserva nome" in r.stdout
        r = subprocess.run([sys.executable, "sere_engine.py", "certidao",
                            "--id", "NAO-EXISTE"],
                           cwd=AQUI, capture_output=True, text=True)
        assert r.returncode == 2
    finally:
        _restaurar_runtime(tmp, antigo)


@teste
def fusiona_mapa_cobre_catalogo_inteiro():
    cat = sere.carregar_catalogo()
    artefatos = sere.reconhecer(cat)
    mapeamento = sere.traduzir(artefatos)
    total = sum(len(v) for v in mapeamento["por_orgao"].values()) \
        + len(mapeamento["declarativos"]) + len(mapeamento["recusados"])
    assert total == len(artefatos), "artefatos perdidos no mapeamento"


if __name__ == "__main__":
    falhas = 0
    for fn in TESTES:
        try:
            fn()
            print(f"ok    {fn.__name__}")
        except AssertionError as e:
            falhas += 1
            print(f"FALHA {fn.__name__}: {e}")
        except Exception as e:  # noqa: BLE001
            falhas += 1
            print(f"ERRO  {fn.__name__}: {type(e).__name__}: {e}")
    print(f"\n{len(TESTES)} testes, {len(TESTES) - falhas} verdes, {falhas} falhas")
    sys.exit(1 if falhas else 0)
