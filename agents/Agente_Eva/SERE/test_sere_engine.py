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
    assert len(artefatos) == 85, f"catálogo com {len(artefatos)} artefatos (esperado 85)"
    prefixos = {f["prefixo"] for f in cat["fontes"]}
    assert prefixos == {"ZE", "GF", "AG", "LB", "AN", "NO", "G3D", "PZ", "MB"}
    repos = {f["repo"] for f in cat["fontes"]}
    assert len(repos) == 9, "as 9 fontes do ciclo devem estar presentes"
    g3d = [a for a in artefatos if a["fonte"] == "G3D"]
    assert len(g3d) == 9, "a fonte GLB/domínio 3D deve ter 9 artefatos"
    pz = [a for a in artefatos if a["fonte"] == "PZ"]
    assert len(pz) == 15, "a fonte PZ deve ter 15 artefatos (D1–D7 + 2º julgamento)"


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
def recusados_citam_limite_da_governanca():
    cat = sere.carregar_catalogo()
    economicos = {"SERE-ZE-004", "SERE-GF-005", "SERE-AG-006",
                  "SERE-LB-012", "SERE-AN-006", "SERE-MB-002"}
    for a in cat["artefatos"]:
        if a["status"] == "recusado":
            assert "limite" in a["traducao_eva"].lower(), a["id"]
            if a["id"] in economicos:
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


# ------------------------------------------------- consolidação


@teste
def consolidacao_deterministica_com_procedencia():
    cat = sere.carregar_catalogo()
    artefatos = sere.reconhecer(cat)
    hashes = sere.destilar(artefatos)
    mapeamento = sere.traduzir(artefatos)
    c1 = sere.consolidar(artefatos, mapeamento, hashes)
    c2 = sere.consolidar(artefatos, mapeamento, hashes)
    assert c1 == c2, "consolidação não é determinística"
    # todo parâmetro consolidado tem procedência e valor igual à fonte
    por_id = {a["id"]: a for a in artefatos}
    for chave, aid in c1["procedencia_parametros"].items():
        assert c1["parametros_consolidados"][chave] == \
            por_id[aid].get("parametros", {})[chave], chave
        assert por_id[aid]["status"] != "recusado", aid
    esperados = {chave for a in artefatos if a["status"] != "recusado"
                 for chave in (a.get("parametros") or {})}
    assert set(c1["parametros_consolidados"]) == esperados
    assert len(c1["clusters"]) == 9, "9 clusters (um por órgão)"


@teste
def embaralhar_semeado_e_reprodutivel_sem_random():
    itens = list(range(50))
    a = sere._embaralhar_semeado(itens, 12345)
    b = sere._embaralhar_semeado(itens, 12345)
    assert a == b and sorted(a) == itens
    c = sere._embaralhar_semeado(itens, 67890)
    assert a != c, "sementes diferentes devem produzir ordens diferentes"
    fonte = (AQUI / "sere_engine.py").read_text(encoding="utf-8")
    assert "import random" not in fonte, "sem módulo random"


# ------------------------------------------------ convite/berçário


@teste
def convite_nove_orgaos_slots_unicos():
    cat = sere.carregar_catalogo()
    artefatos = sere.reconhecer(cat)
    hashes = sere.destilar(artefatos)
    mapeamento = sere.traduzir(artefatos)
    convites = sere.convite_nascimento(mapeamento, hashes)
    assert set(convites) == sere.ORGANOS
    slots = [(c["convite"]["dia"], c["convite"]["slot"])
             for c in convites.values()]
    assert len(slots) == len(set(slots)), "colisão de slot no convite"
    for org, c in convites.items():
        assert c["rotulo"] == f"orgao-fusao/{org}"
        fp = sere.hash_canonico({"orgao": org, "artefatos": c["artefatos"],
                                 "fingerprints": [hashes[i]
                                                  for i in c["artefatos"]]})
        assert c["hash"] == fp
        assert c["convite"]["slot"] == int(fp[:8], 16) % sere.ALCANCE_DIARIO


@teste
def convite_colisao_de_slot_recusa():
    cat = sere.carregar_catalogo()
    artefatos = sere.reconhecer(cat)
    hashes = sere.destilar(artefatos)
    mapeamento = sere.traduzir(artefatos)
    antigo = sere.ALCANCE_DIARIO
    sere.ALCANCE_DIARIO = 1
    try:
        sere.convite_nascimento(mapeamento, hashes)
        raise AssertionError("colisão de slot passou pelo imune")
    except sere.RecusaImune:
        pass
    finally:
        sere.ALCANCE_DIARIO = antigo


@teste
def bercario_versionado_verifica_autonomo():
    caminho = AQUI / "bercario_orgaos.json"
    assert caminho.exists(), "berçário versionado deve existir no repositório"
    doc = json.loads(caminho.read_text(encoding="utf-8"))
    assert isinstance(doc.get("versao"), int) and doc["versao"] >= 1
    # Verifica contra a âncora gravada, não contra o catálogo vivo:
    # revisão de catálogo não reescreve batismo já feito.
    convites = sere.convites_da_ancora(doc)
    erros = sere.verificar_bercario(doc["batismos"], convites)
    assert not erros, f"berçário recusado: {erros}"
    aloc = doc["batismos"]["imune"]["alocacao"]
    assert aloc["tipo"] == "agente" and aloc["rotulo"] == "orgao-fusao/imune"


@teste
def drift_do_catalogo_e_declarado_nao_recusado():
    caminho = AQUI / "bercario_orgaos.json"
    doc = json.loads(caminho.read_text(encoding="utf-8"))
    cat = sere.carregar_catalogo()
    artefatos = sere.reconhecer(cat)
    hashes = sere.destilar(artefatos)
    vivos = sere.convite_nascimento(sere.traduzir(artefatos), hashes)
    ancorados = sere.convites_da_ancora(doc)
    assert not sere.verificar_bercario(doc["batismos"], ancorados)
    drift = sere.drift_catalogo(doc, vivos)
    assert isinstance(drift, list)
    assert [d["orgao"] for d in drift] == sorted(d["orgao"] for d in drift)
    for d in drift:
        assert d["orgao"] in ancorados
        assert d["slot_batismo"] != d["slot_catalogo"]


@teste
def ancora_adulterada_e_recusada():
    caminho = AQUI / "bercario_orgaos.json"
    doc = json.loads(caminho.read_text(encoding="utf-8"))
    primeiro = sorted(doc["hashes_artefatos"])[0]
    doc["hashes_artefatos"][primeiro] = "0" * 64
    try:
        sere.convites_da_ancora(doc)
    except sere.RecusaImune:
        return
    raise AssertionError("âncora adulterada deveria ser recusada")


@teste
def bercario_adulterado_e_recusado():
    import tempfile as _tf
    caminho = AQUI / "bercario_orgaos.json"
    doc = json.loads(caminho.read_text(encoding="utf-8"))
    org = sorted(doc["batismos"])[0]
    doc["batismos"][org]["hash"] = "0" * 64
    tmp = Path(_tf.mkdtemp(prefix="sere-bc-")) / "bercario_ruim.json"
    tmp.write_text(json.dumps(doc, ensure_ascii=False), encoding="utf-8")
    r = subprocess.run([sys.executable, "sere_engine.py", "bercario",
                        "--arquivo", str(tmp)],
                       cwd=AQUI, capture_output=True, text=True)
    assert r.returncode == 3, f"berçário adulterado não foi recusado: {r.stdout}"
    shutil.rmtree(tmp.parent, ignore_errors=True)


@teste
def fullnode_com_catalogo_consolidado():
    tmp, antigo = _runtime_limpo()
    try:
        e1 = sere.sincronizar(persistir=False)
        cov = e1["cobertura"]
        assert cov["total"] == 85
        assert cov["recusados"] == 8 and cov["declarativos"] == 6
        assert cov["absorvidos"] == 71  # 59 absorvidos + 12 declarativos roteados
        assert cov["fullnode"] is True
        cons = e1["consolidacao"]
        assert cons["fingerprint"] and cons["clusters"]
        assert set(cons["clusters"]) == sere.ORGANOS
    finally:
        _restaurar_runtime(tmp, antigo)


@teste
def segundo_julgamento_pz_ratificado():
    """2º julgamento (mensagem de Lucas 2026-12-25): PZ-005..015."""
    cat = sere.carregar_catalogo()
    por_id = {a["id"]: a for a in cat["artefatos"]}
    # ratificação dos veredictos restantes do 1º julgamento (D2, D3, D6)
    for aid in ("SERE-PZ-005", "SERE-PZ-006", "SERE-PZ-007"):
        assert por_id[aid]["status"] == "absorvido", aid
    ess5 = por_id["SERE-PZ-005"]["essencia"]
    assert "grafos" in ess5.lower() and "CEREBRO" in ess5
    assert por_id["SERE-PZ-005"]["parametros"]["shaders_wgsl"] == 2
    # doutrina computacional nativa: independência absorvida; identidade declarativa
    ess9 = por_id["SERE-PZ-009"]["essencia"]
    for parte in ("não precisa", "não depende", "não utiliza"):
        assert parte in ess9, parte
    assert por_id["SERE-PZ-010"]["status"] == "declarativo"
    assert por_id["SERE-PZ-011"]["status"] == "declarativo"
    # TAGs, Gnoxs e entropia sistêmica generativa
    tags = por_id["SERE-PZ-012"]["nome"].lower()
    for tag in ("autonomia", "autoconhecimento", "auto sabedoria",
                "auto validação"):
        assert tag in tags, tag
    assert "Gnoxs" in por_id["SERE-PZ-013"]["nome"]
    assert "SHA-256" in por_id["SERE-PZ-013"]["essencia"]
    assert "Fisher-Yates" in por_id["SERE-PZ-014"]["essencia"]
    # o reforço doutrinal está no campo doutrina do catálogo
    assert "supercomputador" in cat["doutrina"] and "Gnoxs" in cat["doutrina"]


@teste
def linshine_procedencia_end_to_end():
    """Auditoria autônoma end-to-end refutou o 1º veredito sobre LineShine."""
    cat = sere.carregar_catalogo()
    por_id = {a["id"]: a for a in cat["artefatos"]}
    pz8 = por_id["SERE-PZ-008"]
    assert pz8["status"] == "absorvido"
    assert "top500.org" in pz8["origem_path"], "fonte primária na origem"
    ess = pz8["essencia"].lower()
    assert "2,198" in ess and "13.789.440" in ess
    assert "top500" in ess and "junho 2026" in ess
    assert "refutou o veredito anterior" in ess
    # correção registrada em PZ-002 sem apagar o histórico
    pz2 = por_id["SERE-PZ-002"]
    assert "REFUTADO" in pz2["essencia"] and "PZ-008" in pz2["essencia"]
    assert "nada é apagado" in pz2["traducao_eva"]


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
