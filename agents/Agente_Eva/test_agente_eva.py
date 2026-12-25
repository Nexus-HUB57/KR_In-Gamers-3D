#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Testes da Agente Eva e da Maternidade de Tokens.

Roda com pytest (pytest test_agente_eva.py -v) ou standalone
(python3 test_agente_eva.py) — sem dependências externas.
"""

from __future__ import annotations

import json
import os
import shutil
import sys
import tempfile
import time

AQUI = os.path.dirname(os.path.abspath(__file__))
if AQUI not in sys.path:
    sys.path.insert(0, AQUI)

import agente_eva as eva  # noqa: E402


def _bercario_tmp() -> tuple:
    pasta = tempfile.mkdtemp(prefix="eva-test-")
    b = eva.Bercario(os.path.join(pasta, "bercario.db"))
    return b, pasta


# =====================================================================
# 1. BANCOS GENÉTICOS
# =====================================================================

def test_bancos_tamanhos_e_unicidade():
    assert len(eva.PREFIXOS) == 256 and len(set(eva.PREFIXOS)) == 256
    assert len(eva.TEMAS) == 64 and len(set(eva.TEMAS)) == 64
    assert len(eva.RADICAIS) == 1024 and len(set(eva.RADICAIS)) == 1024
    assert len(eva.SUFXOS) == 256 and len(set(eva.SUFXOS)) == 256
    assert len(eva.LIGACOES) == 32 and len(set(eva.LIGACOES)) == 32


def test_bancos_fonotatica_e_familias():
    for gene in eva.PREFIXOS + eva.RADICAIS:
        assert eva.fonotatica_ok(gene), gene
    for fam in eva.FAM_PREFIXOS + eva.FAM_RADICAIS + eva.FAM_TEMAS:
        assert fam in {"dev", "cri", "uni"}
    assert all(f == "uni" for f in eva.FAM_LIGACOES)
    fam_set = set(eva.FAM_SUFXOS)
    assert fam_set <= {"dev", "cri", "uni"}


def test_capacidade_e_2_potencia_40():
    assert eva.CAPACIDADE_ERA == 1_099_511_627_776
    assert eva.CAPACIDADE_ERA == (1 << 40)
    cap = eva.Maternidade.__new__(eva.Maternidade)  # capacidade não precisa de db
    # capacidade() consulta quota do berçário; testar matemática pura:
    alcance = eva._alcance_diario(eva.QUOTA_ALVO_DIARIA)
    assert alcance > eva.QUOTA_ALVO_DIARIA
    dias_era = eva.CAPACIDADE_ERA // alcance
    assert 1000 < dias_era < 1200  # ~1094 dias (~3 anos) com margem de correção
    anos_total = eva.CAPACIDADE_TOTAL / eva.QUOTA_ALVO_DIARIA / 365.25
    assert anos_total > 100_000  # autonomia secular a 1B/dia


# =====================================================================
# 2. FEISTEL — A BIJEÇÃO
# =====================================================================

def test_feistel_roundtrip_aleatorio():
    import random as _r
    rng = _r.Random("eva-feistel-test")
    for _ in range(2000):
        i = rng.randrange(1 << 40)
        p = eva.feistel_permutar(i)
        assert 0 <= p < (1 << 40)
        assert eva.feistel_inverter(p) == i


def test_feistel_sem_colisoes_em_amostra():
    vistos = set()
    for i in range(0, 60_000, 7):
        p = eva.feistel_permutar(i & eva.MASCARA_40)
        assert p not in vistos, f"colisão em i={i}"
        vistos.add(p)


# =====================================================================
# 3. FORJA — DETERMINISMO, FORMAS, CLASSIFICAÇÃO
# =====================================================================

def test_forja_deterministica():
    a = eva.forjar(42)
    b = eva.forjar(42)
    assert a["token"] == b["token"]
    assert a["genoma"] == b["genoma"]
    assert a["fingerprint"] == b["fingerprint"]


def test_formas_distinguiveis():
    for i in range(0, 20_000):
        n = eva.forjar(i)
        assert eva._assinatura_forma(n["token"]) == n["forma"], (
            i, n["token"], n["forma"], eva._assinatura_forma(n["token"])
        )


def test_hibrido_recomputavel():
    total = hib = 0
    for i in range(0, 5_000):
        n = eva.forjar(i)
        esperado = len(set(n["familias"])) >= 2
        assert n["hibrido"] == esperado
        total += 1
        hib += 1 if n["hibrido"] else 0
    assert hib / total > 0.50  # a maternidade é majoritariamente híbrida


def test_era_escapamento():
    n0 = eva.forjar(1)
    n1 = eva.forjar((1 << 40) + 1)
    assert n0["era"] == 0 and n1["era"] == 1
    assert n0["token"] != n1["token"]  # a era marca o filho
    selos1 = eva.avaliar_selos(n1)
    assert selos1["comprimento"] is True


# =====================================================================
# 4. SETE SELOS — NINGUÉM NASCE IMPERFEITO
# =====================================================================

def test_sete_selos_em_amostra_grande():
    for i in range(0, 8_000):
        n = eva.forjar(i)
        selos = eva.avaliar_selos(n)
        reprovados = [k for k, v in selos.items() if not v]
        assert not reprovados, (i, n["token"], reprovados)
        assert len(n["token"]) <= 24  # era 0
        assert n["token"].isascii()


def test_selos_reprovam_efeitos():
    n = eva.forjar(0)
    selos = eva.avaliar_selos(n)
    assert set(selos) == set(eva.SELOS_NOMES)


# =====================================================================
# 5. CUNHAGEM — UNICIDADE CUMULATIVA PROVADA
# =====================================================================

def test_unicidade_cumulativa_entre_dias():
    b, pasta = _bercario_tmp()
    try:
        m = eva.Maternidade(b)
        tokens = set()
        total = 0
        for dia in range(3):
            res = m.cunhar_dia(dia, quota=20_000, persistir=True)
            assert res["cunhados"] == 20_000
            assert res["deficit"] == 0
            total += res["cunhados"]
        # unicidade cumulativa: cada filho único nos 3 dias
        for dia in range(3):
            for _, token, _fp in b.tokens_do_dia(dia):
                assert token not in tokens, f"COLISÃO CUMULATIVA: {token}"
                tokens.add(token)
        assert len(tokens) == total == 60_000
        # cumulativo monotônico
        eps = b.epocas()
        assert [e[0] for e in eps] == [0, 1, 2]
        assert eps[0][-1] == 20_000 and eps[1][-1] == 40_000
        assert eps[2][-1] == 60_000
    finally:
        shutil.rmtree(pasta, ignore_errors=True)


def test_quota_imutavel_no_bercario():
    b, pasta = _bercario_tmp()
    try:
        m = eva.Maternidade(b)
        m.cunhar_dia(0, quota=5_000, persistir=True)
        try:
            m.cunhar_dia(1, quota=7_000, persistir=True)
            raise AssertionError("quota divergente deveria ser recusada")
        except ValueError:
            pass
    finally:
        shutil.rmtree(pasta, ignore_errors=True)


def test_dominios_diarios_disjuntos():
    b, pasta = _bercario_tmp()
    try:
        m = eva.Maternidade(b)
        m.cunhar_dia(0, quota=10_000, persistir=True)
        m.cunhar_dia(1, quota=10_000, persistir=True)
        idx0 = {r[0] for r in b.tokens_do_dia(0)}
        idx1 = {r[0] for r in b.tokens_do_dia(1)}
        assert idx0.isdisjoint(idx1)  # nenhum índice nasce duas vezes
    finally:
        shutil.rmtree(pasta, ignore_errors=True)


# =====================================================================
# 6. AUDITORIA, REENCARNAÇÃO E CERTIDÃO
# =====================================================================

def test_verificar_dia_saude_total():
    b, pasta = _bercario_tmp()
    try:
        m = eva.Maternidade(b)
        m.cunhar_dia(0, quota=10_000, persistir=True)
        aud = m.verificar_dia(0, amostras=512)
        assert aud["saude"] == 100.0
        assert aud["concordantes"] == aud["amostras"]
    finally:
        shutil.rmtree(pasta, ignore_errors=True)


def test_reencarnacao_byte_a_byte():
    b, pasta = _bercario_tmp()
    try:
        m = eva.Maternidade(b)
        m.cunhar_dia(0, quota=8_000, persistir=True)
        m.cunhar_dia(1, quota=8_000, persistir=True)
        antes = {idx: fp for dia in (0, 1)
                 for idx, _, fp in b.tokens_do_dia(dia)}
        rel = m.reencarnar(0, 1)
        depois = {idx: fp for dia in (0, 1)
                  for idx, _, fp in b.tokens_do_dia(dia)}
        assert rel["divergencias"] == 0
        assert rel["veredito"].startswith("reencarnacao identica")
        assert antes == depois  # determinismo byte-a-byte
    finally:
        shutil.rmtree(pasta, ignore_errors=True)


def test_certidao_completa():
    b, pasta = _bercario_tmp()
    try:
        m = eva.Maternidade(b)
        m.cunhar_dia(0, quota=10_000, persistir=True)
        cert = m.certidao(0, 42)
        assert cert["dia"] == 0 and cert["slot"] == 42
        assert cert["universal"] is True
        assert cert["registrada_no_bercario"] is True
        assert set(cert["selos"]) == set(eva.SELOS_NOMES)
        assert cert["data_nascimento"] == "2026-01-01"
        gen = cert["genoma"]
        reconstruido = (
            gen["prefixo"] + gen["tema"] + gen["ligacao"]
            + gen["radical"] + gen["sufixo"]
        )
        token_id = cert["token"]
        if cert["forma"] != "id_canon":
            for sep in "_-.":
                token_id = token_id.replace(sep, "")
        assert token_id.lower() == reconstruido
    finally:
        shutil.rmtree(pasta, ignore_errors=True)


# =====================================================================
# 7. THROUGHPUT — O RITMO DE 1 BILHÃO POR DIA
# =====================================================================

def test_throughput_forja_acima_de_1b_por_dia():
    n = 120_000
    t0 = time.perf_counter()
    for i in range(n):
        eva.forjar(i)
    dt = time.perf_counter() - t0
    rate = n / dt
    print(f"\n[throughput] {rate:,.0f} cunhagens/s "
          f"(necessário p/ 1B/dia: {eva.QUOTA_ALVO_DIARIA / 86400:,.2f}/s)")
    assert rate > 34_000  # >= 3x o ritmo exigido (11.574,07/s)


def test_persistencia_lote_rapida():
    b, pasta = _bercario_tmp()
    try:
        m = eva.Maternidade(b)
        t0 = time.perf_counter()
        res = m.cunhar_dia(0, quota=50_000, persistir=True)
        dt = time.perf_counter() - t0
        print(f"\n[persist] 50k nascimentos com selos+ledger em {dt:.2f}s")
        assert res["cunhados"] == 50_000
        assert dt < 60  # folga ampla
    finally:
        shutil.rmtree(pasta, ignore_errors=True)


# =====================================================================
# 8. ÓRGÃOS DA FUSÃO — HIPÓCAMPO, CEREBELO, rRNA, IMUNE
# =====================================================================

def _hipocampo_tmp() -> tuple:
    pasta = tempfile.mkdtemp(prefix="eva-mem-")
    h = eva.Hipocampo(os.path.join(pasta, "memoria.jsonl"))
    return h, pasta


def test_hipocampo_lembrar_e_buscar():
    h, pasta = _hipocampo_tmp()
    try:
        h.lembrar("missao", "cunhar quota de um bilhao de tokens no dia 0")
        h.lembrar("evento", "auditoria de integridade aprovada com saude 100")
        h.lembrar("receita", "o berçário sqlite usa WAL e lotes de cinquenta mil")
        res = h.buscar("bilhao de tokens", k=3)
        assert res, "hipocampo não lembrou de nada"
        assert any("bilhao" in r["texto"] for r in res)
        stats = h.consolidar()
        assert stats["memorias"] == 3
    finally:
        shutil.rmtree(pasta, ignore_errors=True)


def test_hipocampo_recarrega_do_disco():
    pasta = tempfile.mkdtemp(prefix="eva-mem-")
    try:
        caminho = os.path.join(pasta, "memoria.jsonl")
        h1 = eva.Hipocampo(caminho)
        h1.lembrar("nota", "persistencia episodica entre reinos")
        h2 = eva.Hipocampo(caminho)  # reencarnação da memória
        assert h2.consolidar()["memorias"] == 1
        assert h2.buscar("persistencia episodica")
    finally:
        shutil.rmtree(pasta, ignore_errors=True)


def test_cerebelo_porta_estrutural():
    c = eva.Cerebelo()
    obj, reparos = c.porta({"a": "7", "b": None}, {"a": "int"})
    assert obj["a"] == 7 and reparos
    obj2, reparos2 = c.porta({"x": True}, {"x": "int"})
    assert obj2["x"] == 1


def test_rrna_auto_cura():
    h, pasta = _hipocampo_tmp()
    try:
        r = eva.RRNA(h)
        tentativas = {"n": 0}

        def flaky(lote=10):
            tentativas["n"] += 1
            if tentativas["n"] < 3:
                raise RuntimeError("falha simulada do parto")
            return "filho saudavel"

        resultado = r.executar(flaky, lote=16)
        assert resultado == "filho saudavel"
        assert len(r.mutacoes) == 2  # duas mutações antes de curar
        assert tentativas["n"] == 3
    finally:
        shutil.rmtree(pasta, ignore_errors=True)


def test_sistema_imune_recusa_epistemica():
    b, pasta = _bercario_tmp()
    try:
        m = eva.Maternidade(b)
        im = eva.SistemaImune(m)
        assert im.recusar_se_inseguro(0.50) is not None
        assert im.recusar_se_inseguro(0.99) is None
        m.cunhar_dia(0, quota=2_000, persistir=True)
        aud = im.auditar_dia(0, amostras=256)
        assert aud["saude"] == 100.0
    finally:
        shutil.rmtree(pasta, ignore_errors=True)


# =====================================================================
# 9. AGENTE EVA — FUSÃO COMPLETA
# =====================================================================

def test_agente_eva_ferramentas_e_fundir():
    pasta = tempfile.mkdtemp(prefix="eva-ag-")
    try:
        eva_inst = eva.AgenteEva(
            caminho_bercario=os.path.join(pasta, "b.db"),
            diretorio_runtime=pasta, quota=10_000,
        )
        ferr = eva_inst.ferramentas()
        nomes = [f["nome"] for f in ferr]
        assert "eva_cunhar" in nomes and "eva_certidao" in nomes
        orgaos = eva_inst.fundir()
        nomes_orgaos = {o["orgao"] for o in orgaos}
        assert "Maternidade" in nomes_orgaos
        assert "Sistema Imune" in nomes_orgaos
        assert "Hipocampo" in nomes_orgaos
    finally:
        shutil.rmtree(pasta, ignore_errors=True)


def test_agente_eva_despacho_stateless():
    pasta = tempfile.mkdtemp(prefix="eva-ag-")
    try:
        eva_inst = eva.AgenteEva(
            caminho_bercario=os.path.join(pasta, "b.db"),
            diretorio_runtime=pasta, quota=5_000,
        )
        cap = eva_inst.chamar("eva_capacidade")
        assert cap["nascimentos_por_era"] == (1 << 40)
        res = eva_inst.chamar("eva_cunhar", dia=0)
        assert res["cunhados"] == 5_000
        cert = eva_inst.chamar("eva_certidao", dia=0, slot=7)
        assert cert["universal"] is True
        desconhecida = eva_inst.chamar("ferramenta_inexistente")
        assert desconhecida["erro"] == "ferramenta_desconhecida"
    finally:
        shutil.rmtree(pasta, ignore_errors=True)


def test_agente_eva_pulso_diario_completo():
    pasta = tempfile.mkdtemp(prefix="eva-pulso-")
    try:
        eva_inst = eva.AgenteEva(
            caminho_bercario=os.path.join(pasta, "b.db"),
            diretorio_runtime=pasta, quota=5_000,
        )
        rel = eva_inst.pulso_diario(0)
        assert rel["cunhagem"]["cunhados"] == 5_000
        assert rel["auditoria"]["saude"] == 100.0
        assert rel["recusa_epistemica"] is None
        assert all(t["feito"] for t in rel["todos"])
        # relatórios emitidos
        arq_json = os.path.join(pasta, "relatorios", "pulso_dia_000000.json")
        arq_md = os.path.join(pasta, "relatorios", "pulso_dia_000000.md")
        assert os.path.exists(arq_json) and os.path.exists(arq_md)
        with open(arq_json, "r", encoding="utf-8") as f:
            salvo = json.load(f)
        assert salvo["cunhagem"]["cumulativo"] == 5_000
        # segundo dia: memória lembra do primeiro
        rel2 = eva_inst.pulso_diario(1)
        assert rel2["cunhagem"]["cumulativo"] == 10_000
        tipos = rel2["memoria"]["por_tipo"]
        assert tipos.get("cunhagem", 0) >= 2
    finally:
        shutil.rmtree(pasta, ignore_errors=True)


def test_agente_eva_intérprete_conversacional():
    pasta = tempfile.mkdtemp(prefix="eva-conv-")
    try:
        eva_inst = eva.AgenteEva(
            caminho_bercario=os.path.join(pasta, "b.db"),
            diretorio_runtime=pasta, quota=5_000,
        )
        resp = eva_inst._interpretar("capacidade da maternidade")
        assert resp["nascimentos_por_era"] == (1 << 40)
        resp2 = eva_inst._interpretar("cunhar dia 0")
        assert resp2["cunhados"] == 5_000
        resp3 = eva_inst._interpretar("certidao dia 0 slot 3")
        assert resp3["slot"] == 3
        resp4 = eva_inst._interpretar("fundir os orgaos")
        assert "orgaos" in resp4
    finally:
        shutil.rmtree(pasta, ignore_errors=True)


# =====================================================================
# 10. CLI SMOKE
# =====================================================================

def test_cli_capacidade():
    import subprocess
    r = subprocess.run(
        [sys.executable, os.path.join(AQUI, "agente_eva.py"), "capacidade"],
        capture_output=True, text=True, timeout=120,
    )
    assert r.returncode == 0, r.stderr
    saida = json.loads(r.stdout)
    assert saida["quota_alvo_dia"] == 1_000_000_000
    assert saida["cunhagens_por_segundo_necessarias"] > 11_000


def test_cli_cunhar_e_certidao():
    import subprocess
    pasta = tempfile.mkdtemp(prefix="eva-cli-")
    db = os.path.join(pasta, "b.db")
    try:
        r = subprocess.run(
            [sys.executable, os.path.join(AQUI, "agente_eva.py"),
             "--db", db, "cunhar", "--dia", "0", "--quota", "20000"],
            capture_output=True, text=True, timeout=300,
        )
        assert r.returncode == 0, r.stderr
        res = json.loads(r.stdout)
        assert res["cunhados"] == 20_000
        r2 = subprocess.run(
            [sys.executable, os.path.join(AQUI, "agente_eva.py"),
             "--db", db, "certidao", "--dia", "0", "--slot", "9"],
            capture_output=True, text=True, timeout=120,
        )
        assert r2.returncode == 0, r2.stderr
        cert = json.loads(r2.stdout)
        assert cert["registrada_no_bercario"] is True
    finally:
        shutil.rmtree(pasta, ignore_errors=True)


# =====================================================================
# RUNNER STANDALONE (sem pytest)
# =====================================================================

def main() -> int:
    testes = [(nome, fn) for nome, fn in sorted(globals().items())
              if nome.startswith("test_") and callable(fn)]
    falhas = 0
    t0 = time.perf_counter()
    for nome, fn in testes:
        ti = time.perf_counter()
        try:
            fn()
            print(f"PASS {nome} ({time.perf_counter() - ti:.2f}s)")
        except AssertionError as e:
            falhas += 1
            print(f"FAIL {nome}: {e}")
        except Exception as e:  # noqa: BLE001
            falhas += 1
            print(f"ERROR {nome}: {type(e).__name__}: {e}")
    dt = time.perf_counter() - t0
    print(f"\n{len(testes) - falhas}/{len(testes)} testes em {dt:.1f}s")
    return 1 if falhas else 0


if __name__ == "__main__":
    sys.exit(main())
