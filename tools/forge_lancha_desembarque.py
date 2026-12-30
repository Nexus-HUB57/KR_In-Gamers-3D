#!/usr/bin/env python3
"""Receita Forge F1 `forge_lancha_desembarque` — Higgins/LCVP Arukheea.

Procedural deterministico (stdlib + Pillow/numpy so p/ atlas e preview).
Contrato: casco 11,0 x 3,4 m fundo chato, proa quadrada, rampa nervurada
articulada (no separado, pivo na base da rampa), poco nervurado, caixa de
motor, cuba do timoneiro, atlas aco naval/sal/ferrugem 512^2, 1 material,
LOD0 <= 3500 tris, cadeia LOD0-3 decrescente, pivo do casco na base (y=0,
linha d'agua de referencia y=0,45). Numeracao propria KR-57 (nunca a das
fotos de referencia de Lucas). EVA nomeia/cataloga — nao modela.
"""
import hashlib, io, json, math, os, struct
import numpy as np
from PIL import Image, ImageDraw, ImageFont

# No repo Forge3D a receita vive em tools/ e forja em assets/
# (mesmo destino das demais famílias SM_*).
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "assets")
rng = np.random.default_rng(57)

# ---------- atlas 512: regioes UV (u0,v0,u1,v1) + cor base p/ preview ----
REGIONS = {
    "aco":      (0.00, 0.00, 0.50, 0.50, (104, 116, 122)),
    "aco_esc":  (0.50, 0.00, 0.75, 0.50, (78, 88, 94)),
    "conves":   (0.75, 0.00, 1.00, 0.50, (88, 94, 92)),
    "ferrugem": (0.00, 0.50, 0.25, 0.75, (112, 78, 58)),
    "rampa":    (0.25, 0.50, 0.75, 0.75, (96, 108, 114)),
    "escuro":   (0.75, 0.50, 1.00, 0.75, (44, 48, 50)),
    "numero":   (0.00, 0.75, 0.50, 1.00, (104, 116, 122)),
    "sal":      (0.50, 0.75, 1.00, 1.00, (150, 152, 146)),
}

def make_atlas():
    img = Image.new("RGB", (512, 512), (104, 116, 122))
    d = ImageDraw.Draw(img)
    for name, (u0, v0, u1, v1, col) in REGIONS.items():
        x0, y0, x1, y1 = u0*512, v0*512, u1*512, v1*512
        d.rectangle([x0, y0, x1, y1], fill=col)
        # ruido de aco gasto + sal (deterministico)
        n = int((x1-x0)*(y1-y0)/90)
        for _ in range(n):
            x, y = rng.uniform(x0, x1), rng.uniform(y0, y1)
            c = tuple(max(0, min(255, int(v + rng.normal(0, 16)))) for v in col)
            d.rectangle([x, y, x+rng.uniform(1, 5), y+rng.uniform(1, 3)], fill=c)
        # escorrido de ferrugem nas bordas/soldas
        for _ in range(int((x1-x0)/14)):
            x = rng.uniform(x0, x1); y = rng.uniform(y0, y0+(y1-y0)*0.4)
            d.line([x, y, x+rng.normal(0, 1.5), y+rng.uniform(14, 60)],
                   fill=(122, 82, 54), width=2)
        # linhas de chapa + rebites
        for i in range(1, 4):
            y = y0 + (y1-y0)*i/4
            d.line([x0, y, x1, y], fill=tuple(int(v*0.72) for v in col), width=2)
            for x in np.linspace(x0+8, x1-8, 12):
                d.ellipse([x-2, y-2, x+2, y+2], fill=tuple(int(v*0.6) for v in col))
    # numeracao propria KR-57 na regiao decal
    try:
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 74)
    except Exception:
        font = ImageFont.load_default()
    d.text((28, 408), "KR-57", font=font, fill=(226, 228, 222))
    d.text((30, 478), "ARUKHEEA", font=ImageFont.load_default(), fill=(200, 204, 198))
    return img

# ---------- construtor de geometria (tris com uv+cor) --------------------
class Geo:
    def __init__(self): self.tris = []  # (p1,p2,p3, uv_rect, cor)
    def tri(self, a, b, c, reg):
        u0, v0, u1, v1, col = REGIONS[reg]
        self.tris.append(((a, b, c), (u0+0.01, v0+0.01, u1-0.01, v1-0.01), col))
    def quad(self, a, b, c, d, reg):  # a-b-c-d em volta
        self.tri(a, b, c, reg); self.tri(a, c, d, reg)
    def box(self, cx, cy, cz, sx, sy, sz, reg, ry=0.0, rx=0.0):
        x, y, z = sx/2, sy/2, sz/2
        pts = [(-x,-y,-z),(x,-y,-z),(x,y,-z),(-x,y,-z),
               (-x,-y,z),(x,-y,z),(x,y,z),(-x,y,z)]
        def rot(p):
            px, py, pz = p
            if rx:
                c, s = math.cos(rx), math.sin(rx); py, pz = py*c-pz*s, py*s+pz*c
            if ry:
                c, s = math.cos(ry), math.sin(ry); px, pz = px*c+pz*s, -px*s+pz*c
            return (px+cx, py+cy, pz+cz)
        p = [rot(q) for q in pts]
        for f in [(0,1,2,3),(5,4,7,6),(4,0,3,7),(1,5,6,2),(3,2,6,7),(4,5,1,0)]:
            self.quad(p[f[0]], p[f[1]], p[f[2]], p[f[3]], reg)
    def cyl(self, a, b, r, reg, seg=6):
        a, b = np.array(a, float), np.array(b, float)
        axis = b-a; axis /= np.linalg.norm(axis)
        u = np.cross(axis, [0, 1, 0])
        if np.linalg.norm(u) < 0.1: u = np.cross(axis, [1, 0, 0])
        u /= np.linalg.norm(u); v = np.cross(axis, u)
        ring = lambda c: [tuple(c + r*(math.cos(t)*u + math.sin(t)*v))
                          for t in np.linspace(0, 2*math.pi, seg, endpoint=False)]
        ra, rb = ring(a), ring(b)
        for i in range(seg):
            j = (i+1) % seg
            self.quad(ra[i], ra[j], rb[j], rb[i], reg)
    def sphere(self, c, r, reg, seg=8, rings=5, sy=1.0):
        rows = []
        for i in range(rings+1):
            phi = math.pi*i/rings
            rows.append([(c[0]+r*math.sin(phi)*math.cos(t),
                          c[1]+r*sy*math.cos(phi),
                          c[2]+r*math.sin(phi)*math.sin(t))
                         for t in np.linspace(0, 2*math.pi, seg, endpoint=False)])
        for i in range(rings):
            for j in range(seg):
                k = (j+1) % seg
                self.quad(rows[i][j], rows[i][k], rows[i+1][k], rows[i+1][j], reg)

# ---------- casco (bow em -Z) ---------------------------------------------
def build_hull(lod):
    g = Geo(); det = [1.0, 0.55, 0.3, 0.0][lod]
    # fundo chato + quilha rasa
    g.box(0, 0.09, 0.2, 3.05, 0.18, 10.3, "aco_esc")
    g.box(0, 0.03, 0.6, 0.5, 0.08, 8.6, "escuro")
    # laterais longas (popa->meio) e bochechas anguladas da proa
    for s in (-1, 1):
        g.box(s*1.58, 0.82, 1.15, 0.14, 1.32, 8.5, "aco")
        g.box(s*1.42, 0.82, -3.95, 0.14, 1.32, 2.3, "aco", ry=s*0.14)
        g.box(s*1.63, 1.52, 1.0, 0.30, 0.10, 8.7, "aco_esc")          # borda/cinta
        g.box(s*1.45, 1.52, -3.95, 0.28, 0.10, 2.3, "aco_esc", ry=s*0.14)
        g.box(s*1.66, 0.45, 1.15, 0.06, 0.16, 8.5, "sal")             # faixa linha d'agua
        if det:
            n = max(3, int(13*det))
            for i in range(n):  # nervuras externas verticais
                z = -2.9 + i*(8.0/max(n-1, 1))
                g.box(s*1.67, 0.82, z, 0.07, 1.24, 0.10, "aco_esc")
            for i in range(max(2, int(5*det))):  # cunhos/cabeços na borda
                z = -2.6 + i*1.15
                g.box(s*1.60, 1.60, z, 0.09, 0.10, 0.26, "escuro")
        # decal numeracao propria
        x = s*1.72
        g.quad((x, 0.62, -1.9), (x, 0.62, -0.1), (x, 1.18, -0.1), (x, 1.18, -1.9)
               if s > 0 else (x, 1.18, -1.9), "numero") if False else None
        a, b, c, dd = (x,0.62,-1.9),(x,0.62,-0.1),(x,1.18,-0.1),(x,1.18,-1.9)
        if s > 0: g.quad(a, b, c, dd, "numero")
        else: g.quad(b, a, dd, c, "numero")
    g.box(0, 0.82, 5.42, 3.3, 1.32, 0.14, "aco")                      # espelho de popa
    g.box(0, 1.52, 5.42, 3.4, 0.10, 0.30, "aco_esc")
    # piso do poco nervurado antiderrapante
    g.box(0, 0.22, -0.55, 3.0, 0.08, 5.9, "conves")
    if det:
        n = max(4, int(27*det))
        for i in range(n):
            z = -3.3 + i*(5.5/max(n-1, 1))
            g.box(0, 0.29, z, 2.95, 0.07, 0.09, "aco_esc")
    # anteparas internas baixas + prateleiras laterais do poco
    g.box(0, 0.62, 2.42, 3.0, 0.85, 0.10, "aco_esc")
    for s in (-1, 1):
        g.box(s*1.38, 0.95, -0.55, 0.34, 0.08, 5.8, "conves")
        if det:
            for i in range(max(2, int(5*det))):
                g.box(s*1.38, 0.58, -2.9+i*1.25, 0.08, 0.72, 0.08, "aco_esc")
    # conves de popa, caixa de motor central, tampas
    g.box(0, 1.06, 3.95, 3.05, 0.10, 2.9, "conves")
    g.box(-0.25, 1.48, 3.75, 1.55, 0.78, 1.95, "aco")
    g.box(-0.25, 1.92, 3.75, 1.35, 0.10, 1.7, "aco_esc")
    if det:
        for i in range(max(2, int(5*det))):  # venezianas do motor
            g.box(-1.06, 1.28+i*0.13, 3.75, 0.05, 0.06, 1.5, "escuro")
            g.box(0.56, 1.28+i*0.13, 3.75, 0.05, 0.06, 1.5, "escuro")
        g.box(-1.05, 1.16, 4.95, 0.85, 0.06, 0.8, "aco_esc")  # tampa popa
        g.box(0.95, 1.16, 4.95, 0.85, 0.06, 0.8, "aco_esc")
        g.cyl((-0.85, 1.9, 4.55), (-0.85, 2.25, 4.7), 0.07, "ferrugem", 6)  # escape
    # cuba do timoneiro (boreste, popa) + roda do leme
    g.box(1.12, 1.42, 2.95, 0.78, 0.72, 0.10, "aco")
    g.box(1.48, 1.42, 3.32, 0.10, 0.72, 0.85, "aco")
    g.box(1.12, 1.82, 3.32, 0.82, 0.08, 0.9, "aco_esc")
    if det:
        g.cyl((1.12, 1.15, 3.25), (1.12, 1.55, 3.18), 0.05, "escuro", 6)
        cx, cy, cz, r = 1.12, 1.62, 3.16, 0.27
        pts = [(cx+r*math.cos(t), cy+r*math.sin(t), cz) for t in np.linspace(0, 2*math.pi, 10, endpoint=False)]
        for i in range(10): g.cyl(pts[i], pts[(i+1) % 10], 0.028, "escuro", 5)
        for t in (0.4, 2.5, 4.6):
            g.cyl((cx, cy, cz), (cx+r*math.cos(t), cy+r*math.sin(t), cz), 0.02, "escuro", 5)
        g.cyl((-1.35, 1.55, 5.1), (-1.35, 2.45, 5.22), 0.025, "escuro", 5)  # antena
    if det:
        for s in (-1, 1):
            g.box(s*1.66, 1.18, 1.15, 0.05, 0.09, 8.5, "aco_esc")   # cinta longitudinal
            g.box(s*1.66, 0.78, 1.15, 0.05, 0.07, 8.5, "aco_esc")
            g.cyl((s*1.44, 1.42, -3.2), (s*1.44, 1.42, 2.3), 0.03, "escuro", 6)  # corrimão do poço
            g.cyl((s*1.60, 1.70, -4.55), (s*1.60, 1.70, -4.20), 0.10, "ferrugem", 8)  # guincho da rampa
        for i in range(max(3, int(7*det))):  # nervuras longitudinais do piso
            g.box(-1.2+i*0.4, 0.27, -0.55, 0.07, 0.05, 5.7, "conves")
    # bochechas da proa que emolduram a rampa + olhais dos cabos
    for s in (-1, 1):
        g.box(s*1.52, 0.95, -5.05, 0.22, 1.7, 0.85, "aco", ry=s*0.10)
        if det: g.box(s*1.60, 1.85, -4.85, 0.12, 0.22, 0.12, "escuro")
    return g

# ---------- rampa articulada (local: pivo na origem, placa sobe +Y) -------
def build_ramp(lod):
    g = Geo(); det = [1.0, 0.55, 0.3, 0.0][lod]
    W, H, T = 2.92, 2.30, 0.11
    # placa em segmentos deixando fenda de visada (y 1.78-1.96, larg. 1.25)
    g.box(0, 0.89, 0, W, 1.78, T, "rampa")
    g.box(0, 2.13, 0, W, 0.34, T, "rampa")
    for s in (-1, 1):
        g.box(s*1.045, 1.87, 0, 0.83, 0.18, T, "rampa")
        g.box(s*(W/2-0.05), H/2, -0.03, 0.10, H, 0.20, "aco_esc")  # montante lateral
    g.box(0, H+0.03, -0.06, W, 0.10, 0.26, "aco_esc")              # labio superior
    g.box(0, 0.06, -0.10, W, 0.12, 0.30, "ferrugem")               # labio inferior gasto
    if det:
        n = max(3, int(9*det))
        for i in range(n):  # nervuras horizontais (face externa -Z)
            y = 0.28 + i*(1.95/max(n-1, 1))
            if 1.72 < y < 2.02: continue
            g.box(0, y, -0.10, W-0.16, 0.09, 0.09, "aco_esc")
        for i in range(max(2, int(5*det))):  # enrijecedores verticais internos
            x = -1.15 + i*0.58
            g.box(x, 0.95, 0.11, 0.09, 1.8, 0.10, "aco_esc")
        for s in (-1, 1):  # olhal + stub de cabo (trecho dinamico = motor)
            g.box(s*1.40, 2.20, 0.10, 0.10, 0.18, 0.10, "escuro")
            g.cyl((s*1.40, 2.24, 0.12), (s*1.46, 2.02, 0.52), 0.022, "escuro", 5)
    for i in range(5 if det else 3):  # dobradicas no pivo
        x = -1.16 + i*0.58
        g.cyl((x-0.16, 0, 0), (x+0.16, 0, 0), 0.09, "ferrugem", 7)
    return g

# ---------- GLB ------------------------------------------------------------
def mesh_data(geo):
    pos, nor, uv, idx, weld = [], [], [], [], {}
    for (a, b, c), (u0, v0, u1, v1), _ in geo.tris:
        n = np.cross(np.subtract(b, a), np.subtract(c, a))
        ln = np.linalg.norm(n); n = n/ln if ln else np.array([0, 1, 0.])
        for p, (u, v) in zip((a, b, c), ((u0, v1), (u1, v1), (u1, v0))):
            key = tuple(round(float(x), 5) for x in (*p, *n, u, v))
            if key not in weld:
                weld[key] = len(pos)//3
                pos += list(p); nor += list(n); uv += [u, v]
            idx.append(weld[key])
    return (np.array(pos, np.float32), np.array(nor, np.float32),
            np.array(uv, np.float32), np.array(idx, np.uint32))

def write_glb(path, atlas_png):
    geos = [(build_hull(l), build_ramp(l)) for l in range(4)]
    bin_parts, views, accessors, meshes, nodes = [], [], [], [], []
    offset = 0
    def add_view(data, target=None):
        nonlocal offset
        pad = (-len(data)) % 4
        views.append({"buffer": 0, "byteOffset": offset, "byteLength": len(data),
                      **({"target": target} if target else {})})
        bin_parts.append(data + b"\0"*pad); offset += len(data)+pad
        return len(views)-1
    def add_acc(view, ctype, count, typ, mn=None, mx=None):
        a = {"bufferView": view, "componentType": ctype, "count": int(count), "type": typ}
        if mn is not None: a["min"], a["max"] = mn, mx
        accessors.append(a); return len(accessors)-1
    lod_tris = []
    for lod, (hull, ramp) in enumerate(geos):
        tris = 0; child = []
        for kind, geo in (("Casco", hull), ("Rampa", ramp)):
            pos, nor, uv, idx = mesh_data(geo); tris += len(idx)//3
            pv = add_view(pos.tobytes(), 34962); nv = add_view(nor.tobytes(), 34962)
            tv = add_view(uv.tobytes(), 34962); iv = add_view(idx.tobytes(), 34963)
            meshes.append({"name": f"SM_LanchaDesembarque_{kind}_LOD{lod}", "primitives": [{
                "attributes": {"POSITION": add_acc(pv, 5126, len(pos)//3, "VEC3",
                               pos.reshape(-1, 3).min(0).tolist(), pos.reshape(-1, 3).max(0).tolist()),
                               "NORMAL": add_acc(nv, 5126, len(nor)//3, "VEC3"),
                               "TEXCOORD_0": add_acc(tv, 5126, len(uv)//2, "VEC2")},
                "indices": add_acc(iv, 5125, len(idx), "SCALAR"), "material": 0}]})
            node = {"name": f"SM_LanchaDesembarque_{kind}_LOD{lod}", "mesh": len(meshes)-1}
            if kind == "Rampa":
                node["translation"] = [0, 0.18, -5.32]  # pivo na base da rampa
                node["extras"] = {"articulada": True, "pivo": "base_da_rampa",
                                  "abertura_max_graus": 98}
            nodes.append(node); child.append(len(nodes)-1)
        lod_tris.append(int(tris))
        nodes.append({"name": f"SM_LanchaDesembarque_LOD{lod}", "children": child,
                      "extras": {"tris": int(tris), "visivel_padrao": lod == 0}})
    img_view = add_view(atlas_png)
    # animacao da rampa LOD0: fechada -> aberta (98 graus, 2 s)
    ramp_node = 1
    times = np.array([0.0, 2.0], np.float32)
    quats = np.array([[0, 0, 0, 1],
                      [math.sin(math.radians(-49)), 0, 0, math.cos(math.radians(-49))]], np.float32)
    tv = add_view(times.tobytes()); qv = add_view(quats.tobytes())
    gltf = {
        "asset": {"version": "2.0", "generator": "Studio-Forge3D forge_lancha_desembarque F1"},
        # Contrato do loader do jogo (regra 10): só o grupo LOD0 na cena;
        # LOD1-3 vivem fora da cena como nodes nomeados *_LOD<n>.
        "scene": 0, "scenes": [{"nodes": [2], "name": "LanchaDesembarque_Arukheea"}],
        "nodes": nodes, "meshes": meshes, "accessors": accessors, "bufferViews": views,
        "buffers": [{"byteLength": offset}],
        "materials": [{"name": "M_AcoNaval_Atlas", "doubleSided": True,
                       "pbrMetallicRoughness": {"baseColorTexture": {"index": 0},
                       "metallicFactor": 0.35, "roughnessFactor": 0.82}}],
        "textures": [{"source": 0}], "images": [{"bufferView": img_view, "mimeType": "image/png",
                                                  "name": "SM_LanchaDesembarque_basecolor"}],
        "animations": [{"name": "rampa_abre_15s_protocolo",
            "samplers": [{"input": add_acc(tv, 5126, 2, "SCALAR", [0.0], [2.0]),
                          "output": add_acc(qv, 5126, 2, "VEC4"), "interpolation": "LINEAR"}],
            "channels": [{"sampler": 0, "target": {"node": ramp_node, "path": "rotation"}}]}],
        "extras": {"receita": "forge_lancha_desembarque", "mundo": "Arukheea",
                   "dimensoes_m": [3.4, 2.48, 11.0], "lod_tris": lod_tris,
                   "pivo_casco": "base_y0", "linha_dagua_y": 0.45,
                   "numeracao_propria": "KR-57", "eva_nome": None,
                   "eva_estado": "aguardando_nomear_via_ponte_sere"},
    }
    js = json.dumps(gltf, separators=(",", ":")).encode()
    js += b" " * ((-len(js)) % 4)
    blob = b"".join(bin_parts)
    total = 12 + 8 + len(js) + 8 + len(blob)
    with open(path, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, total))
        f.write(struct.pack("<II", len(js), 0x4E4F534A)); f.write(js)
        f.write(struct.pack("<II", len(blob), 0x004E4942)); f.write(blob)
    return lod_tris

# ---------- preview raster (painter, flat shading) ------------------------
def render(tris_world, cam, target, size=(960, 620), fov=42, bg_top=(135, 178, 205),
           bg_bot=(196, 205, 198), extra=None):
    """Rasterizador com z-buffer (preview honesto, sem painter)."""
    cam, target = np.array(cam, float), np.array(target, float)
    fwd = target-cam; fwd /= np.linalg.norm(fwd)
    right = np.cross(fwd, [0, 1, 0]); right /= np.linalg.norm(right)
    up = np.cross(right, fwd)
    W, H = size
    grad = np.linspace(0, 1, H)[:, None, None]
    frame = (np.array(bg_top)*(1-grad) + np.array(bg_bot)*grad).astype(np.uint8)
    frame = np.repeat(frame, W, axis=1).copy()
    zbuf = np.full((H, W), 1e9)
    focal = H/(2*math.tan(math.radians(fov/2)))
    sun = np.array([-0.45, 0.8, -0.35]); sun /= np.linalg.norm(sun)
    for pts, col in tris_world:
        rel = np.array([np.array(p, float)-cam for p in pts])
        z = rel @ fwd
        if z.min() < 0.25: continue
        scr = np.stack([W/2 + focal*(rel @ right)/z, H/2 - focal*(rel @ up)/z], axis=1)
        x0, y0 = np.maximum(scr.min(0).astype(int), 0)
        x1, y1 = np.minimum(scr.max(0).astype(int)+1, [W, H])
        if x1 <= x0 or y1 <= y0: continue
        ys, xs = np.mgrid[y0:y1, x0:x1]
        (ax, ay), (bx, by), (cx, cy) = scr
        den = (by-cy)*(ax-cx) + (cx-bx)*(ay-cy)
        if abs(den) < 1e-9: continue
        w0 = ((by-cy)*(xs-cx) + (cx-bx)*(ys-cy))/den
        w1 = ((cy-ay)*(xs-cx) + (ax-cx)*(ys-cy))/den
        w2 = 1-w0-w1
        inside = (w0 >= 0) & (w1 >= 0) & (w2 >= 0)
        if not inside.any(): continue
        depth = w0*z[0] + w1*z[1] + w2*z[2]
        sub = zbuf[y0:y1, x0:x1]
        hit = inside & (depth < sub)
        if not hit.any(): continue
        n = np.cross(rel[1]-rel[0], rel[2]-rel[0]); ln = np.linalg.norm(n)
        shade = 0.58 + 0.52*abs(float(np.dot(n/ln, sun))) if ln else 0.7
        fog = np.clip(1 - (depth-14)/55, 0.72, 1.0)
        shaded = np.clip(np.array(col)*shade, 0, 255)
        pix = frame[y0:y1, x0:x1].astype(float)
        pix[hit] = shaded*fog[hit][:, None] + np.array(bg_bot)*(1-fog[hit])[:, None]
        frame[y0:y1, x0:x1] = pix.astype(np.uint8)
        sub[hit] = depth[hit]
    img = Image.fromarray(frame)
    if extra: extra(ImageDraw.Draw(img))
    return img

def world_tris(ramp_deg, beached=False):
    hull, ramp = build_hull(0), build_ramp(0)
    out = [(pts, col) for pts, _, col in hull.tris]
    th = math.radians(ramp_deg); c, s = math.cos(th), math.sin(th)
    for pts, _, col in ramp.tris:
        out.append((tuple((x, 0.18 + y*c - z*s, -5.32 + y*s + z*c) for x, y, z in pts), col))
    return out

def ground(sand=True):
    g = Geo()
    for i in range(10):
        for j in range(10):
            x0, z0 = -16+i*3.2, -18+j*3.2
            g.quad((x0,-0.02,z0),(x0+3.2,-0.02,z0),(x0+3.2,-0.02,z0+3.2),(x0,-0.02,z0+3.2),
                   "sal" if sand else "aco")
    return [(p, (196, 178, 138) if sand else (70, 120, 140)) for p, _, _ in g.tris]

def avatar(x, z, col=(70, 82, 62)):
    g = Geo()
    g.box(x, 0.92, z, 0.42, 1.10, 0.26, "conves")          # tronco/mochila
    g.box(x-0.13, 0.28, z, 0.16, 0.56, 0.18, "escuro")
    g.box(x+0.13, 0.28, z, 0.16, 0.56, 0.18, "escuro")
    g.sphere((x, 1.63, z), 0.18, "escuro", 8, 5, sy=0.85)  # capacete -> topo ~1,8 m
    return [(p, col if i < 12 else (52, 58, 50)) for i, (p, _, _) in enumerate(g.tris)]

def previews():
    pdir = os.path.join(OUT, "previews"); os.makedirs(pdir, exist_ok=True)
    # A: superior do poco (rampa fechada)
    render(ground(False) + world_tris(0), (7.5, 10.5, 6.5), (0, 0.4, -0.6)) \
        .save(f"{pdir}/preview_A_superior_poco.png")
    # B: lateral encalhada, rampa aberta, avatar 1,8 m ao lado
    render(ground(True) + world_tris(-98) + avatar(3.1, -2.2), (11.5, 3.4, -7.5),
           (0, 0.9, -1.2)).save(f"{pdir}/preview_B_lateral_encalhada_rampa_aberta.png")
    # C: interior primeira pessoa olhando a rampa fechada (capacetes em 1o plano)
    helmets = []
    for hx, hz in ((-0.75, 0.4), (0.15, 0.1), (0.85, 0.55)):
        g = Geo(); g.sphere((hx, 1.28, hz), 0.21, "escuro", 9, 6, sy=0.82)
        g.box(hx, 0.92, hz+0.08, 0.55, 0.5, 0.3, "conves")
        helmets += [(p, (58, 64, 56)) for p, _, _ in g.tris]
    render(world_tris(0) + helmets, (0, 1.88, 2.3), (0, 1.30, -5.3), fov=52,
           bg_top=(150, 190, 215), bg_bot=(150, 190, 215)) \
        .save(f"{pdir}/preview_C_interior_primeira_pessoa.png")

def main():
    atlas = make_atlas()
    atlas.save(os.path.join(OUT, "SM_LanchaDesembarque_basecolor.png"))
    buf = io.BytesIO(); atlas.save(buf, "PNG")
    lod = write_glb(os.path.join(OUT, "SM_LanchaDesembarque_Arukheea.glb"), buf.getvalue())
    previews()
    print(json.dumps({"lod_tris": lod}))
    assert lod[0] <= 3500 and all(lod[i] < lod[i-1] for i in range(1, 4)), lod

if __name__ == "__main__":
    main()
