#!/usr/bin/env python3
"""LEGADO/ATRAVESSADOR — Blender batch export (Forge3D).

O caminho padrão e nativo é crates/glb_export (sem ferramenta externa).
Este script existe só para importar acervo antigo em .blend; asset novo
não deve depender dele. Ver hardwriten/conventions.md regra 17.


Executar em modo headless:

    blender --background cena.blend --python tools/blender_batch_export.py -- \
        --out ./exports --target both

Valida (falha o build em qualquer violação):
  * unidade métrica: unit_settings.scale_length == 1.0 (1u = 1m)
  * escala e rotação aplicadas (|scale-1| e |rot| < eps)
  * pivô na base (min_z ≈ origin_z)
  * colisores UCX_<Malha>_<NN> (regex estrita) e sufixos Godot
Gera LOD0..LOD3 (Decimate) e exporta .glb (Godot) e/ou .fbx (Unreal).

Regras espelhadas SEM Blender em tools/test_naming_rules.py (gate de CI).
"""
import argparse
import os
import re
import sys
import bpy  # noqa: E402 — só existe dentro do Blender
from mathutils import Vector

GODOT_SUFFIXES = ("-col", "-convcol", "-colonly", "-convcolonly", "-rigid", "-occ", "-occonly", "-navmesh", "-noimp")
UCX_RE = re.compile(r"^UCX_([A-Za-z0-9_]+)_\d{2}$")
LOD_RATIOS = [("LOD0", 1.0), ("LOD1", 0.5), ("LOD2", 0.25), ("LOD3", 0.12)]
EPS_SCALE = 1e-3
EPS_PIVOT = 0.02  # metros


def is_helper(name: str) -> bool:
    return bool(UCX_RE.match(name)) or name.endswith(GODOT_SUFFIXES)


def validate_object(obj, eps: float = EPS_SCALE) -> list:
    errors = []
    if any(abs(s - 1.0) > eps for s in obj.scale):
        errors.append(f"{obj.name}: escala não aplicada {tuple(round(v, 4) for v in obj.scale)}")
    if any(abs(r) > eps for r in obj.rotation_euler):
        errors.append(f"{obj.name}: rotação não aplicada {tuple(round(v, 4) for v in obj.rotation_euler)}")

    world_corners = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    min_z = min(v.z for v in world_corners)
    if abs(min_z - obj.location.z) > EPS_PIVOT:
        errors.append(f"{obj.name}: pivô fora da base (min_z={min_z:.3f}, origin_z={obj.location.z:.3f})")

    if obj.name.startswith("UCX_") and not UCX_RE.match(obj.name):
        errors.append(f"{obj.name}: formato UCX inválido (esperado UCX_<Malha>_00)")
    return errors


def build_lod_copy(src, lod_name: str, ratio: float):
    dup = src.copy()
    dup.data = src.data.copy()
    dup.name = f"{src.name}_{lod_name}"
    bpy.context.collection.objects.link(dup)
    if ratio < 1.0:
        mod = dup.modifiers.new(name="AutoDecimate", type="DECIMATE")
        mod.ratio = ratio
        bpy.context.view_layer.objects.active = dup
        bpy.ops.object.modifier_apply(modifier=mod.name)
    return dup


def export_asset(base_obj, colliders, out_dir: str, target: str):
    created = [build_lod_copy(base_obj, tag, ratio) for tag, ratio in LOD_RATIOS]
    bpy.ops.object.select_all(action="DESELECT")
    for obj in created + colliders:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = created[0]

    if target in ("godot", "both"):
        glb_path = os.path.join(out_dir, f"{base_obj.name}.glb")
        bpy.ops.export_scene.gltf(
            filepath=glb_path,
            export_format="GLB",
            use_selection=True,
            export_yup=True,
            export_apply=True,
            export_draco_mesh_compression_enable=False,  # Godot 4 não abre Draco
        )

    if target in ("unreal", "both"):
        fbx_path = os.path.join(out_dir, f"{base_obj.name}.fbx")
        bpy.ops.export_scene.fbx(
            filepath=fbx_path,
            use_selection=True,
            apply_unit_scale=True,
            bake_space_transform=False,
            use_mesh_modifiers=True,
            add_leaf_bones=False,
            use_armature_deform_only=True,  # "Only Deform Bones"
            bake_anim=True,
            bake_anim_simplify_factor=0.0,  # Remove Redundant Keys desativado
        )

    for obj in created:
        mesh_data = obj.data
        bpy.data.objects.remove(obj, do_unlink=True)
        bpy.data.meshes.remove(mesh_data)


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True)
    parser.add_argument("--target", choices=("godot", "unreal", "both"), default="both")
    parser.add_argument("--validate-only", action="store_true")
    args = parser.parse_args(argv)

    # Gate 1 — unidade métrica (1 unidade = 1 metro)
    if abs(bpy.context.scene.unit_settings.scale_length - 1.0) > 1e-4:
        raise SystemExit("ERRO: unit_settings.scale_length deve ser 1.0 (metros).")

    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    all_errors = []
    for obj in meshes:
        all_errors.extend(validate_object(obj))
    if all_errors:
        raise SystemExit("Falhas de validação:\n- " + "\n- ".join(all_errors))

    if args.validate_only:
        print("VALIDACAO PASS")
        return

    os.makedirs(args.out, exist_ok=True)
    bases = [o for o in meshes if not is_helper(o.name)]
    for base in bases:
        cols = [
            o for o in meshes
            if o.name.startswith(f"UCX_{base.name}_") or o.name.startswith(f"{base.name}-")
        ]
        export_asset(base, cols, args.out, args.target)
    print(f"EXPORT PASS {len(bases)} assets -> {args.out} (target={args.target})")


if __name__ == "__main__":
    main()
