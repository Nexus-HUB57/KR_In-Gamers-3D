# Adan/Eva — agentes AI de sistemas 3D e ponte UE5.8 `v1`

## Missão

Adan e Eva são **Agentes AI de desenvolvimento em nível Devs Ph.D.**. Eles criam sistemas, pipelines e núcleos de processamento para o ecossistema 3D, além dos assets que esses sistemas produzem. Não são avatares jogáveis.

- **Adan**: arquitetura de sistemas, núcleos de geometria e animação, modelagem, retopologia, rigging, LOD, otimização e pipelines determinísticos.
- **Eva**: arquitetura de sistemas, núcleos de texturas/materiais/shaders, processamento PBR, catalogação, QA visual, proveniência e validação.

O runtime UE5.8 é consumidor dos outputs. O `KhaaosLocomotionCore` permanece a política única de movimento dos personagens que eventualmente consumirem esses outputs.

## O que caracteriza nível Devs Ph.D.

Cada núcleo ou sistema entregue deve ser auditável e reproduzível. O pacote mínimo é:

1. nota de arquitetura e contrato público;
2. implementação executável;
3. núcleo puro e determinístico quando possível;
4. testes unitários e gate E2E/smoke;
5. benchmark ou orçamento explícito;
6. replay determinístico ou seed/input stream estável;
7. proveniência hash-first e licença;
8. documentação das limitações e do que ainda não foi medido.

Núcleos não podem depender silenciosamente de rede, memória ilimitada, estado global ou aleatoriedade não registrada. Falhas de schema, proveniência, replay ou orçamento devem ser fail-closed.

## Orquestração conjunta no Sandbox Forge3D

Adan e Eva trabalham como uma dupla cooperativa no Sandbox Ubuntu da plataforma `gcodegames.top/forge3d`. O workspace compartilhado contém contratos, inputs, seeds, resultados intermediários, testes e manifests de proveniência. O coordenador executável é `agent_core::JointOrchestration`.

O fluxo mínimo é:

1. Adan recebe o input de design e produz o resultado geométrico determinístico.
2. Eva recebe o mesmo `workspace_id`, seed e input de design para produzir materiais/texturas.
3. Eva executa QA e devolve um veredito/revisão para Adan quando houver divergência.
4. O gate conjunto compara replay tokens, proveniência, orçamento e estado do workspace.
5. Somente o resultado aprovado atravessa para o consumidor UE5.8.

O núcleo conjunto recusa workspace vazio, input inválido, dependência de rede e orçamento excedido. A referência à plataforma externa é contratual; a conectividade real com `gcodegames.top` não foi declarada como validada neste sandbox.

## Estado atual

A sincronização está em `agent_contract_ready_source_jobs_pending`. O contrato está presente, mas a auditoria não encontrou um job ou output final Adan/Eva versionado para promover. Os campos de fonte, hash e execução permanecem pendentes.

A Eva de sistemas/produção e a capacidade Eva de nomeação/catálogo compartilham governança de proveniência, mas não são personagens. O nome não é evidência de mesh, rig ou núcleo executado.

## Núcleos e outputs esperados

Adan deve poder produzir kernels de geometria, pipelines de mesh/LOD, rigging, retarget e animação. Eva deve poder produzir kernels de textura, materiais, shaders, QA e catalogação. Cada output deve incluir caminho relativo, SHA-256, licença, versão do gerador, parâmetros, testes e relatório.

Para outputs destinados ao UE5.8, o contrato usa centímetros, frente `+X`, chão `Z`, `SK_Manny` e `RTG_Mixamo_To_SK_Manny` quando houver personagem animado.

## Movimento humanizado como contrato downstream

Os agentes não implementam uma política paralela de locomoção. Quando um personagem consumir os outputs, ele usará `KhaaosLocomotionCore`: suavização, lean por aceleração, passada, aterrissagem, turn-in-place, respiração, head look, foot IK, distance matching e network smoothing.

## Gates de promoção

1. Contrato e nota de arquitetura presentes.
2. Implementação do sistema/núcleo presente.
3. Testes executáveis e replay determinístico aprovados.
4. Benchmark, limites de memória e orçamento medidos.
5. Proveniência, licença e SHA-256 verificados.
6. Outputs GLB/PBR/rig válidos quando aplicável.
7. Intake UE5.8 e retarget válidos quando aplicável.
8. QA visual/performance em runner licenciado.
9. `release_ready=true` somente após todos os gates.

Até lá, o estado oficial é `agent_contract_ready_source_jobs_pending`.
