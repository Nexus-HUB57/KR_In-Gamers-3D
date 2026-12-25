#!/usr/bin/env python3
"""Preview offline da Forge3D: rasterizador proprio (numpy+PIL), sem GPU.

Le o LOD0 de um .glb forjado (textura baseColor embutida), renderiza em
ceu de dia claro com chao, sombra projetada e silhueta humana de 1,80 m
para escala. Deterministico: mesmo GLB + mesma camera = mesmo PNG.
E a prova visual do asset antes do veredito F1 no moto g(100) de Lucas
(que continua sendo dele — preview nao substitui o aparelho).

Uso:
  python3 tools/render_preview.py assets/SM_Apache.glb \
      --out assets/SM_Apache_preview.png [--yaw 0.75] [--pitch 0.30]
"""
import argparse
import io
import json
import math
import struct
import sys

import numpy as np
from PIL import Image, ImageDraw


def parse_glb(path):
    data = open(path, "rb").read()
    if data[:4] != b"glTF":
        raise SystemExit(f"{path}: nao e GLB")
    off, gltf, bin_chunk = 12, None, None
    while off < len(data):
        length, ctype = struct.unpack_from("<II", data, off)
        chunk = data[off + 8 : off + 8 + length]
        if ctype == 0x4E4F534A:
            gltf = json.loads(chunk)
        elif ctype == 0x004E4942:
            bin_chunk = chunk
        off += 8 + length
    return gltf, bin_chunk


def accessor(gltf, bin_chunk, idx):
    acc = gltf["accessors"][idx]
    view = gltf["bufferViews"][acc["bufferView"]]
    comp = {5126: np.float32, 5123: np.uint16, 5125: np.uint32, 5121: np.uint8}[
        acc["componentType"]
    ]
    n = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[acc["type"]]
    start = view.get("byteOffset", 0) + acc.get("byteOffset", 0)
    arr = np.frombuffer(bin_chunk, dtype=comp, count=acc["count"] * n, offset=start)
    return arr.reshape(acc["count"], n) if n > 1 else arr


def load_lod0(path):
    gltf, bin_chunk = parse_glb(path)
    prim = gltf["meshes"][0]["primitives"][0]
    pos = accessor(gltf, bin_chunk, prim["attributes"]["POSITION"]).astype(np.float64)
    nor = accessor(gltf, bin_chunk, prim["attributes"]["NORMAL"]).astype(np.float64)
    uv = accessor(gltf, bin_chunk, prim["attributes"]["TEXCOORD_0"]).astype(np.float64)
    idx = accessor(gltf, bin_chunk, prim["indices"]).astype(np.int64).reshape(-1, 3)
    tex = None
    if gltf.get("images"):
        img = gltf["images"][0]
        view = gltf["bufferViews"][img["bufferView"]]
        start = view.get("byteOffset", 0)
        raw = bin_chunk[start : start + view["byteLength"]]
        tex = np.asarray(Image.open(io.BytesIO(raw)).convert("RGB"), dtype=np.float64)
    return pos, nor, uv, idx, tex


def render(pos, nor, uv, idx, tex, width=1100, height=700, yaw=0.75, pitch=0.23):
    center = (pos.min(axis=0) + pos.max(axis=0)) / 2.0
    radius = float(np.max(pos.max(axis=0) - pos.min(axis=0))) / 2.0
    dist = radius * 1.92 + 1.2
    eye = center + dist * np.array(
        [
            math.cos(pitch) * math.sin(yaw),
            math.sin(pitch),
            math.cos(pitch) * math.cos(yaw),
        ]
    )
    fwd = (center - eye) / np.linalg.norm(center - eye)
    right = np.cross(fwd, [0.0, 1.0, 0.0])
    right /= np.linalg.norm(right)
    up = np.cross(right, fwd)
    focal = height * 1.05

    def project(points):
        rel = points - eye
        cam = np.stack([rel @ right, rel @ up, rel @ fwd], axis=1)
        z = np.maximum(cam[:, 2], 0.05)
        sx = width / 2.0 + focal * cam[:, 0] / z
        sy = height / 2.0 - focal * cam[:, 1] / z
        return np.stack([sx, sy, z], axis=1)

    # Ceu de dia claro (gradiente) + chao.
    img = np.zeros((height, width, 3), dtype=np.float64)
    for y in range(height):
        t = y / height
        img[y, :, :] = (1 - t) * np.array([150, 188, 224]) + t * np.array([206, 224, 238])
    horizon_pt = center + np.array([fwd[0], 0.0, fwd[2]]) * 400.0
    horizon_pt[1] = 0.0
    ground_y = int(project(np.array([horizon_pt]))[0, 1])
    img[max(ground_y, 0) :, :, :] = np.array([148, 138, 112])
    zbuf = np.full((height, width), 1e18)

    sun = np.array([0.45, 0.85, 0.35])
    sun /= np.linalg.norm(sun)

    def raster(points, normals, uvs, tris, shadow=False):
        scr = project(points)
        for tri in tris:
            p = scr[tri]
            if (p[:, 2] <= 0.06).any():
                continue
            area2 = (p[1, 0] - p[0, 0]) * (p[2, 1] - p[0, 1]) - (
                p[2, 0] - p[0, 0]
            ) * (p[1, 1] - p[0, 1])
            if not shadow and area2 >= 0:  # backface (winding CCW na tela)
                continue
            if abs(area2) < 1e-9:
                continue
            x0 = max(int(math.floor(p[:, 0].min())), 0)
            x1 = min(int(math.ceil(p[:, 0].max())), width - 1)
            y0 = max(int(math.floor(p[:, 1].min())), 0)
            y1 = min(int(math.ceil(p[:, 1].max())), height - 1)
            if x1 < x0 or y1 < y0:
                continue
            xs, ys = np.meshgrid(
                np.arange(x0, x1 + 1, dtype=np.float64),
                np.arange(y0, y1 + 1, dtype=np.float64),
            )
            w0 = ((p[1, 0] - xs) * (p[2, 1] - ys) - (p[2, 0] - xs) * (p[1, 1] - ys)) / area2
            w1 = ((p[2, 0] - xs) * (p[0, 1] - ys) - (p[0, 0] - xs) * (p[2, 1] - ys)) / area2
            w2 = 1.0 - w0 - w1
            inside = (w0 >= -0.001) & (w1 >= -0.001) & (w2 >= -0.001)
            if not inside.any():
                continue
            inv_z = w0 / p[0, 2] + w1 / p[1, 2] + w2 / p[2, 2]
            depth = 1.0 / np.maximum(inv_z, 1e-12)
            region = zbuf[y0 : y1 + 1, x0 : x1 + 1]
            mask = inside & (depth < region)
            if not mask.any():
                continue
            if shadow:
                sub = img[y0 : y1 + 1, x0 : x1 + 1]
                sub[mask] = sub[mask] * 0.55 + np.array([52, 50, 42]) * 0.45
                continue
            region[mask] = depth[mask]
            # Interpolacao perspectiva-correta de uv e normal.
            pw = np.stack([w0 / p[0, 2], w1 / p[1, 2], w2 / p[2, 2]])
            pw = pw / np.maximum(pw.sum(axis=0, keepdims=True), 1e-12)
            tri_uv = uvs[tri]
            u = pw[0] * tri_uv[0, 0] + pw[1] * tri_uv[1, 0] + pw[2] * tri_uv[2, 0]
            v = pw[0] * tri_uv[0, 1] + pw[1] * tri_uv[1, 1] + pw[2] * tri_uv[2, 1]
            tri_n = normals[tri]
            n = (
                pw[0][..., None] * tri_n[0]
                + pw[1][..., None] * tri_n[1]
                + pw[2][..., None] * tri_n[2]
            )
            nlen = np.maximum(np.linalg.norm(n, axis=2, keepdims=True), 1e-9)
            n = n / nlen
            dif = np.maximum(n @ sun, 0.0)
            if tex is not None:
                th, tw = tex.shape[:2]
                tx = np.clip((u * (tw - 1)).astype(np.int64), 0, tw - 1)
                ty = np.clip((v * (th - 1)).astype(np.int64), 0, th - 1)
                base = tex[ty, tx]
            else:
                base = np.full((y1 - y0 + 1, x1 - x0 + 1, 3), 160.0)
            light = 0.34 + 0.78 * dif
            col = base * light[..., None] + base * np.array([0.05, 0.07, 0.11])
            sub = img[y0 : y1 + 1, x0 : x1 + 1]
            sub[mask] = col[mask]

    # Sombra: malha projetada no chao (y=0.01) a partir do sol.
    shadow_pos = pos.copy()
    shadow_pos[:, 0] -= pos[:, 1] * (sun[0] / sun[1]) * 0.8
    shadow_pos[:, 2] -= pos[:, 1] * (sun[2] / sun[1]) * 0.8
    shadow_pos[:, 1] = 0.01
    raster(shadow_pos, nor, uv, idx, shadow=True)
    raster(pos, nor, uv, idx)

    out = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8))
    draw = ImageDraw.Draw(out)
    # Silhueta humana 1,80 m ao lado do asset (escala honesta).
    hx, hz = 3.7, 5.8
    feet = project(np.array([[hx, 0.0, hz]]))[0]
    head = project(np.array([[hx, 1.8, hz]]))[0]
    if feet[1] <= head[1]:
        # Asset pequeno: a silhueta fixa cai atras da camera e projeta
        # invertida. Sem silhueta e melhor que crash (ossadas 2026-12-25).
        return out
    draw.ellipse(
        [feet[0] - 26, feet[1] - 5, feet[0] + 26, feet[1] + 6], fill=(104, 96, 78)
    )
    wpx = max(3.0, (feet[1] - head[1]) * 0.16)
    draw.rectangle(
        [feet[0] - wpx / 2, head[1] + (feet[1] - head[1]) * 0.14, feet[0] + wpx / 2, feet[1]],
        fill=(38, 42, 48),
    )
    r = (feet[1] - head[1]) * 0.09
    draw.ellipse(
        [feet[0] - r, head[1], feet[0] + r, head[1] + 2 * r], fill=(38, 42, 48)
    )
    draw.text((feet[0] + wpx, head[1]), "1,80 m", fill=(30, 34, 40))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("glb")
    ap.add_argument("--out", required=True)
    ap.add_argument("--yaw", type=float, default=0.75)
    ap.add_argument("--pitch", type=float, default=0.23)
    ap.add_argument("--width", type=int, default=1100)
    ap.add_argument("--height", type=int, default=700)
    args = ap.parse_args()
    pos, nor, uv, idx, tex = load_lod0(args.glb)
    img = render(pos, nor, uv, idx, tex, args.width, args.height, args.yaw, args.pitch)
    img.save(args.out)
    print(
        f"preview {args.out}: {len(idx)} tris LOD0, "
        f"bounds {pos.min(axis=0).round(2)}..{pos.max(axis=0).round(2)} m"
    )


if __name__ == "__main__":
    sys.exit(main())
