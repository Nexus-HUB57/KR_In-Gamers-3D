# Adan/Eva — agentes AI de produção 3D e ponte UE5.8 `v1`

## Escopo

Este documento define a fronteira entre `KR_In-Gamers-3D` e `Khaaos_Run` para os **Agentes AI Adan e Eva**. Eles não são avatares jogáveis: são agentes de desenvolvimento responsáveis por modelagem 3D, materiais, texturas, rigging, animação, otimização, catalogação e QA visual.

- **Adan**: mesh, retopologia, rigging, animação, LOD e otimização.
- **Eva**: texturas PBR, materiais, shaders, catalogação, QA visual e proveniência.

O runtime UE5.8 é consumidor dos artefatos produzidos pelos agentes. O `KhaaosLocomotionCore` permanece a política única de movimento dos personagens que eventualmente consumirem esses outputs.

## Estado atual

A sincronização está em `agent_contract_ready_source_jobs_pending`. O manifesto define os inputs, outputs, procedência e gates, mas a auditoria não encontrou um job/asset final Adan ou Eva versionado para promover. Por isso os campos de fonte e hash permanecem pendentes.

A Agente Eva de nomeação/catálogo e a Eva agente de produção compartilham governança de proveniência, mas nenhuma delas constitui um avatar. O nome não é evidência de mesh, rig ou personagem.

## Contrato de saída

Cada entrega deve possuir:

- `source_path` relativo e confinado ao repositório;
- `source_sha256` recalculado;
- `license_status` explícito;
- versão do gerador e parâmetros reprodutíveis;
- mesh/GLB, rig e clipes quando aplicável;
- materiais e mapas PBR quando aplicável;
- LODs monotônicos;
- limites de slots de material e influências de skin;
- relatório de QA determinístico.

O alvo UE5.8 usa centímetros, frente `+X`, chão `Z`, `SK_Manny` e `RTG_Mixamo_To_SK_Manny` quando o output for um personagem animado.

## Movimento humanizado como contrato downstream

Adan não implementa uma política de locomoção alternativa, e Eva não decide movimento. Quando um artefato de personagem entrar no runtime, ele deverá consumir `KhaaosLocomotionCore`, que fornece suavização de velocidade/direção, lean por aceleração, passada, aterrissagem, turn-in-place, respiração, head look, foot IK, distance matching e network smoothing.

Os estados downstream são `idle`, `walk`, `run`, `sprint`, `crouch`, `slide`, `jump`, `land`, `turn_in_place`, `ads`, `reload` e `hit_react`. A aceitação rejeita foot sliding acima de 2 cm, root drift, escala não uniforme e desalinhamento de socket acima de 0,5 cm.

## Orçamento visual

O output de gameplay observa 20.000 / 11.000 / 6.000 / 2.500 triângulos em LOD0–LOD3, até quatro slots de material no LOD0, no máximo oito influências de skin, texture streaming e KTX2/meshopt. Materiais hero usam o perfil PBR/pele do runtime e exigem aceite separado.

## Gates de promoção

1. Job de agente e artefato de saída presentes.
2. Proveniência, licença e SHA-256 verificados.
3. Rebuild determinístico reproduzindo o output esperado.
4. Estrutura GLB/FBX, UV, materiais, skinning e LOD válidos.
5. Intake UE5.8 e retarget válidos quando aplicável.
6. Automation Tests do runtime e locomoção aprovados quando aplicável.
7. QA visual e performance medidos em runner UE5.8 licenciado.
8. `release_ready=true` somente após todos os gates.

Até lá, o estado oficial é `agent_contract_ready_source_jobs_pending`.
