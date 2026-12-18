# Texturas de exemplo (baked PBR)

Texturas ORM/preparadas para os exemplos `monolith.spec.json` e `snaptrap.spec.json`.

## Arquivos binários (não versionados via API de texto)

As texturas PNG são binários e ficam **fora do Git** gerado via Contents API:

- `obsidian_baseColor.png` — 256×256 RGBA (albedo sRGB)
- `obsidian_normal.png` — 256×256 RGBA (normal map, tangent space)
- `obsidian_orm.png` — 256×256 RGBA (R=AO, G=Roughness, B=Metallic, Non-Color)

## Como regenerar

O baker FBM do ZFORGE reproduz os mesmos PNGs (determinístico, mesma seed):

```bash
node src/cli.js bake --preset obsidian --size 256 --out examples/textures
```

Ou extraia do bundle de release (`KR_In-Gamers-3D_bundle.zip`), que contém
os 3 PNGs já cozidos junto com o whitepaper e o diagrama de arquitetura.

## Contrato

- Espaço de cor: baseColor = sRGB; normal e ORM = linear/Non-Color (padrão glTF 2.0).
- O viewport Rust (`crates/viewport_wgpu`) consome ORM com `orm_factors`
  (x=AO strength, y=roughness, z=metallic, w=alpha cutoff) — ver
  `shaders/pbr_orm.wgsl` e `hardwriten/conventions.md` (regras 6–7).
