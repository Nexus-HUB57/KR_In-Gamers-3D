#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Ponte SERE -> Forge3D -> KR.

Adaptador manual e offline entre procedência, Maternidade da EVA e
veredito medido. A ponte NÃO modela, NÃO exporta GLB e NÃO declara asset
pronto: ela recusa atravessar sem hash real recalculado, nascimento pelo
``nomear`` single-writer e, no retorno, GLB/preview com SHA recalculado,
medição estruturada e veredito explícito de Lucas.

Só biblioteca padrão. Sem rede, daemon, GPU ou economia.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
import tempfile
from pathlib import Path

AQUI = Path(__file__).resolve().parent
RAIZ_REPO = AQUI.parents[2]
sys.path.insert(0, str(AQUI.parent))

from agente_eva import Bercario  # noqa: E402

VERSAO = "1.0.0"
EXECUCAO = {
    "runtime": "stdlib Python 3, uma máquina",
    "gpu": False,
    "rede": False,
    "daemon": False,
    "supercomputador": False,
    "llm_chamada": False,
    "economia": False,
    "segredo": False,
}
# A lista é metadado de governança. Ela nunca é varrida como se fosse uma
# ordem operacional; a trava examina somente campos de ação/destino.
TERMOS_OPERACIONAIS_PROIBIDOS = (
    "economia", "btc", "bitcoin", "bait", "ftok", "wif", "psbt",
    "wallet", "custodia", "custódia", "daemon", "cron", "schedule",
    "socket", "http://", "https://",
)
_HASH_RE = re.compile(r"^[0-9a-f]{64}$")
_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$")


class RecusaPonte(Exception):
    """Recusa nomeada da Ponte SERE; nada é persistido."""


def hash_canonico(obj) -> str:
    payload = json.dumps(
        obj, ensure_ascii=False, sort_keys=True, separators=(",", ":")
    ).encode("utf-8")
    return hashlib.sha256(payload).hexdigest()


def sha256_bytes(dados: bytes) -> str:
    return hashlib.sha256(dados).hexdigest()


def _validar_hash(nome: str, valor) -> str:
    valor = str(valor or "").lower()
    if not _HASH_RE.fullmatch(valor):
        raise RecusaPonte(f"{nome} deve ser SHA-256 hex de 64 caracteres")
    return valor


def caminho_confinado(raiz: Path, caminho_relativo: str) -> Path:
    """Resolve um caminho relativo sem permitir fuga da raiz declarada."""
    bruto = str(caminho_relativo or "").strip()
    if not bruto or Path(bruto).is_absolute():
        raise RecusaPonte("caminho deve ser relativo e não vazio")
    raiz_resolvida = Path(raiz).resolve()
    alvo = (raiz_resolvida / bruto).resolve()
    try:
        alvo.relative_to(raiz_resolvida)
    except ValueError as exc:
        raise RecusaPonte(f"caminho fora da raiz permitida: {bruto}") from exc
    return alvo


def _hash_arquivo_confinado(raiz: Path, caminho_relativo: str, rotulo: str) -> str:
    alvo = caminho_confinado(raiz, caminho_relativo)
    if not alvo.is_file():
        raise RecusaPonte(f"{rotulo} não encontrado: {caminho_relativo}")
    return sha256_bytes(alvo.read_bytes())


def validar_execucao(pedido: dict) -> None:
    execucao = pedido.get("execucao", EXECUCAO)
    if not isinstance(execucao, dict):
        raise RecusaPonte("execucao deve ser objeto estruturado")
    for chave, esperado in EXECUCAO.items():
        if chave in execucao and execucao[chave] != esperado:
            raise RecusaPonte(
                f"doutrina PZ-009..015 recusou execucao.{chave}={execucao[chave]!r}"
            )


def validar_operacao(pedido: dict) -> None:
    """Examina somente campos que ordenam uma ação.

    Doutrina, lista de proibidos e notas históricas podem citar os termos
    para proibi-los; varrer o JSON inteiro causava auto-recusa.
    """
    validar_execucao(pedido)
    campos = []
    for chave in ("acao", "destino", "operacao"):
        if chave in pedido:
            campos.append(str(pedido[chave]))
    parametros = pedido.get("parametros") or {}
    if not isinstance(parametros, dict):
        raise RecusaPonte("parametros deve ser objeto estruturado")
    for chave, valor in parametros.items():
        if isinstance(valor, str):
            campos.append(f"{chave}={valor}")
    texto = "\n".join(campos).lower()
    for termo in TERMOS_OPERACIONAIS_PROIBIDOS:
        if termo in texto:
            raise RecusaPonte(f"governança recusou operação com termo '{termo}'")


def criar_convite(
    *,
    origem_path: str,
    artefato: str,
    especie: str,
    parametros: dict | None = None,
    raiz: Path = RAIZ_REPO,
    blob_sha_esperado: str | None = None,
) -> dict:
    """Cria convite com procedência recalculada; ainda NÃO reserva nome."""
    if not _ID_RE.fullmatch(str(artefato)):
        raise RecusaPonte("artefato deve ser identificador estruturado")
    if not _ID_RE.fullmatch(str(especie)):
        raise RecusaPonte("especie deve ser identificador estruturado")
    parametros = dict(parametros or {})
    pedido = {
        "acao": "preparar_asset_forge",
        "destino": "forge3d_local",
        "parametros": parametros,
        "execucao": dict(EXECUCAO),
        # Metadado declarativo: citar a proibição não é executá-la.
        "proibido": list(TERMOS_OPERACIONAIS_PROIBIDOS),
    }
    validar_operacao(pedido)
    blob_sha = _hash_arquivo_confinado(raiz, origem_path, "origem")
    if blob_sha_esperado is not None:
        esperado = _validar_hash("blob_sha_esperado", blob_sha_esperado)
        if esperado != blob_sha:
            raise RecusaPonte("procedência recusada: blob_sha não fecha com os bytes")
    base = {
        "versao_ponte": VERSAO,
        "sistema": "PONTE_SERE",
        "estado": "aguardando_nomear",
        "origem_path": origem_path,
        "blob_sha": blob_sha,
        "artefato": artefato,
        "especie": especie,
        "parametros": parametros,
        "execucao": dict(EXECUCAO),
        "proibido": list(TERMOS_OPERACIONAIS_PROIBIDOS),
    }
    # Estado é transição operacional (aguardando -> nomeado), não identidade
    # do convite; nascimento também fica fora do fingerprint de procedência.
    base["fingerprint"] = hash_canonico(
        {k: v for k, v in base.items() if k != "estado"}
    )
    return base


def _verificar_fingerprint_convite(convite: dict) -> None:
    if not isinstance(convite, dict):
        raise RecusaPonte("convite deve ser objeto JSON")
    fingerprint = _validar_hash("fingerprint", convite.get("fingerprint"))
    base = {k: v for k, v in convite.items()
            if k not in ("fingerprint", "nascimento", "estado")}
    if hash_canonico(base) != fingerprint:
        raise RecusaPonte("convite adulterado: fingerprint não fecha")
    validar_operacao({
        "acao": "preparar_asset_forge",
        "destino": "forge3d_local",
        "parametros": convite.get("parametros") or {},
        "execucao": convite.get("execucao") or {},
    })


def nomear_convite(
    convite: dict,
    *,
    db_path: str | Path,
    rotulo: str,
    tipo: str = "asset",
) -> dict:
    """Nascimento oficial pelo único escritor da EVA.

    Idempotente por (tipo, rótulo, fingerprint), conforme o berçário.
    """
    _verificar_fingerprint_convite(convite)
    if tipo not in ("asset", "job", "agente", "variante"):
        raise RecusaPonte(f"tipo de alocação inválido: {tipo}")
    with Bercario(db_path) as bercario:
        certidao = bercario.nomear(tipo, rotulo, convite["fingerprint"])
    nomeado = dict(convite)
    nomeado["estado"] = "nomeado"
    nomeado["nascimento"] = {
        "via_nomear": True,
        "tipo": tipo,
        "rotulo": rotulo,
        "nome_oficial": certidao["token"],
        "dia": certidao["dia"],
        "slot": certidao["slot"],
        "indice": certidao["indice"],
        "fingerprint_certidao": certidao["fingerprint"],
        "ja_existia": certidao["alocacao"]["ja_existia"],
    }
    return nomeado


def validar_veredito(
    convite_nomeado: dict,
    veredito: dict,
    *,
    raiz: Path = RAIZ_REPO,
) -> dict:
    """Valida retorno medido; não aceita declaração sem bytes e preview."""
    _verificar_fingerprint_convite(convite_nomeado)
    nascimento = convite_nomeado.get("nascimento") or {}
    if nascimento.get("via_nomear") is not True or not nascimento.get("nome_oficial"):
        raise RecusaPonte("veredito recusado: convite sem nascimento via nomear")
    if not isinstance(veredito, dict):
        raise RecusaPonte("veredito deve ser objeto JSON")
    if veredito.get("fingerprint_convite") != convite_nomeado["fingerprint"]:
        raise RecusaPonte("veredito recusado: fingerprint do convite divergente")
    if veredito.get("nome_oficial") != nascimento["nome_oficial"]:
        raise RecusaPonte("veredito recusado: nome oficial divergente")
    resultado = veredito.get("veredito")
    if resultado not in ("aprovado", "recusado"):
        raise RecusaPonte("veredito deve ser 'aprovado' ou 'recusado'")
    if resultado == "recusado" and not str(veredito.get("motivo") or "").strip():
        raise RecusaPonte("veredito recusado exige motivo gravado")
    if resultado == "aprovado" and not str(veredito.get("olho_de_lucas") or "").strip():
        raise RecusaPonte("aprovação exige veredito explícito do olho de Lucas")

    glb = str(veredito.get("glb") or "")
    preview = str(veredito.get("preview") or "")
    sha_glb = _validar_hash("sha_glb", veredito.get("sha_glb"))
    sha_preview = _validar_hash("sha_preview", veredito.get("sha_preview"))
    if _hash_arquivo_confinado(raiz, glb, "GLB") != sha_glb:
        raise RecusaPonte("GLB recusado: SHA não fecha com os bytes")
    if _hash_arquivo_confinado(raiz, preview, "preview") != sha_preview:
        raise RecusaPonte("preview recusado: SHA não fecha com os bytes")

    medicao = veredito.get("medicao")
    if not isinstance(medicao, dict):
        raise RecusaPonte("GLB sem medição estruturada é recusado")
    teto = int((convite_nomeado.get("parametros") or {}).get("teto_tris_lod0", 3500))
    tris = medicao.get("tris_lod0")
    if not isinstance(tris, int) or isinstance(tris, bool) or tris <= 0:
        raise RecusaPonte("medicao.tris_lod0 deve ser inteiro positivo")
    if tris > teto:
        raise RecusaPonte(f"teto de triângulos estourado: {tris} > {teto}")
    lod = medicao.get("lod_tris")
    if (not isinstance(lod, list) or len(lod) != 4
            or any(not isinstance(v, int) or isinstance(v, bool) or v <= 0 for v in lod)
            or lod[0] != tris
            or any(lod[i] <= lod[i + 1] for i in range(3))):
        raise RecusaPonte("cadeia LOD deve ter 4 níveis estritamente decrescentes")
    if medicao.get("materiais") != 1:
        raise RecusaPonte("asset da ponte deve ter exatamente 1 material")
    textura = medicao.get("textura_max_px")
    if not isinstance(textura, int) or textura <= 0 or textura > 512:
        raise RecusaPonte("textura_max_px deve estar entre 1 e 512")
    if medicao.get("pivo_na_base") is not True:
        raise RecusaPonte("pivô fora da base é recusado")

    memoria = {
        "artefato": convite_nomeado["artefato"],
        "especie": convite_nomeado["especie"],
        "fingerprint_convite": convite_nomeado["fingerprint"],
        "nome_oficial": nascimento["nome_oficial"],
        "dia": nascimento["dia"],
        "slot": nascimento["slot"],
        "glb": glb,
        "sha_glb": sha_glb,
        "preview": preview,
        "sha_preview": sha_preview,
        "medicao": medicao,
        "veredito": resultado,
        "olho_de_lucas": veredito.get("olho_de_lucas", ""),
        "motivo": veredito.get("motivo", ""),
    }
    memoria["fingerprint"] = hash_canonico(memoria)
    return memoria


def sincronizar_veredito(
    convite_nomeado: dict,
    veredito: dict,
    *,
    estado_path: str | Path,
    raiz: Path = RAIZ_REPO,
) -> dict:
    """Grava memória uma única vez, com lock e troca atômica."""
    memoria = validar_veredito(convite_nomeado, veredito, raiz=raiz)
    estado_path = Path(estado_path)
    estado_path.parent.mkdir(parents=True, exist_ok=True)
    lock_path = estado_path.with_suffix(estado_path.suffix + ".lock")
    try:
        fd = os.open(lock_path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    except FileExistsError as exc:
        raise RecusaPonte("estado da ponte está travado por outro pulso") from exc
    try:
        os.close(fd)
        if estado_path.exists():
            estado = json.loads(estado_path.read_text(encoding="utf-8"))
            if not isinstance(estado, dict) or not isinstance(estado.get("memorias"), list):
                raise RecusaPonte("estado da ponte corrompido: memorias ausente")
        else:
            estado = {"versao_ponte": VERSAO, "memorias": []}
        existente = next(
            (m for m in estado["memorias"]
             if m.get("fingerprint") == memoria["fingerprint"]),
            None,
        )
        if existente is not None:
            return {**existente, "ja_existia": True}
        estado["memorias"].append(memoria)
        fd_tmp, tmp_nome = tempfile.mkstemp(
            prefix=estado_path.name + ".", dir=str(estado_path.parent)
        )
        try:
            with os.fdopen(fd_tmp, "w", encoding="utf-8") as fh:
                json.dump(estado, fh, ensure_ascii=False, indent=2, sort_keys=True)
                fh.write("\n")
                fh.flush()
                os.fsync(fh.fileno())
            os.replace(tmp_nome, estado_path)
        finally:
            if os.path.exists(tmp_nome):
                os.unlink(tmp_nome)
        return {**memoria, "ja_existia": False}
    finally:
        lock_path.unlink(missing_ok=True)


def _ler_json(caminho: str) -> dict:
    return json.loads(Path(caminho).read_text(encoding="utf-8"))


def _escrever_json(caminho: str, obj: dict) -> None:
    Path(caminho).write_text(
        json.dumps(obj, ensure_ascii=False, indent=2, sort_keys=True) + "\n",
        encoding="utf-8",
    )


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(prog="sere_bridge.py")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p = sub.add_parser("pulsar", help="procedência real + nascimento via nomear")
    p.add_argument("--origem", required=True, help="caminho relativo à raiz do repo")
    p.add_argument("--artefato", required=True)
    p.add_argument("--especie", required=True)
    p.add_argument("--rotulo", required=True)
    p.add_argument("--db", required=True, help="berçário SQLite single-writer")
    p.add_argument("--teto-tris", type=int, default=3500)
    p.add_argument("--saida", required=True)

    p = sub.add_parser("sincronizar-veredito", help="valida e grava memória idempotente")
    p.add_argument("--convite", required=True)
    p.add_argument("--veredito", required=True)
    p.add_argument("--estado", required=True)

    args = parser.parse_args(argv)
    try:
        if args.cmd == "pulsar":
            convite = criar_convite(
                origem_path=args.origem,
                artefato=args.artefato,
                especie=args.especie,
                parametros={"teto_tris_lod0": args.teto_tris},
            )
            nomeado = nomear_convite(convite, db_path=args.db, rotulo=args.rotulo)
            _escrever_json(args.saida, nomeado)
            print(json.dumps(nomeado, ensure_ascii=False, indent=2, sort_keys=True))
        else:
            memoria = sincronizar_veredito(
                _ler_json(args.convite),
                _ler_json(args.veredito),
                estado_path=args.estado,
            )
            print(json.dumps(memoria, ensure_ascii=False, indent=2, sort_keys=True))
    except RecusaPonte as exc:
        print(f"RECUSA PONTE SERE: {exc}", file=sys.stderr)
        return 3
    return 0


if __name__ == "__main__":
    sys.exit(main())
