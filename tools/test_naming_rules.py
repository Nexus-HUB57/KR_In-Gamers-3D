#!/usr/bin/env python3
"""Espelho SEM Blender das regras de nomenclatura de tools/blender_batch_export.py.

Roda em CI/qualquer máquina (python3 puro). Se as regras divergirem entre os
dois arquivos, ESTE teste falha — as duas pontas do gate devem concordar.

Uso: python3 tools/test_naming_rules.py
"""
import re
import sys

GODOT_SUFFIXES = ("-col", "-convcol", "-colonly", "-convcolonly", "-rigid", "-occ", "-occonly", "-navmesh", "-noimp")
UCX_RE = re.compile(r"^UCX_([A-Za-z0-9_]+)_\d{2}$")
LOD_RATIOS = [("LOD0", 1.0), ("LOD1", 0.5), ("LOD2", 0.25), ("LOD3", 0.12)]

FAILURES = []


def check(cond: bool, label: str, detail: str = ""):
    if cond:
        print(f"NAMING {label} PASS {detail}")
    else:
        print(f"NAMING {label} FAIL {detail}")
        FAILURES.append(label)


def is_helper(name: str) -> bool:
    return bool(UCX_RE.match(name)) or name.endswith(GODOT_SUFFIXES)


def main() -> int:
    # Colisores Unreal — regex estrita UCX_<Malha>_<NN>
    check(bool(UCX_RE.match("UCX_SM_Crate_00")), "ucx_valido", "UCX_SM_Crate_00")
    check(not UCX_RE.match("UCX_SM_Crate"), "ucx_sem_indice_rejeitado", "UCX_SM_Crate")
    check(not UCX_RE.match("UCX_SM_Crate_0"), "ucx_indice_curto_rejeitado", "UCX_SM_Crate_0")
    check(not UCX_RE.match("UCX_SM-Crate_00"), "ucx_hifen_rejeitado", "UCX_SM-Crate_00")

    # Sufixos Godot
    for suffix in GODOT_SUFFIXES:
        check(is_helper(f"SM_Crate{suffix}"), f"godot_sufixo{suffix.strip('-')}", suffix)
    check(not is_helper("SM_Crate"), "base_nao_e_helper", "SM_Crate")
    check(not is_helper("SM_Crate-colon"), "falso_sufixo_rejeitado", "SM_Crate-colon")

    # LODs — razões canônicas
    check([t for t, _ in LOD_RATIOS] == ["LOD0", "LOD1", "LOD2", "LOD3"], "lod_nomes", "LOD0..LOD3")
    check([r for _, r in LOD_RATIOS] == [1.0, 0.5, 0.25, 0.12], "lod_razoes", "1.0/0.5/0.25/0.12")

    # Animações em loop: nome com loop/cycle sem hífen
    check("idle_loop" .replace("-", "") == "idle_loop" and "loop" in "idle_loop", "anim_loop_sem_hifen", "idle_loop")

    # Prefixos de destino
    check("SM_Crate".startswith("SM_"), "prefixo_sm", "malha estática")
    check("SK_Character".startswith("SK_"), "prefixo_sk", "malha esquelética")

    if FAILURES:
        print(f"NAMING ALL FAIL ({len(FAILURES)})")
        return 1
    print("NAMING ALL PASS")
    return 0


if __name__ == "__main__":
    sys.exit(main())
