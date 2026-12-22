# Avisos de Terceiros (Third-Party Notices)

Este repositório apenas **referencia contratos públicos** de projetos de terceiros.
Nenhum código de terceiros é copiado, embutido ou redistribuído. Quando um projeto
fornece a base de um contrato implementado aqui, ele é creditado abaixo.

## 1. Tripo3D Python SDK (referência de contrato apiv3)

- Projeto: [Tripo-Developer/tripo-python-sdk](https://github.com/Tripo-Developer/tripo-python-sdk)
- Licença: MIT — Copyright (c) 2023 Tripo Development Team
- Papel neste repositório: **referência de contrato** da API pública apiv3
  (`https://openapi.tripo3d.ai` / `https://openapi.tripo3d.com`), conforme
  `docs/API.md` do SDK oficial: rotas `/v3/generation/text-to-model`,
  `/v3/generation/image-to-model`, `/v3/generation/multiview-to-model`,
  `/v3/generation/text-to-image`, `/v3/models/texture`, `/v3/models/convert`,
  `/v3/models/import`, `/v3/animations/rig-check`, `/v3/animations/rig`,
  `/v3/animations/retarget`, `/v3/mesh/segment`, `/v3/mesh/complete`,
  `/v3/mesh/decimate`, `/v3/mesh/uv`; ciclo `create → wait_for_task → download`.
- Implementação própria: `src/agentic/tripo.mjs` (adaptador Node, opt-in externo
  explícito) e `src/agentic/sdk.mjs` (facade compatível). É uma **reimplementação
  independente em Node** da superfície pública documentada — não há cópia de
  código Python, nem dependência do pacote `tripo3d` em tempo de execução.
- Política: o provedor `tripo` **nunca é o caminho padrão**. O caminho padrão é o
  provider `native` (zero rede, zero chave, zero vendor). O provedor `tripo`
  só ativa com escolha explícita do chamador **e** `TRIPO_API_KEY` (`tsk_…`).

## 2. Assets CC0 citados em `data/assets.json`

Poly Haven, AmbientCG, Kenney.nl, Poly Pizza e NASA 3D Resources — domínio
público (CC0/CC0-like), sem cadastro e sem paywall. Os URLs são referências;
nenhum arquivo de asset é versionado neste repositório.

## 3. Bibliotecas citadas em `data/libraries.json`

As 77 bibliotecas de modelagem 3D são citadas por nome/URL como referência de
ecossistema. Suas licenças permanecem as originais de cada projeto.
