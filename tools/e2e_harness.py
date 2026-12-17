#!/usr/bin/env python3
"""Harness de Engenharia Forge3D — executor consolidado dos 12 gates.

Executa a MESMA sequência do CI (hardwriten/harness.md), valida critérios de
aceite e escreve o status do painel Sandbox+Preview:

    python3 tools/e2e_harness.py --out panel/status.json

Exit 0 = todos verdes; 1 = qualquer vermelho (falha o pipeline).
"""
import argparse
import json
import os
import re
import subprocess
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(ROOT)

FAIL = False


def run(cmd, timeout=1200):
    print(f"\n$ {' '.join(cmd)}")
    t0 = time.time()
    try:
        p = subprocess.run(
            cmd, capture_output=True, text=True, timeout=timeout
        )
    except FileNotFoundError as e:
        print(f"  [SKIP-FATAL] executável ausente: {e}")
        return None, 0.0
    dt = time.time() - t0
    out = (p.stdout or "") + (p.stderr or "")
    sys.stdout.write("\n".join(out.splitlines()[:12]) + "\n")
    return p, dt


SKIP = set()


def gate(idx, name, ok, detail, extra=None):
    global FAIL
    if idx in SKIP:
        print(f"GATE {idx:02d} {name} SKIP declarado ({detail})")
        return {"name": name, "ok": True, "skipped": True,
                "detail": f"pulado declarado: {detail}"}
    status = "PASS" if ok else "FAIL"
    print(f"GATE {idx:02d} {name} {status} {detail}")
    if not ok:
        FAIL = True
    g = {"name": name, "ok": bool(ok), "detail": detail}
    if extra:
        g.update(extra)
    return g


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="panel/status.json")
    ap.add_argument("--skip", default="",
                    help="gates a pular, declarados no status (ex.: 10,11 no CI)")
    args = ap.parse_args()
    global SKIP
    SKIP = {int(x) for x in args.skip.split(",") if x.strip()}

    gates = []
    t_all = time.time()

    # 1 — build núcleo -------------------------------------------------------
    p, _ = run(["cargo", "build"], timeout=900)
    gates.append(gate(1, "build_core", p is not None and p.returncode == 0, "cargo build"))

    # 2 — testes -------------------------------------------------------------
    p, _ = run(["cargo", "test"], timeout=900)
    if p is None:
        tests = {"passed": 0, "failed": -1}
    else:
        passed = sum(int(m) for m in re.findall(r"test result: ok\. (\d+) passed", p.stdout))
        failed = sum(int(m) for m in re.findall(r"test result: FAILED\. (\d+) passed", p.stdout))
        failed += len(re.findall(r"^test .* FAILED$", p.stdout, re.M))
        tests = {"passed": passed, "failed": failed}
    gates.append(gate(2, "cargo_test", tests["failed"] == 0 and tests["passed"] >= 26,
                      f"{tests['passed']} passed / {tests['failed']} failed", tests))

    # 3/4 — shader gate (desktop + mobile) ----------------------------------
    for idx, profile in ((3, "desktop"), (4, "mobile")):
        p, _ = run(["cargo", "run", "--release", "-q", "-p", "shader_gate", "--",
                    "shaders", f"--profile={profile}"], timeout=900)
        n_ok = len(re.findall(r"^\[OK\]", p.stdout or "", re.M)) if p else 0
        gates.append(gate(idx, f"shader_gate_{profile}",
                          p is not None and p.returncode == 0 and n_ok >= 2,
                          f"{n_ok}/2 shaders dentro do orçamento"))

    # 5 — smoke --------------------------------------------------------------
    os.makedirs("examples", exist_ok=True)  # checkout limpo não tem a pasta (glb gitignored)
    p, _ = run(["cargo", "run", "--release", "-q", "-p", "glb_export", "--bin", "smoke",
                "--", "--out", "examples"], timeout=900)
    n_smoke = len(re.findall(r"^SMOKE .* PASS", p.stdout or "", re.M)) if p else 0
    smoke_all = p is not None and "SMOKE ALL PASS" in p.stdout
    gates.append(gate(5, "smoke_e2e", smoke_all and n_smoke >= 12,
                      f"{n_smoke} checks", {"checks": n_smoke}))

    # 6 — stress -------------------------------------------------------------
    os.makedirs("reports", exist_ok=True)
    p, _ = run(["cargo", "run", "--release", "-q", "-p", "glb_export", "--bin", "stress",
                "--", "--out", "reports/stress_report.json"], timeout=900)
    stress = {}
    if p is not None and os.path.exists("reports/stress_report.json"):
        try:
            with open("reports/stress_report.json", encoding="utf-8") as f:
                stress = json.load(f)
        except json.JSONDecodeError:
            stress = {}
    s3 = stress.get("s3_big_mesh", {})
    s4 = stress.get("s4_lods", {})
    lods = [{"name": l["name"], "tris": l["tris"]} for l in s4.get("levels", [])]
    gates.append(gate(6, "stress_release",
                      p is not None and "STRESS ALL PASS" in (p.stdout or ""),
                      f"{s3.get('verts', 0)} verts, {s3.get('tris', 0)} tris, "
                      f"{s3.get('throughput_mb_s', 0):.0f} MB/s",
                      {"stress": stress, "lods": lods}))

    # 7 — RAG index ----------------------------------------------------------
    p, _ = run(["cargo", "run", "-q", "-p", "rag_kernel", "--bin", "index",
                "--", "--out", "rag_index.json"], timeout=900)
    m = re.search(r"RAG_INDEX PASS chunks=(\d+) files=(\d+)", (p.stdout or "") if p else "")
    rag_stats = {"chunks": int(m.group(1)) if m else 0, "files": int(m.group(2)) if m else 0}
    gates.append(gate(7, "rag_index", p is not None and m is not None,
                      f"{rag_stats['chunks']} chunks / {rag_stats['files']} arquivos", rag_stats))

    # 8 — RAG query ----------------------------------------------------------
    p, _ = run(["cargo", "run", "-q", "-p", "rag_kernel", "--bin", "query", "--",
                "validador headless WGSL orçamento mobile"], timeout=600)
    hits = re.findall(r"RAG_HIT #(\d+) \[([\d.]+)\] (\S+) — ([^:]*) ::", (p.stdout or "") if p else "")
    top1 = hits[0] if hits else None
    top1_ok = top1 is not None and ("shader_gate" in top1[2] or "03" in top1[2] or "03" in top1[3])
    gates.append(gate(8, "rag_query", p is not None and top1_ok,
                      f"top-1: {top1[2] if top1 else '—'}",
                      {"hits": [{"rank": h[0], "score": h[1], "path": h[2], "heading": h[3]} for h in hits[:5]]}))

    # 9 — nomenclatura ------------------------------------------------------
    p, _ = run([sys.executable, "tools/test_naming_rules.py"], timeout=120)
    n_ok = len(re.findall(r"^NAMING .* PASS", (p.stdout or "") if p else "", re.M))
    gates.append(gate(9, "naming_rules",
                      p is not None and "NAMING ALL PASS" in (p.stdout or "") and n_ok >= 20,
                      f"{n_ok} asserts"))

    # 10 — W1 lineage ---------------------------------------------------------
    import glob as _glob
    w1_tests = sorted(_glob.glob("apps/zforge_node/tests/*.test.js"))
    p, _ = (None, 0.0) if 10 in SKIP else run(["node", "--test", *w1_tests], timeout=600)
    # node 24 reporta "ℹ pass N" / "ℹ fail N" (spec reporter)
    m = re.search(r"[ℹ#]\s*pass (\d+)", p.stdout or "") if p else None
    mf = re.search(r"[ℹ#]\s*fail (\d+)", p.stdout or "") if p else None
    w1_n = int(m.group(1)) if m else 0
    w1_failed = int(mf.group(1)) if mf else (0 if m else 1)
    gates.append(gate(10, "w1_zforge_node",
                      p is not None and m is not None and w1_failed == 0 and w1_n >= 1,
                      f"{w1_n} testes Node (W1)"))

    # 11 — workspace completo (viewport compila headless) ----------------------
    p, _ = (None, 0.0) if 11 in SKIP else run(["cargo", "build", "--workspace", "--all"], timeout=1800)
    gates.append(gate(11, "workspace_full",
                      p is not None and p.returncode == 0,
                      "viewport_wgpu compila (eframe 0.38 + wgpu 30)"))

    # -----------------------------------------------------------------------
    status = {
        "schema_version": 1,
        "generated_at": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "all_green": not FAIL,
        "gates": gates,
        "meta": {
            "rustc": os.popen("rustc --version").read().strip(),
            "node": (subprocess.run(["node", "--version"], capture_output=True,
                                    text=True).stdout or "").strip(),
        },
    }
    out_path = os.path.join(args.out)
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(status, f, ensure_ascii=False, indent=2)
    print(f"\nHARNES {'ALL GREEN' if not FAIL else 'RED'} -> {out_path} "
          f"({time.time() - t_all:.0f}s, {sum(1 for g in gates if g['ok'])}/{len(gates)} gates)")
    return 1 if FAIL else 0


if __name__ == "__main__":
    sys.exit(main())
