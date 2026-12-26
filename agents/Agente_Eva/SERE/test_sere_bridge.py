#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Suíte standalone da Ponte SERE (stdlib, sem rede)."""

import json
import shutil
import sys
import tempfile
from pathlib import Path

AQUI = Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI))

import sere_bridge as ponte  # noqa: E402

TESTES = []


def teste(fn):
    TESTES.append(fn)
    return fn


def _recusa(fn):
    try:
        fn()
    except ponte.RecusaPonte:
        return
    raise AssertionError("operação deveria ter sido recusada")


def _fixture():
    tmp = Path(tempfile.mkdtemp(prefix="ponte-sere-"))
    (tmp / "origem.md").write_text("fonte real\n", encoding="utf-8")
    (tmp / "asset.glb").write_bytes(b"glTF-fixture")
    (tmp / "preview.png").write_bytes(b"png-fixture")
    convite = ponte.criar_convite(
        origem_path="origem.md",
        artefato="SERE-TESTE-001",
        especie="fixture",
        parametros={"teto_tris_lod0": 3500},
        raiz=tmp,
    )
    nomeado = ponte.nomear_convite(
        convite, db_path=tmp / "bercario.db", rotulo="asset/fixture"
    )
    veredito = {
        "fingerprint_convite": nomeado["fingerprint"],
        "nome_oficial": nomeado["nascimento"]["nome_oficial"],
        "glb": "asset.glb",
        "sha_glb": ponte.sha256_bytes(b"glTF-fixture"),
        "preview": "preview.png",
        "sha_preview": ponte.sha256_bytes(b"png-fixture"),
        "medicao": {
            "tris_lod0": 1000,
            "lod_tris": [1000, 500, 250, 125],
            "materiais": 1,
            "textura_max_px": 512,
            "pivo_na_base": True,
        },
        "veredito": "aprovado",
        "olho_de_lucas": "aprovado no G100 (fixture de teste)",
    }
    return tmp, convite, nomeado, veredito


@teste
def procedencia_recalcula_bytes_e_recusa_placeholder():
    tmp, convite, _, _ = _fixture()
    try:
        assert convite["blob_sha"] == ponte.sha256_bytes(b"fonte real\n")
        _recusa(lambda: ponte.criar_convite(
            origem_path="origem.md", artefato="X", especie="fixture",
            raiz=tmp, blob_sha_esperado="sha256-da-issue-542"))
        _recusa(lambda: ponte.criar_convite(
            origem_path="origem.md", artefato="X", especie="fixture",
            raiz=tmp, blob_sha_esperado="0" * 64))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


@teste
def doutrina_nao_causa_auto_recusa():
    tmp, convite, _, _ = _fixture()
    try:
        assert "daemon" in convite["proibido"]
        assert convite["execucao"]["daemon"] is False
        ponte.validar_operacao({
            "acao": "preparar_asset_forge",
            "parametros": {},
            "execucao": dict(ponte.EXECUCAO),
            "proibido": ["daemon", "rede", "economia"],
        })
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


@teste
def operacao_proibida_e_flag_de_execucao_recusam():
    _recusa(lambda: ponte.validar_operacao({
        "acao": "rodar daemon", "parametros": {}}))
    _recusa(lambda: ponte.validar_operacao({
        "acao": "preparar", "parametros": {},
        "execucao": {**ponte.EXECUCAO, "rede": True}}))


@teste
def caminho_fora_da_raiz_recusa():
    tmp, _, _, _ = _fixture()
    try:
        _recusa(lambda: ponte.criar_convite(
            origem_path="../fora.md", artefato="X", especie="fixture", raiz=tmp))
        _recusa(lambda: ponte.criar_convite(
            origem_path="/etc/passwd", artefato="X", especie="fixture", raiz=tmp))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


@teste
def nascimento_via_nomear_e_idempotente():
    tmp, convite, nomeado, _ = _fixture()
    try:
        repetido = ponte.nomear_convite(
            convite, db_path=tmp / "bercario.db", rotulo="asset/fixture")
        assert nomeado["nascimento"]["via_nomear"] is True
        assert repetido["nascimento"]["nome_oficial"] == \
            nomeado["nascimento"]["nome_oficial"]
        assert repetido["nascimento"]["ja_existia"] is True
        assert 0 <= nomeado["nascimento"]["slot"] < 1_005_000_000
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


@teste
def convite_adulterado_recusa_antes_do_nomear():
    tmp, convite, _, _ = _fixture()
    try:
        adulterado = dict(convite)
        adulterado["especie"] = "outra"
        _recusa(lambda: ponte.nomear_convite(
            adulterado, db_path=tmp / "outro.db", rotulo="asset/outra"))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


@teste
def veredito_exige_glb_preview_e_hashes_reais():
    tmp, _, nomeado, veredito = _fixture()
    try:
        memoria = ponte.validar_veredito(nomeado, veredito, raiz=tmp)
        assert memoria["veredito"] == "aprovado"
        ruim = dict(veredito, sha_glb="0" * 64)
        _recusa(lambda: ponte.validar_veredito(nomeado, ruim, raiz=tmp))
        ruim = dict(veredito, preview="ausente.png")
        _recusa(lambda: ponte.validar_veredito(nomeado, ruim, raiz=tmp))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


@teste
def medicao_teto_lod_material_textura_e_pivo_recusam():
    tmp, _, nomeado, veredito = _fixture()
    try:
        for campo, valor in (
            ("tris_lod0", 3501),
            ("lod_tris", [1000, 1000, 250, 125]),
            ("materiais", 2),
            ("textura_max_px", 1024),
            ("pivo_na_base", False),
        ):
            ruim = json.loads(json.dumps(veredito))
            ruim["medicao"][campo] = valor
            if campo == "tris_lod0":
                ruim["medicao"]["lod_tris"][0] = valor
            _recusa(lambda ruim=ruim: ponte.validar_veredito(
                nomeado, ruim, raiz=tmp))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


@teste
def aprovacao_sem_olho_e_recusa_sem_motivo_recusam():
    tmp, _, nomeado, veredito = _fixture()
    try:
        _recusa(lambda: ponte.validar_veredito(
            nomeado, dict(veredito, olho_de_lucas=""), raiz=tmp))
        _recusa(lambda: ponte.validar_veredito(
            nomeado,
            dict(veredito, veredito="recusado", motivo="", olho_de_lucas=""),
            raiz=tmp))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


@teste
def sincronizacao_idempotente_e_atomica():
    tmp, _, nomeado, veredito = _fixture()
    try:
        estado = tmp / "estado.json"
        primeira = ponte.sincronizar_veredito(
            nomeado, veredito, estado_path=estado, raiz=tmp)
        segunda = ponte.sincronizar_veredito(
            nomeado, veredito, estado_path=estado, raiz=tmp)
        doc = json.loads(estado.read_text(encoding="utf-8"))
        assert primeira["ja_existia"] is False
        assert segunda["ja_existia"] is True
        assert len(doc["memorias"]) == 1
        assert not list(tmp.glob("estado.json.*.lock"))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


@teste
def ponte_sem_imports_de_rede():
    fonte = (AQUI / "sere_bridge.py").read_text(encoding="utf-8")
    for proibido in ("import socket", "import urllib", "import requests",
                     "import http.client", "import ftplib"):
        assert proibido not in fonte


if __name__ == "__main__":
    falhas = 0
    for fn in TESTES:
        try:
            fn()
            print(f"ok    {fn.__name__}")
        except AssertionError as exc:
            falhas += 1
            print(f"FALHA {fn.__name__}: {exc}")
        except Exception as exc:  # noqa: BLE001
            falhas += 1
            print(f"ERRO  {fn.__name__}: {type(exc).__name__}: {exc}")
    print(f"\n{len(TESTES)} testes, {len(TESTES) - falhas} verdes, {falhas} falhas")
    sys.exit(1 if falhas else 0)
