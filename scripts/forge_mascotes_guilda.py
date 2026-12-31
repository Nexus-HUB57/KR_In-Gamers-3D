#!/usr/bin/env python3
"""Forge3D — mascotes de guilda do Ring (cânone Lucas 2026-12-31).

Pastor Alemão, Águia Americana (bald eagle) e Gorila de Costas Brancas
(silverback): os três animais de ataque que a guilda escolhe uma única
vez (imutável, como bandeira e nome), acompanhando membros no Ring de
Barburhen a Priadus e protegendo-os de animais, flora (inclusive
dedos-duros) e mascotes rivais. Em Arukheea são recolhidos pela
Embaixadora sob comando do Marechal. O protocolo de níveis AH vive no
jogo (PR #768 do Khaaos_Run); aqui nasce o corpo forjado de cada um.

Referências de Lucas 2026-12-31 18:36 BRT (águia em voo, gorila
silverback, pastor em perfil) + referências reais de proporção/pelagem
(princípios, sem copiar asset):
- Pastor Alemão: perfil lateral em estação, manto preto sobre dorso,
  tan em pernas/peito/face, orelhas eretas pontudas, focinho longo,
  linha superior levemente inclinada, cauda peluda caída.
  Ref.: https://mypetsmylove.com/german-shepherd-guide/
- Águia Americana: cabeça e cauda brancas, corpo/asas marrom-escuros,
  bico amarelo curvo, envergadura ~2 m, primárias digitadas.
  Ref.: https://intobirds.com/bald-eagles-put-the-awe-in-awesome/
- Gorila silverback: marcha sobre os nós dos dedos, braços longos,
  crista sagital, arco superciliar, dorso prateado, membros pretos.
  Ref.: https://adventuresafrica.com/safari-lodges/buhoma-lodge/

Contrato Forge3D/G100: LOD0 <= 2.000 tris, cadeia LOD0..LOD3
monotônica, 1 material PBR, textura baseColor 1024² embutida, pivô na
base (y=0), escala real em metros, determinístico (seed 57, stdlib
pura — mesmo input, mesmos bytes). Assets em assets/mascotes-guilda/
aguardando nomeação oficial da EVA (single-writer) e medição do painel
antes da promoção a assets/; forjado não é aprovado — veredito é do
Lucas no G100. As imagens de ascensão por nível são frente da EVA;
este é o corpo do Ring (nível 1, animal normal sem acessórios).

Uso: python3 scripts/forge_mascotes_guilda.py [--out assets/mascotes-guilda]
"""
import argparse
import hashlib
import json
import math
import struct
import sys
import zlib
from pathlib import Path

SEED = 57
TEX = 1024
BUDGET_TRIS = 2000

# ---------------------------------------------------------------- ruído
def hash2(x, y, seed=SEED):
    h = (seed ^ 0x9E3779B97F4A7C15) & 0xFFFFFFFFFFFFFFFF
    h ^= (x & 0xFFFFFFFFFFFFFFFF) * 0xBF58476D1CE4E5B9 & 0xFFFFFFFFFFFFFFFF
    h = ((h << 27) | (h >> 37)) & 0xFFFFFFFFFFFFFFFF
    h ^= (y & 0xFFFFFFFFFFFFFFFF) * 0x94D049BB133111EB & 0xFFFFFFFFFFFFFFFF
    h ^= h >> 31
    h = h * 0xFF51AFD7ED558CCD & 0xFFFFFFFFFFFFFFFF
    h ^= h >> 32
    return (h % 100000) / 100000.0

def smooth(t):
    return t * t * (3 - 2 * t)

def vnoise(x, y, seed=SEED):
    xi, yi = math.floor(x), math.floor(y)
    xf, yf = x - xi, y - yi
    a, b = hash2(xi, yi, seed), hash2(xi + 1, yi, seed)
    c, d = hash2(xi, yi + 1, seed), hash2(xi + 1, yi + 1, seed)
    u, v = smooth(xf), smooth(yf)
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v

def fbm(x, y, seed=SEED):
    s, amp, freq = 0.0, 0.5, 1.0
    for o in range(4):
        s += amp * vnoise(x * freq, y * freq, seed + o * 101)
        amp *= 0.5
        freq *= 2.03
    return s

# ---------------------------------------------------------------- vetor
def add(a, b): return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
def sub(a, b): return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
def scale(a, s): return [a[0] * s, a[1] * s, a[2] * s]
def dot(a, b): return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
def cross(a, b):
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2],
            a[0] * b[1] - a[1] * b[0]]
def norm(a):
    l = math.sqrt(dot(a, a))
    return [0.0, 1.0, 0.0] if l < 1e-9 else scale(a, 1.0 / l)

# Atlas 4x4: cada zona é uma pelagem/pena/material com par escuro/claro.
def zone_uv(zone, u, v):
    zx, zy = zone % 4, zone // 4
    return [(zx + 0.06 + 0.88 * u) / 4.0, (zy + 0.06 + 0.88 * v) / 4.0]

class Builder:
    def __init__(self):
        self.pos, self.uv, self.idx = [], [], []

    def vert(self, p, zone, u, v):
        self.pos.append(p)
        self.uv.append(zone_uv(zone, u % 1.0, min(max(v, 0.0), 1.0)))
        return len(self.pos) - 1

    def tri(self, a, b, c):
        self.idx.extend([a, b, c])

    def quad(self, a, b, c, d):
        self.tri(a, b, c); self.tri(a, c, d)

    def ellipsoid(self, center, radii, zone, seg=9, rings=6, yaw=0.0, pitch=0.0):
        start = len(self.pos)
        cy, sy = math.cos(yaw), math.sin(yaw)
        cp, sp = math.cos(pitch), math.sin(pitch)
        for r in range(rings + 1):
            phi = r / rings * math.pi
            for s in range(seg + 1):
                th = s / seg * math.tau
                lx = radii[0] * math.sin(phi) * math.cos(th)
                ly = radii[1] * math.cos(phi)
                lz = radii[2] * math.sin(phi) * math.sin(th)
                y1, z1 = ly * cp - lz * sp, ly * sp + lz * cp
                p = [center[0] + lx * cy + z1 * sy, center[1] + y1,
                     center[2] - lx * sy + z1 * cy]
                self.vert(p, zone, s / seg, r / rings)
        cols = seg + 1
        for r in range(rings):
            for s in range(seg):
                a = start + r * cols + s
                self.quad(a, a + 1, a + cols + 1, a + cols)

    def tube(self, path, radii, zone, radial=7, cap=True):
        """Tubo oval ao longo de caminho (pescoço, perna, braço, cauda)."""
        start = len(self.pos)
        cols = radial + 1
        t0 = norm(sub(path[1], path[0]))
        ref = [0.0, 1.0, 0.0] if abs(t0[1]) < 0.9 else [1.0, 0.0, 0.0]
        u_axis = norm(cross(ref, t0))
        arc = 0.0
        for i, p in enumerate(path):
            if i:
                arc += math.sqrt(dot(sub(p, path[i - 1]), sub(p, path[i - 1])))
            tan = norm(sub(path[min(i + 1, len(path) - 1)], path[max(i - 1, 0)]))
            u_axis = norm(sub(u_axis, scale(tan, dot(u_axis, tan))))
            v_axis = norm(cross(tan, u_axis))
            ru, rv = radii[i]
            for j in range(cols):
                a = j / radial * math.tau
                wob = 1.0 + 0.03 * math.sin(a * 3 + i * 1.7)
                off = add(scale(u_axis, math.cos(a) * ru * wob),
                          scale(v_axis, math.sin(a) * rv * wob))
                self.vert(add(p, off), zone, j / radial, (arc * 1.6) % 1.0)
        for i in range(len(path) - 1):
            for j in range(radial):
                a = start + i * cols + j
                self.quad(a, a + 1, a + cols + 1, a + cols)
        if cap:
            for ring, flip in [(0, True), (len(path) - 1, False)]:
                c = self.vert(path[ring], zone, 0.5, 0.5)
                base = start + ring * cols
                for j in range(radial):
                    a = base + j
                    if flip:
                        self.tri(a + 1, a, c)
                    else:
                        self.tri(a, a + 1, c)

    def cone(self, base, direction, length, r0, zone, radial=8, r1=0.004):
        d = norm(direction)
        mid = add(base, scale(d, length * 0.55))
        tip = add(base, scale(d, length))
        self.tube([base, mid, tip],
                  [(r0, r0), (r0 * 0.62, r0 * 0.62), (r1, r1)], zone, radial)

    def blade(self, root, tip, width, zone, camber=0.02, thick_dir=None):
        """Lâmina afilada dupla-face (pena, orelha, crista)."""
        axis = sub(tip, root)
        side_ref = thick_dir or [0.0, 1.0, 0.0]
        side = norm(cross(norm(axis), side_ref))
        if dot(side, side) < 0.5:
            side = [1.0, 0.0, 0.0]
        up = norm(cross(side, norm(axis)))
        steps = 5
        rows = []
        for i in range(steps + 1):
            t = i / steps
            c = add(root, scale(axis, t))
            c = add(c, scale(up, camber * math.sin(t * math.pi)))
            w = width * (1.0 - 0.82 * t) * (0.55 + 0.45 * math.sin(min(t * 2.2, 1.0) * math.pi / 2))
            rows.append((self.vert(add(c, scale(side, -w)), zone, 0.0, t),
                         self.vert(add(c, scale(side, w)), zone, 1.0, t)))
        for i in range(steps):
            a, b = rows[i]
            c, d = rows[i + 1]
            self.quad(a, b, d, c)
            self.quad(b, a, c, d)  # verso

    def finish(self):
        for p in self.pos:
            if p[1] < 0.0:
                p[1] = 0.0
        normals = [[0.0, 0.0, 0.0] for _ in self.pos]
        for i in range(0, len(self.idx), 3):
            a, b, c = (self.pos[self.idx[i + k]] for k in range(3))
            n = cross(sub(b, a), sub(c, a))
            for k in range(3):
                acc = normals[self.idx[i + k]]
                acc[0] += n[0]; acc[1] += n[1]; acc[2] += n[2]
        normals = [norm(n) for n in normals]
        return {"pos": self.pos, "norm": normals, "uv": self.uv, "idx": self.idx}

# ---------------------------------------------------------------- espécies
# Zonas do atlas por espécie (índice -> (escuro, claro) RGB)
ZONES = {
    "pastor": {
        0: ((28, 24, 22), (58, 48, 40)),      # manto preto
        1: ((146, 96, 52), (196, 144, 92)),   # tan
        2: ((92, 62, 38), (140, 102, 66)),    # tan escuro focinho/patas
        3: ((12, 10, 10), (30, 26, 24)),      # nariz/olho
        4: ((196, 188, 172), (232, 226, 212)),# dente
        5: ((120, 70, 62), (168, 104, 92)),   # interior orelha
    },
    "aguia": {
        0: ((52, 36, 24), (92, 66, 44)),      # marrom corpo/asas
        1: ((228, 226, 218), (250, 249, 244)),# branco cabeça/cauda
        2: ((196, 144, 28), (240, 190, 52)),  # bico/pés amarelos
        3: ((14, 12, 10), (34, 30, 26)),      # olho/garra
        4: ((70, 50, 34), (116, 88, 60)),     # penas de voo claras na borda
    },
    "gorila": {
        0: ((26, 26, 28), (56, 56, 60)),      # pelo preto
        1: ((128, 132, 136), (182, 186, 190)),# dorso prateado
        2: ((44, 40, 40), (78, 70, 68)),      # pele rosto/peito
        3: ((10, 10, 10), (28, 26, 26)),      # olho
        4: ((200, 192, 176), (236, 230, 216)),# dente
    },
}

def build_pastor():
    b = Builder()
    # Tronco: peito profundo, dorso inclinado, quadril (frente +Z)
    b.ellipsoid([0, 0.55, 0.10], [0.145, 0.175, 0.30], 0)          # caixa torácica/manto
    b.ellipsoid([0, 0.50, -0.22], [0.135, 0.155, 0.20], 0)         # quadril
    b.ellipsoid([0, 0.46, 0.16], [0.125, 0.15, 0.20], 1)           # peito tan
    b.ellipsoid([0, 0.42, -0.10], [0.12, 0.13, 0.24], 1)           # ventre tan
    # Pescoço e cabeça
    b.tube([[0, 0.60, 0.30], [0, 0.70, 0.42]], [(0.105, 0.12), (0.085, 0.095)], 0)
    b.ellipsoid([0, 0.74, 0.48], [0.085, 0.09, 0.11], 1)           # crânio tan
    b.ellipsoid([0, 0.78, 0.44], [0.08, 0.07, 0.09], 0)            # topo preto
    b.tube([[0, 0.71, 0.54], [0, 0.695, 0.66], [0, 0.69, 0.73]],
           [(0.055, 0.05), (0.042, 0.04), (0.03, 0.028)], 2)       # focinho longo
    b.ellipsoid([0, 0.695, 0.745], [0.028, 0.024, 0.03], 3, seg=7, rings=5)  # nariz
    for s in (-1, 1):
        b.blade([s * 0.045, 0.80, 0.44], [s * 0.065, 0.96, 0.40], 0.038, 0,
                camber=0.012, thick_dir=[0, 0, 1])                  # orelha ereta
        b.ellipsoid([s * 0.052, 0.755, 0.545], [0.016, 0.016, 0.016], 3, seg=6, rings=4)
        b.cone([s * 0.032, 0.665, 0.68], [0, -1, 0.25], 0.035, 0.009, 4, radial=5)  # canino
    # Pernas: dianteiras retas, traseiras anguladas; patas tan
    for s in (-1, 1):
        x = s * 0.095
        b.tube([[x, 0.48, 0.28], [x, 0.26, 0.29], [x, 0.07, 0.30]],
               [(0.062, 0.07), (0.042, 0.047), (0.034, 0.037)], 1)
        b.ellipsoid([x, 0.035, 0.335], [0.038, 0.035, 0.065], 2, seg=7, rings=5)
        b.tube([[x, 0.50, -0.30], [x * 1.05, 0.30, -0.38], [x, 0.14, -0.30], [x, 0.07, -0.29]],
               [(0.085, 0.10), (0.058, 0.064), (0.038, 0.042), (0.034, 0.037)], 1)
        b.ellipsoid([x, 0.035, -0.255], [0.038, 0.035, 0.065], 2, seg=7, rings=5)
        for t in (-0.02, 0.0, 0.02):
            b.cone([x + t, 0.03, 0.395], [0, -0.35, 1], 0.03, 0.008, 3, radial=5)
    # Cauda peluda caída com curva
    b.tube([[0, 0.58, -0.40], [0, 0.42, -0.52], [0, 0.24, -0.55], [0, 0.13, -0.50]],
           [(0.045, 0.05), (0.055, 0.06), (0.05, 0.055), (0.028, 0.032)], 0)
    # Realismo ref. Lucas: juba do pescoço, mandíbula, interior da orelha,
    # sobrancelha tan e franja das pernas traseiras
    b.ellipsoid([0, 0.62, 0.34], [0.115, 0.14, 0.13], 1, seg=8, rings=5)
    b.tube([[0, 0.665, 0.52], [0, 0.655, 0.68]], [(0.045, 0.035), (0.028, 0.024)], 2)
    for s in (-1, 1):
        b.blade([s * 0.045, 0.81, 0.445], [s * 0.06, 0.93, 0.41], 0.026, 5,
                camber=0.008, thick_dir=[0, 0, 1])
        b.ellipsoid([s * 0.05, 0.785, 0.535], [0.02, 0.012, 0.02], 1, seg=6, rings=4)
        b.blade([s * 0.10, 0.42, -0.36], [s * 0.105, 0.16, -0.40], 0.035, 0,
                camber=0.01, thick_dir=[1, 0, 0])
    return b.finish()

def build_aguia():
    b = Builder()
    # Corpo em voo nivelado, garras para baixo (pivô nas garras, y=0)
    b.ellipsoid([0, 0.42, 0.02], [0.13, 0.14, 0.30], 0)            # tronco marrom
    b.ellipsoid([0, 0.38, 0.16], [0.115, 0.12, 0.18], 0)           # peito
    b.ellipsoid([0, 0.50, 0.34], [0.085, 0.085, 0.10], 1)          # cabeça branca
    b.tube([[0, 0.50, 0.42], [0, 0.49, 0.50], [0, 0.45, 0.53]],
           [(0.04, 0.045), (0.032, 0.04), (0.012, 0.02)], 2)       # bico curvo amarelo
    for s in (-1, 1):
        b.ellipsoid([s * 0.055, 0.525, 0.40], [0.015, 0.015, 0.015], 3, seg=6, rings=4)
    # Cauda branca em leque
    for i in range(-3, 4):
        ang = i * 0.16
        b.blade([i * 0.018, 0.42, -0.26],
                [math.sin(ang) * 0.34, 0.40, -0.26 - math.cos(ang) * 0.30],
                0.045, 1, camber=0.01)
    # Asas: braço + coberturas + primárias digitadas + secundárias
    for s in (-1, 1):
        shoulder = [s * 0.10, 0.50, 0.14]
        elbow = [s * 0.42, 0.56, 0.10]
        wrist = [s * 0.72, 0.60, 0.02]
        b.tube([shoulder, elbow, wrist], [(0.07, 0.045), (0.055, 0.038), (0.04, 0.03)], 0)
        b.ellipsoid([s * 0.38, 0.545, 0.02], [0.30, 0.035, 0.17], 0, seg=9, rings=5)
        for i in range(6):  # primárias
            t = i / 5
            root = [s * (0.70 + 0.10 * t), 0.60 - 0.01 * t, 0.02 - 0.10 * t]
            tip = [s * (1.02 - 0.05 * t), 0.585, -0.10 - 0.16 * t]
            b.blade(root, tip, 0.038, 4 if i % 2 else 0, camber=0.015)
        for i in range(5):  # secundárias
            t = i / 4
            root = [s * (0.24 + 0.42 * t), 0.545, -0.06]
            tip = [s * (0.26 + 0.44 * t), 0.52, -0.30 + 0.03 * t]
            b.blade(root, tip, 0.05, 0, camber=0.012)
        # Perna emplumada, pé amarelo, garras
        b.tube([[s * 0.07, 0.34, -0.02], [s * 0.08, 0.20, 0.0]],
               [(0.045, 0.05), (0.03, 0.033)], 0)
        b.ellipsoid([s * 0.08, 0.13, 0.02], [0.035, 0.045, 0.05], 2, seg=7, rings=5)
        for a in (-0.5, 0.0, 0.5):
            b.cone([s * 0.08 + math.sin(a) * 0.035, 0.10, 0.05],
                   [math.sin(a) * 0.6, -1, 0.55], 0.11, 0.013, 3, radial=5)
        b.cone([s * 0.08, 0.10, -0.02], [0, -1, -0.6], 0.10, 0.013, 3, radial=5)
    # Realismo ref. Lucas: arco superciliar branco, gola de penas do
    # pescoço e coberturas em camadas sobre as asas
    for s in (-1, 1):
        b.ellipsoid([s * 0.055, 0.545, 0.41], [0.028, 0.014, 0.035], 1, seg=6, rings=4)
        b.ellipsoid([s * 0.34, 0.565, 0.06], [0.22, 0.028, 0.13], 4, seg=8, rings=4)
    b.tube([[0, 0.47, 0.24], [0, 0.50, 0.33]], [(0.095, 0.10), (0.082, 0.088)], 1)
    return b.finish()

def build_gorila():
    b = Builder()
    # Marcha sobre nós dos dedos: costas inclinadas, braços longos ao chão
    b.ellipsoid([0, 0.78, 0.02], [0.30, 0.30, 0.42], 0, pitch=0.35, seg=8, rings=5)   # tronco maciço
    b.ellipsoid([0, 0.88, -0.18], [0.28, 0.24, 0.30], 1, pitch=0.35, seg=8, rings=5)  # dorso prateado
    b.ellipsoid([0, 0.62, 0.18], [0.26, 0.26, 0.28], 0, seg=8, rings=5)               # barriga
    b.ellipsoid([0, 0.80, 0.34], [0.24, 0.16, 0.10], 2, seg=8, rings=5)               # peitoral pele
    # Cabeça com crista sagital e arco superciliar
    b.ellipsoid([0, 1.02, 0.42], [0.155, 0.17, 0.17], 0, seg=8, rings=6)
    b.ellipsoid([0, 1.16, 0.36], [0.045, 0.11, 0.15], 0, seg=7, rings=6)  # crista
    b.ellipsoid([0, 1.06, 0.55], [0.13, 0.055, 0.06], 2, seg=8, rings=6)  # arco superciliar
    b.ellipsoid([0, 0.92, 0.56], [0.11, 0.09, 0.09], 2)               # focinho
    b.ellipsoid([0, 0.965, 0.63], [0.055, 0.035, 0.035], 2, seg=7, rings=5)  # nariz largo
    for s in (-1, 1):
        b.ellipsoid([s * 0.055, 1.045, 0.575], [0.018, 0.018, 0.018], 3, seg=6, rings=4)
        b.ellipsoid([s * 0.155, 1.04, 0.40], [0.03, 0.045, 0.045], 2, seg=6, rings=5)
        b.cone([s * 0.05, 0.875, 0.60], [0, -1, 0.2], 0.055, 0.014, 4, radial=5)  # canino
    # Braços longos até os nós dos dedos no chão
    for s in (-1, 1):
        x = s * 0.34
        b.tube([[x, 0.92, 0.26], [x * 1.06, 0.55, 0.34], [x, 0.16, 0.42]],
               [(0.125, 0.14), (0.095, 0.105), (0.065, 0.07)], 0)
        b.ellipsoid([x, 0.07, 0.46], [0.075, 0.065, 0.10], 2, seg=7, rings=5)  # mão/nós
        for t in (-0.045, -0.015, 0.015, 0.045):
            b.tube([[x + t, 0.09, 0.52], [x + t, 0.035, 0.58]],
                   [(0.02, 0.02), (0.017, 0.017)], 2, radial=4)
    # Pernas curtas e fortes, pés plantígrados
    for s in (-1, 1):
        x = s * 0.20
        b.tube([[x, 0.58, -0.28], [x * 1.1, 0.32, -0.20], [x, 0.12, -0.30]],
               [(0.14, 0.16), (0.10, 0.11), (0.07, 0.075)], 0)
        b.ellipsoid([x, 0.045, -0.22], [0.075, 0.045, 0.13], 2, seg=7, rings=5)
        for t in (-0.04, -0.013, 0.013, 0.04):
            b.tube([[x + t, 0.04, -0.12], [x + t, 0.03, -0.06]],
                   [(0.018, 0.018), (0.015, 0.015)], 2, radial=4)
    # Realismo ref. Lucas: narinas largas, lábios e ombros maciços
    for s in (-1, 1):
        b.ellipsoid([s * 0.028, 0.97, 0.66], [0.016, 0.012, 0.014], 3, seg=5, rings=3)
        b.ellipsoid([s * 0.32, 0.94, 0.24], [0.13, 0.15, 0.15], 0, seg=7, rings=5)
    b.tube([[-0.055, 0.885, 0.625], [0, 0.875, 0.645], [0.055, 0.885, 0.625]],
           [(0.018, 0.014), (0.02, 0.015), (0.018, 0.014)], 2, radial=5)
    return b.finish()

SPECIES = [
    ("SM_Mascote_PastorAlemao_Guilda", "pastor", build_pastor, 0.85, 0.96),
    ("SM_Mascote_AguiaAmericana_Guilda", "aguia", build_aguia, 2.0, 0.62),
    ("SM_Mascote_GorilaCostasBrancas_Guilda", "gorila", build_gorila, 1.10, 1.27),
]

# ---------------------------------------------------------------- textura
def paint_texture(species):
    zones = ZONES[species]
    px = bytearray(TEX * TEX * 3)
    for y in range(TEX):
        v = y / TEX
        for x in range(TEX):
            u = x / TEX
            zone = int(u * 4) + int(v * 4) * 4
            dark, light = zones.get(zone, ((90, 80, 70), (130, 118, 104)))
            # Fios/penas: estrias finas verticais + manchas largas, wrap em u
            ang = u * math.tau
            cx, cy = math.cos(ang) * 2.2 + 5, math.sin(ang) * 2.2 + 5
            big = fbm(cx + v * 3, cy + v * 4, SEED + zone * 37)
            strand = fbm(u * 360, v * 22, SEED + 900 + zone * 53)
            t = min(max(big * 0.75 + strand * 0.55 - 0.18, 0.0), 1.0)
            i = (y * TEX + x) * 3
            for c in range(3):
                val = dark[c] + (light[c] - dark[c]) * t
                px[i + c] = int(round(min(max(val, 0), 255) / 3) * 3)
    return bytes(px)

def encode_png(px, w, h):
    stride = w * 3
    raw = bytearray()
    for y in range(h):
        raw.append(1)
        row = px[y * stride:(y + 1) * stride]
        for x in range(stride):
            left = row[x - 3] if x >= 3 else 0
            raw.append((row[x] - left) & 0xFF)
    def chunk(kind, data):
        c = struct.pack(">I", len(data)) + kind + data
        return c + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr)
            + chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b""))

# ---------------------------------------------------------------- LOD/GLB
def cluster(mesh, cells):
    pos = mesh["pos"]
    mn = [min(p[i] for p in pos) for i in range(3)]
    mx = [max(p[i] for p in pos) for i in range(3)]
    size = [max((mx[i] - mn[i]) / cells, 1e-6) for i in range(3)]
    acc, remap = {}, []
    for vi, p in enumerate(pos):
        key = tuple(min(int((p[i] - mn[i]) / size[i]), cells - 1) for i in range(3))
        if key not in acc:
            acc[key] = [len(acc), [0.0] * 3, [0.0] * 3, [0.0] * 2, 0]
        e = acc[key]
        remap.append(e[0])
        for i in range(3):
            e[1][i] += p[i]
            e[2][i] += mesh["norm"][vi][i]
        e[3][0] += mesh["uv"][vi][0]
        e[3][1] += mesh["uv"][vi][1]
        e[4] += 1
    entries = sorted(acc.values(), key=lambda e: e[0])
    out_pos = [[v / e[4] for v in e[1]] for e in entries]
    out_norm = [norm([v / e[4] for v in e[2]]) for e in entries]
    out_uv = [[v / e[4] for v in e[3]] for e in entries]
    idx = []
    for i in range(0, len(mesh["idx"]), 3):
        a, b, c = (remap[mesh["idx"][i + k]] for k in range(3))
        if a != b and b != c and a != c:
            idx.extend([a, b, c])
    return {"pos": out_pos, "norm": out_norm, "uv": out_uv, "idx": idx}

def lod_chain(mesh):
    # Clustering adaptativo determinístico: mira as razões nominais
    # 0.5/0.25/0.12 do contrato Forge3D (banda aceita 0.3..0.75 por passo).
    base = len(mesh["idx"]) // 3
    lods = [mesh]
    for target in (0.5, 0.25, 0.12):
        best = None
        for cells in range(40, 3, -1):
            cand = cluster(mesh, cells)
            tris = len(cand["idx"]) // 3
            if tris <= base * target * 1.2:
                best = cand
                break
            best = cand
        lods.append(best)
    return lods

def encode_glb(name, lods, png):
    bin_buf = bytearray()
    views, accessors, meshes, nodes = [], [], [], []
    def push(data, target=None):
        off = len(bin_buf)
        bin_buf.extend(data)
        view = {"buffer": 0, "byteOffset": off, "byteLength": len(data)}
        if target:
            view["target"] = target
        views.append(view)
        return len(views) - 1
    for mi, mesh in enumerate(lods):
        pos_b = b"".join(struct.pack("<3f", *p) for p in mesh["pos"])
        norm_b = b"".join(struct.pack("<3f", *n) for n in mesh["norm"])
        uv_b = b"".join(struct.pack("<2f", *t) for t in mesh["uv"])
        idx_b = b"".join(struct.pack("<I", i) for i in mesh["idx"])
        pv, nv, tv, iv = (push(pos_b, 34962), push(norm_b, 34962),
                          push(uv_b, 34962), push(idx_b, 34963))
        mn = [min(p[i] for p in mesh["pos"]) for i in range(3)]
        mx = [max(p[i] for p in mesh["pos"]) for i in range(3)]
        base = len(accessors)
        accessors.append({"bufferView": pv, "componentType": 5126,
                          "count": len(mesh["pos"]), "type": "VEC3",
                          "min": mn, "max": mx})
        accessors.append({"bufferView": nv, "componentType": 5126,
                          "count": len(mesh["pos"]), "type": "VEC3"})
        accessors.append({"bufferView": tv, "componentType": 5126,
                          "count": len(mesh["pos"]), "type": "VEC2"})
        accessors.append({"bufferView": iv, "componentType": 5125,
                          "count": len(mesh["idx"]), "type": "SCALAR"})
        lod_name = f"{name}_LOD{mi}"
        meshes.append({"name": lod_name, "primitives": [{
            "attributes": {"POSITION": base, "NORMAL": base + 1,
                           "TEXCOORD_0": base + 2},
            "indices": base + 3, "material": 0, "mode": 4}]})
        nodes.append({"mesh": mi, "name": lod_name})
    while len(bin_buf) % 4:
        bin_buf.append(0)
    img_view = push(png)
    while len(bin_buf) % 4:
        bin_buf.append(0)
    doc = {
        "asset": {"version": "2.0", "generator": "forge3d-glb-export"},
        "scene": 0, "scenes": [{"nodes": [0]}], "nodes": nodes,
        "meshes": meshes,
        "materials": [{"name": f"M_{name}", "pbrMetallicRoughness": {
            "baseColorTexture": {"index": 0}, "metallicFactor": 0.0,
            "roughnessFactor": 0.94}}],
        "images": [{"name": f"M_{name}", "mimeType": "image/png",
                    "bufferView": img_view}],
        "textures": [{"sampler": 0, "source": 0}],
        "samplers": [{"magFilter": 9729, "minFilter": 9987,
                      "wrapS": 10497, "wrapT": 10497}],
        "buffers": [{"byteLength": len(bin_buf)}],
        "bufferViews": views, "accessors": accessors,
    }
    json_b = json.dumps(doc, separators=(",", ":"), sort_keys=True).encode()
    json_b += b" " * (-len(json_b) % 4)
    total = 12 + 8 + len(json_b) + 8 + len(bin_buf)
    out = struct.pack("<3I", 0x46546C67, 2, total)
    out += struct.pack("<2I", len(json_b), 0x4E4F534A) + json_b
    out += struct.pack("<2I", len(bin_buf), 0x004E4942) + bytes(bin_buf)
    return out

# ---------------------------------------------------------------- preview
def render_preview(mesh, tex_px, w=540, h=675):
    """Rasterizador software determinístico (render, não screenshot)."""
    # Câmera 3/4 frontal, luz direcional simples, sombra de contato.
    yaw, pitch = -0.65, 0.32
    cy, sy = math.cos(yaw), math.sin(yaw)
    cp, sp = math.cos(pitch), math.sin(pitch)
    center = [sum(p[i] for p in mesh["pos"]) / len(mesh["pos"]) for i in range(3)]
    def project(p):
        x, y, z = p[0] - center[0], p[1] - center[1], p[2] - center[2]
        x1, z1 = x * cy + z * sy, -x * sy + z * cy
        y2, z2 = y * cp - z1 * sp, y * sp + z1 * cp
        return x1, y2, z2
    pts = [project(p) for p in mesh["pos"]]
    span_x = max(p[0] for p in pts) - min(p[0] for p in pts)
    span_y = max(p[1] for p in pts) - min(p[1] for p in pts)
    s = min(w * 0.86 / span_x, h * 0.78 / span_y)
    ox, oy = w / 2, h * 0.52
    img = bytearray(w * h * 3)
    for y in range(h):
        t = y / h
        r, g, bcol = int(196 - 70 * t), int(214 - 66 * t), int(228 - 58 * t)
        for x in range(w):
            i = (y * w + x) * 3
            img[i], img[i + 1], img[i + 2] = r, g, bcol
    # chão + sombra
    ground_y = int(oy + (max(p[1] for p in pts) * -1 + (center[1])) * 0 + h * 0.30)
    for y in range(ground_y, h):
        for x in range(w):
            i = (y * w + x) * 3
            img[i], img[i + 1], img[i + 2] = 122, 116, 96
    tris = []
    light = norm([-0.45, 0.8, 0.55])
    for i in range(0, len(mesh["idx"]), 3):
        ids = mesh["idx"][i:i + 3]
        depth = sum(pts[k][2] for k in ids) / 3
        tris.append((depth, ids))
    zbuf = [-1e9] * (w * h)
    for _, ids in tris:
        scr = [(ox + pts[k][0] * s, oy - pts[k][1] * s) for k in ids]
        minx = max(int(min(p[0] for p in scr)), 0)
        maxx = min(int(max(p[0] for p in scr)) + 1, w - 1)
        miny = max(int(min(p[1] for p in scr)), 0)
        maxy = min(int(max(p[1] for p in scr)) + 1, h - 1)
        (x0, y0), (x1, y1), (x2, y2) = scr
        den = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
        if abs(den) < 1e-9:
            continue
        uvs = [mesh["uv"][k] for k in ids]
        norms = [mesh["norm"][k] for k in ids]
        for yy in range(miny, maxy + 1):
            for xx in range(minx, maxx + 1):
                a = ((y1 - y2) * (xx - x2) + (x2 - x1) * (yy - y2)) / den
                bb = ((y2 - y0) * (xx - x2) + (x0 - x2) * (yy - y2)) / den
                cc = 1 - a - bb
                depth_px = a * pts[ids[0]][2] + bb * pts[ids[1]][2] + cc * pts[ids[2]][2]
                if a >= 0 and bb >= 0 and cc >= 0 and depth_px > zbuf[yy * w + xx]:
                    zbuf[yy * w + xx] = depth_px
                    u = a * uvs[0][0] + bb * uvs[1][0] + cc * uvs[2][0]
                    v = a * uvs[0][1] + bb * uvs[1][1] + cc * uvs[2][1]
                    nx = a * norms[0][0] + bb * norms[1][0] + cc * norms[2][0]
                    ny = a * norms[0][1] + bb * norms[1][1] + cc * norms[2][1]
                    nz = a * norms[0][2] + bb * norms[1][2] + cc * norms[2][2]
                    shade = 0.42 + 0.58 * max(nx * light[0] + ny * light[1] + nz * light[2], 0.0)
                    tx = min(max(int(u * (TEX - 1)), 0), TEX - 1)
                    ty = min(max(int(v * (TEX - 1)), 0), TEX - 1)
                    ti = (ty * TEX + tx) * 3
                    i = (yy * w + xx) * 3
                    img[i] = min(int(tex_px[ti] * shade), 255)
                    img[i + 1] = min(int(tex_px[ti + 1] * shade), 255)
                    img[i + 2] = min(int(tex_px[ti + 2] * shade), 255)
    return encode_png(bytes(img), w, h)

# ---------------------------------------------------------------- forja
def forge(out_dir):
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    results = []
    for name, species, build, min_len, max_h in SPECIES:
        mesh = build()
        lods = lod_chain(mesh)
        tris = [len(m["idx"]) // 3 for m in lods]
        tex = paint_texture(species)
        png = encode_png(tex, TEX, TEX)
        glb = encode_glb(name, lods, png)
        glb2 = encode_glb(name, lod_chain(build()), png)
        assert glb == glb2, f"{name}: determinismo quebrado"
        assert tris[0] <= BUDGET_TRIS, f"{name}: LOD0 {tris[0]} > {BUDGET_TRIS}"
        assert all(tris[i] < tris[i - 1] for i in range(1, 4)), f"{name}: LOD {tris}"
        mn = [min(p[i] for p in mesh["pos"]) for i in range(3)]
        mx = [max(p[i] for p in mesh["pos"]) for i in range(3)]
        length = max(mx[0] - mn[0], mx[2] - mn[2])
        assert abs(mn[1]) < 0.02, f"{name}: pivô y={mn[1]}"
        assert length >= min_len * 0.92, f"{name}: escala {length:.2f} m"
        assert mx[1] <= max_h + 0.05, f"{name}: altura {mx[1]:.2f} m"
        (out / f"{name}.glb").write_bytes(glb)
        (out / f"{name}_basecolor.png").write_bytes(png)
        (out / f"{name}_preview.png").write_bytes(render_preview(mesh, tex))
        sha = hashlib.sha256(glb).hexdigest()
        print(f"FORGE {name}.glb {len(glb)} bytes tris {tris} "
              f"{mx[0]-mn[0]:.2f}x{mx[1]-mn[1]:.2f}x{mx[2]-mn[2]:.2f} m sha256 {sha}")
        results.append((name, tris, sha))
    print("FORGE ALL PASS")
    return results

if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="assets/mascotes-guilda")
    args = ap.parse_args()
    try:
        forge(args.out)
    except AssertionError as e:
        print(f"FORGE FAIL {e}", file=sys.stderr)
        sys.exit(1)
