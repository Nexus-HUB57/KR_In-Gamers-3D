# Geração Neural de 3D: o Estado da Arte 2025–2026

## Latentes estruturados (TRELLIS)

TRELLIS (Microsoft) virou a referência de shape-gen: um grade esparso-voxel (SLAT) de 64³ × 8 canais integra features multiview de um foundation model visual, e decodificadores distintos produzem Radiance Fields, 3D Gaussians ou malha — com Rectified Flow Transformer como backbone. Os parâmetros oficiais de amostragem viraram receita de mercado: seed fixa, ss_guidance_strength 7,5 com 12 passos na etapa estrutural, slat_guidance 3,0 com 12 passos na etapa de aparência, mesh_simplify 0,95 e texture_size 1024 (faixa 512–2048). Persistir esses valores como receita é o que torna um asset reprodutível de ponta a ponta.

## A família Hunyuan3D

A linha Tencent evoluiu 2.0 → 2.1 → 2.5 → Omni → Studio → Buffalo: o 2.0 junta um DiT de fluxo sobre VAE de malha com o Hunyuan3D-Paint para texturas; o 2.1 é o pipeline PBR de produção (shape 3,3B + paint 2B, metallic e subsurface, código de treino aberto, saída binária pronta para jogo); o 2.5 escala para o foundation model LATTICE de até 10B; o Omni aceita voxels, nuvens de pontos, bounding boxes e poses esqueléticas como condicionamento; o Studio adiciona geração por partes, polygon generation e Semantic UV. Parâmetro prático central: octree_resolution entre 256 e 384 controla o trade-off detalhe × contagem de triângulos.

## Reconstrução rápida

TripoSR (licença MIT) devolve uma malha a partir de uma imagem em menos de 0,5 s — serve para rascunho e volume de produção. O SPAR3D (Stability, 2025) usa dois estágios: difusão rápida de nuvem de pontos (editável em tempo real pelos pontos de controle) e regressão de malha que entrega geometria com UV em menos de 1 segundo. O TripoSG aplica rectified flow em escala para síntese de shape. Regra da Forge: geradores rápidos produzem o bloco bruto; a qualidade final vem do estágio de retopologia e material nativos.

## Parâmetros que viram receita

Todo sampler do estado da arte expõe o mesmo painel: seed (reprodutibilidade), guidance scale (aderência ao condicionamento × criatividade), passos de amostragem (custo × qualidade), resolução de volume (octree/voxel) e resolução de textura. Destilações tipo Turbo/Fast cortam passos e guidance sem treinar nada — úteis para iteração; o preset cheio fica para o cook final. Guardar seed e parâmetros no ledger do asset é obrigação, não opção: sem isso, o asset não é reproduzível nem auditável.

## Regras para o pipeline da Forge

GLB-first: Hunyuan3D 2.1 e TRELLIS já exportam o asset texturizado pronto para o motor — validar qualquer saída externa com o auditor G100 antes de aceitar. Estágios com cache intermediário (shape → UV → material) permitem regenerar só o que falhou, sem refazer a cadeia. Nunca hardcodar nome de modelo: Meshy deprecou o meshy-6 com data marcada e rodou duas gerações em meses — manter tabela de provedores com datas de deprecação. Saída externa é insumo, não contrato: a cadeia nativa (exportador Rust + auditor) continua sendo a fonte da verdade.
