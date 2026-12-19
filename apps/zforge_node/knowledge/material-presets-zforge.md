# Catálogo de Presets PBR do ZFORGE

## Como usar presets

No AssetSpec, um material é `{ "preset": "moss" }` — o compilador resolve baseColor, metallic e roughness com valores testados. Override pontual: `{ "preset": "acid", "roughness": 0.15 }`. O preset também alimenta o baker: `zforge bake --preset moss --size 256` cozinha baseColor/normal/ORM procedurais coerentes com o material.

## Metais

- **iron**: #8a8d91, metallic 1.0, rough 0.45 — ferramentas, engrenagens, sucata.
- **gold**: #ffd479, metallic 1.0, rough 0.18 — moedas, relics, detalhe de templos.
- **copper**: #e0835a, metallic 1.0, rough 0.25 — tubulações, destrores oxidáveis.
- **brushedSteel**: #c9cdd2, metallic 1.0, rough 0.32 — painéis, botânica industrial.
- **chrome**: #eef1f4, metallic 1.0, rough 0.06 — lâminas, refletores, sci-fi.

## Orgânicos (distrito Priadus do Khaaos_Run)

- **moss**: #4a7a3a, rough 0.92 — pedras úmidas e ruínas engolidas pela mata.
- **vine**: #3d6b34, rough 0.85 — cipós e folhagens articuladas.
- **swampRoot**: #4a3a28, rough 0.88 — raízes submersas e caules.
- **bark**: #5b4230, rough 0.95 — troncos, tocos, pontas de lança.
- **acid**: #8cff2e com emissivo verde intenso — os dentes e iscas da flora carnívora; emissiveStrength 1.6 garante leitura no escuro do pântano.

## Minerais e sintéticos

- **obsidian**: #12161c, metallic 0.1, rough 0.22 — monólitos e artefatos arcanos.
- **stone**: #8f8f8a, rough 0.9 — muros, degraus de templos.
- **sandstone**: #c9b18a, rough 0.95 — desertos e ruínas secas.
- **jade**: #3fa88a, rough 0.35 — pedras semipreciosas, alta reflexão de subsurface fake.
- **bone**: #e8e0c8, rough 0.7 — crânios, fósseis, totens.
- **plasticWhite/plasticRed**: rough 0.35–0.4 — protótipos e pickups.
- **rubberDark**: #1c1c1e, rough 0.98 — solas, mangueiras, vedações.

## Receita: combinando com o baker

1. Escolha o preset e anote metallic/roughness — o baker já jittera roughness pelo FBM (cavidades mais foscas). 2. Para pedra e obsidiana, period 4 com 5 oitavas fraturam bem; para musgo, period 6 com 3 oitavas (bolhas orgânicas). 3. Use normalStrength 2.2 como padrão; desça para 1.2 em metais escovados. 4. Assegure que o asset referencie os PNGs em material.maps { baseColor, orm, normal } — o exportador embute no GLB com os fatores em 1.0.

## Erros a evitar

Metallic intermediário sem máscara de sujeira, roughness chapado em material que devia variar, e albedo escuro demais para oclusão (compenso com AO no ORM, nunca clareando o albedo). Presets existem para eliminar essas decisões erradas de cima do zero.
