# Texturização por Difusão: Cascata PBR 2026

## Três gerações de técnica

TEXTure (2023) pinta por visões sucessivas com um modelo depth-to-image e trimaps (manter/refinar/regenerar) por visão. Text2Tex trouxe inpainting guiado por profundidade com máscara dinâmica por texel — que evita texéis esticados — e escolha automática da próxima melhor visão. Paint3D (CVPR 2024) fechou o ciclo coarse-to-fine: visões por difusão 2D → fusão multi-view → dois refinadores em UV (UV Inpainting fecha buracos; UVHD eleva resolução e remove a iluminação assada), entregando mapas 2K lighting-less re-lightáveis. Essa linhagem define o vocabulário de todo pipeline de pintura neural até hoje.

## A cascata albedo → MR

O consenso 2025-2026 (MCMat, MVPainter, UltraTex, MIKU, Mat-PMG) é gerar em cascata: primeiro albedo e normais condicionados pela geometria (ControlNet geométrico), depois o mapa MR (metallic-roughness) condicionado no albedo e na segmentação por partes. A razão física: MR é de baixa frequência por parte e ambíguo sem contexto — decidir metalness antes do albedo produz cores base impossíveis ao re-lightar. UltraTex ainda injeta priors semânticos de material de um VLM e alinhamento fotométrico; Mat-PMG usa segmentação material-aware (BM-SAM) com adapter de priors por parte e cross-attention mascarada.

## Anti-ambiguidade metal/dielétrico

ReMeDi (2026) reparametrizou o problema central: em vez de um único gerador decidir albedo e metalness juntos, modela a cor base como blend ponderado por metalness das duas hipóteses extremas — all-metal e all-dielectric — com duas redes especializadas. Para pipelines procedurais a lição é direta: quando o gerador não decide metalness, gerar as duas hipóteses e mesclar pela máscara de metalness evita reflexos quebrados e cores base fisicamente inválidas sob iluminação variável.

## Painel de parâmetros prático

Hunyuan3D-Paint 2.1 (referência open-source): seis visões por passe em 512 px, cerca de 21 GB de VRAM, export GLB direto. Meshy 2026: set PBR completo (cor base, metalness, rugosidade, normais) com toggle dedicado, resoluções 2K/4K/8K, modo remove lighting e pintura direta no modelo (N1) para reduzir costura. A combinação resolução por tile com overlap controlado e âncoras visuais multi-view continua sendo o que separa textura de produção de brinquedo gerado.

## Regras de PBR no gerador

Nunca assar luz no albedo — mapas lighting-less ou remoção de iluminação são obrigatórios para re-lighting. MaterialX 1.39+ com OpenPBR Surface é o contrato de shading portável entre DCCs e motores; para camadas (verniz, tecido, vidro), usar as extensões oficiais do glTF 2.0 em vez de inverter canais — ver o doc de extensões KHR da base. O validador da Forge deve recusar albedo com oclusão embutida: os erros comuns já catalogados no doc PBR metallic-roughness valem para qualquer insumo neural que entre na cadeia.
