# Assets Forge3D

## SM_Barril_CIGKV — primeiro asset (2026-12-16)

Barril de combustível enferrujado do CIGKV, gerado pelo motor Forge3D
(`cargo run -p glb_export --bin forge_barrel -- --out assets`), receita
procedural determinística com seed 57 — mesmos bytes em qualquer máquina.

- Corpo lathe com nervuras reais, amassados seedados, tampa com bujões
- Textura baseColor 512x512 pintada por ruído (oliva militar desbotado,
  ferrugem, escorrido, stencil KR-57/CIGKV), PNG sem dependências
  (filtro Sub + DEFLATE Huffman fixo + LZ77 em Rust puro)
- 1 material PBR (metallic 0.35, roughness 0.82), textura embutida
- Cadeia LOD0..LOD3 no mesmo .glb; só o LOD0 entra na cena
- Tris: LOD0 1592, LOD1 1135, LOD2 458, LOD3 148 (teto G100: 2000)
- Pivô na base, altura 0,884 m, raio máximo 0,306 m

Destino: `game-runtime/public/assets/models/barrel.glb` no Khaaos_Run
(só o asset atravessa entre os repos; sincronização de código depois da
prova no G100 do Lucas).

Aprendizados do ciclo:
- O `glb_export` não tinha material/textura: nasceu `encode_glb_asset`
  (1 material PBR + PNG embutido + cena só LOD0).
- LOD1 via meshopt `simplify_sloppy` parou em 1135 tris (alvo 796):
  a razão alvo nem sempre é atingida em malha fechada com costura UV.
- Textura com grão fino estoura o PNG (370 KB); quantizar cor e reduzir
  grão levou a 133 KB sem leitura "pintada".
