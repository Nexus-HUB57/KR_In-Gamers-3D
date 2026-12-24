# MCP para 3D: Protocolo, Tools e Catálogo 2026

## O protocolo e suas versões

O Model Context Protocol evoluiu rápido: a versão 2025-06-18 trouxe Streamable HTTP (fim do HTTP+SSE dedicado), OAuth 2.1 e elicitation/sampling; a 2025-11-25 padronizou tasks duráveis experimentais, JSON Schema 2020-12 como dialeto default, ícones e regras de nomes de tools; a 2026-07-28 virou STATELESS — sem sessão nem handshake initialize, descoberta via server/discover, MRTR (multi round-trip requests) substituindo elicitation/sampling iniciados pelo server, e HTTP+SSE oficialmente deprecated. Servers devem planejar a migração stateless: handles explícitos como argumentos de tool e capabilities via _meta em cada request.

## Design de tools que agentes acertam

Regras consolidadas pela prática 2025-2026: nomes de 1 a 128 caracteres em [A-Za-z0-9_-]; schemas de entrada e saída JSON-strict (additionalProperties false); erro de entrada como Tool Execution Error — nunca como erro de protocolo — para o modelo se auto-corrigir no turno seguinte; retorno token-eficiente com contexto significativo; consolidar tools redundantes guiado por evals que medem erros, latência e tokens por tool antes de cada expansão do catálogo.

## O catálogo 3D 2025-2026

mcp-for-blender (~41 mil estrelas) é o hub de fato: execute_blender_code com SAFE_MODE (bloqueia arquivo, rede e subprocesso), screenshots como loop de feedback visual, busca e import de assets Poly Haven e geração via Tripo/Hunyuan/Rodin. CoplayDev/unity-mcp (~16,9 mil) tem 48 tools com validação Roslyn de scripts C#; godot-mcp (~7,2 mil) roda editor e debug via npx; EngineWire cobre Unreal 5.0–5.9 e já publica no MCP Registry oficial; fxhoudinimcp para Houdini; google/three-live roda Three.js sandboxed para agentes; assetforge-mcp mostra o padrão "um binário Rust = CLI de CI + MCP" para QA de .glb em milissegundos.

## Padrões de orquestração

O MCP Registry oficial (server.json) é o catálogo público de distribuição com sub-registries públicos e privados. O padrão code execution with MCP — apresentar cada server como API de código no filesystem com disclosure progressiva — reduziu consumo de tokens em até 98,7% nos benchmarks da Anthropic; a orquestração multi-server vira código com loops e controle de fluxo, não sequência de tool-calls. Progress notifications cobrem builds longos de asset sem travar o agente.

## Roteiro para os MCPs da Forge

Migrar stdio-only → Streamable HTTP (manter stdio para dev local); eliminar estado por sessão com handles explícitos antes do ciclo de deprecação fechar; schemas JSON-strict com Tool Execution Error; elicitation em form mode nos fluxos ambíguos de geração (estilo, polycount, material); adicionar validate_gltf embrulhando o validador Khronos e optimize_gltf com meshopt; publicar server.json no Registry. Consolidar as 10 tools studio_* em grupos por domínio, com eval por tool — o gate dos MCPs entra no harness como os demais.
