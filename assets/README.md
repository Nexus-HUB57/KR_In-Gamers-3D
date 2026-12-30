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

## SM_Apache — helicóptero de guerra (2026-12-24)

Apache (AH-64) forjado como família nova após o veredito de Lucas
("helicóptero falso, brinquedo"): receita
`crates/glb_export/src/bin/forge_apache.rs`
(`cargo run -p glb_export --bin forge_apache -- --out assets`),
determinística com seed 57 — mesmos bytes em qualquer máquina,
provado por dupla forja no próprio binário.

- Fuselagem loftada por estações com normais suaves (laterais planas,
  dorso angular), cockpit tandem escalonado com vidros e molduras,
  naceles com admissão/escape, stub wings com pods de foguetes
  (face com 19 tubos) e 4 Hellfire em trilhos, canhão M230 de queixo
  com calha de munição, sensores TADS/PNVS, rotor principal de 4 pás
  afiladas com droop e faixa de ponta, rotor de cauda em X,
  estabilizador, trem de pouso com sponsons, cortadores de fio,
  chaff/flare, antenas
- Atlas baseColor 512² por zonas (oliva de guerra desgastado,
  painéis/rebites, fuligem, poeira, stencil KR-57/DANGER), 1 material
  PBR (metallic 0.28, roughness 0.64)
- Orçamento hero G100 declarado: LOD0 3.454 tris (teto 3.500, máx. 2
  instâncias simultâneas — classe distinta dos props de 2.000 tris),
  LODs 3.454 / 1.695 / 827 / 374, 1 draw call por instância
- Escala real: rotor Ø14,6 m (projetado 14,07 m nas pás a 17°),
  fuselagem ~15 m, altura 4,35 m, pivô na base (rodas em y=0),
  frente +Z
- GLB 411.740 bytes, SHA-256 em `panel/measured-status.json`
  (`npm run measure`); preview offline por
  `tools/render_preview.py` em `SM_Apache_preview.png`

Destino: atravessa para o Khaaos_Run só após o veredito F1 de Lucas
no moto g(100) (`panel/preview.html`, asset "Apache de guerra") —
forjado e medido não é aprovado.

## Ossadas de baleia de Arukheea — família EVA/Ben3 (2026-12-25)

Correção designada por Lucas à EVA (nosso Ben3, sob controle do Ben57)
após o veredito "ossadas reais e muitas, de vários tamanhos" — a ossada
anterior lia como brinquedo. Receita
`crates/glb_export/src/bin/forge_ossadas_baleia.rs`
(`cargo run -p glb_export --bin forge_ossadas_baleia -- --out assets`),
determinística com seed 57, dupla forja byte-idêntica provada no
próprio binário. Cada variante e cada job nomeados oficialmente pela
EVA via `nomear` (`panel/eva-registro.json`).

- Seção transversal oval variável (nunca cilindro perfeito), afilamento
  e curvatura por osso com variação seedada, pontas fraturadas, atlas
  baseColor 512² de osso envelhecido (off-white acinzentado, areia,
  alga, rachaduras), 1 material PBR (metallic 0, roughness 0,92),
  assentamento semi-enterrado com pivô na base (y=0, nada flutuando)
- `SM_Ossada_Toracica_Arukheea` (hero, teto 3.500): caixa torácica
  completa, 12 vértebras com processos, 11 pares de costelas (2
  quebradas), 14,52 m — LODs 3.168 / 1.428 / 514 / 298 tris
- `SM_Ossada_Cranio_Arukheea` (prop, teto 1.500): rostrum alongado,
  caixa craniana, órbitas, barbatana, mandíbula separada, 5,25 m —
  LODs 1.198 / 573 / 243 / 119 tris
- `SM_Ossada_Coluna_Arukheea`: coluna parcial em arco, costelas
  quebradas em alturas distintas, 8,97 m — LODs 1.408 / 583 / 280 / 24
- `SM_Ossada_Escapula_Arukheea`: escápula/pélvis em lâmina + nadadeira
  (úmero, rádio/ulna, falanges), 5,01 m — LODs 1.482 / 672 / 304 / 125
- `SM_Ossos_Soltos_Arukheea`: vértebras/costelas/ossos longos
  espalhados para densidade do cemitério — LODs 1.140 / 539 / 266 / 108
- Previews offline por `tools/render_preview.py` (3 ângulos conferidos;
  o principal versionado ao lado de cada GLB)

Destino: atravessam para o Khaaos_Run só após o giro/veredito F1 de
Lucas no moto g(100) (`panel/preview.html`) — forjado e medido não é
aprovado, e a correção do mundo (densidade, posicionamento, tsunami,
palmeiras, navios, caminhões) é frente separada já mapeada.

## SM_LanchaDesembarque_Arukheea — Higgins, primeiro artefato da Ponte SERE (2026-12-29)

Lancha de desembarque Higgins/LCVP de Arukheea, receita
`tools/forge_lancha_desembarque.py` (Python determinístico, seed 57,
dupla forja byte-idêntica provada), primeiro artefato a nascer pela
Ponte SERE (`PONTE_SERE.md`): procedência por SHA-256 recalculado dos
bytes, nascimento oficial via `nomear` da EVA —
**RUGEBALEPOKABIMIPA** (índice 36, convite em
`agents/Agente_Eva/SERE/convite_lancha_desembarque.json`, registro em
`panel/eva-registro.json`).

- Casco fundo chato 3,56 × 2,46 × 11,05 m medidos, proa quadrada em
  −Z, poço nervurado, caixa de motor, cuba do timoneiro, numeração
  própria KR-57, pivô na base (y=0, linha d'água ref. y=0,45)
- Rampa de proa articulada como nó separado (pivô [0, 0.18, −5.32],
  fenda de visada, animação `rampa_abre_15s_protocolo` 0→98°)
- Atlas baseColor 512² aço naval/sal/ferrugem embutido, 1 material
  PBR (metallic 0,35, roughness 0,82), cena só com o grupo LOD0
  (contrato do loader do jogo, regra 10)
- LODs (casco+rampa somados): 2.066 / 1.430 / 1.250 / 454 tris —
  teto 3.500 do convite da ponte, override nomeado em
  `src/studio/audit.mjs`; GLB 534.908 bytes, SHA-256
  `b4c636bcf539df50ba9208ae571c410f0b793fbd18022872fe4b1b66ec7bca86`
- Previews 3 ângulos em `assets/previews/` (principal ao lado do GLB)

Destino: `game-runtime/public/assets/models/higgins.glb` no
Khaaos_Run, frota instanciada do desembarque naval substituindo o
fallback procedural só quando o GLB pousa. Travessia como entregue
só fecha com o veredito de Lucas no G100 (trava 3 da ponte) —
forjado, nomeado e medido não é aprovado.
