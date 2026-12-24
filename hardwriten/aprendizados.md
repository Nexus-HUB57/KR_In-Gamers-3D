# Aprendizados da Forge

## 2026-12-24 (2ª leva) — Fases B/C/D do roadmap aplicadas end to end
- **RAG híbrido no store nativo (Fase B)**: BM25 (k1=1,2, b=0,75) sobre o
  MESMO tokenizer do embedder + fusão por RRF k=60 (`searchHybrid`) + header
  contextual `doc › seção` por chunk. Ganho medido no golden set existente:
  recall@1 foi de 11/13 (84,62% denso) para 13/13 (100% híbrido) sem mudar
  um parágrafo do corpus. Lição de design: chunks SEM evidência (score 0 nos
  dois sinais) não entram na fusão — senão o RRF distribui peso para lixo
  que nunca deveria ser candidato.
- **QA GLB nativa via MCP (Fase C)**: `zforge_validate_gltf` (spec glTF 2.0 +
  convenções 04/13/15/16) e `zforge_optimize_gltf` (Tipsify in-place com
  simulador FIFO 32 e anti-regressão por ACMR estrito). Prova em teste:
  malha-cadeia espalhada por resíduo (stride 40 > cache 32) entra com ACMR
  3,0 e sai ≈ 1,0. Lições: (1) `TypedArray.from` NÃO aceita a assinatura de
  construtor `(buffer, offset, len)` — usar `new Typed(...)`; (2) tipsify só
  melhora o que tem REUSO — malha sem vértices compartilhados já está no
  ACMR 3,0 ótimo e o anti-regressão corretamente a deixa intacta; (3) o
  simulador do ganho deve usar o MESMO modelo de cache do otimizador (FIFO
  em ambos) para a métrica ser honesta.
- **Cascade PBR no baker (Fase D)**: albedo 1º puro ("remove lighting" — AO
  só no ORM.R), MR condicionado ao albedo (roughness × luminância) e
  anti-ambiguidade ReMeDi-style (peso metálico por texel no ORM.B com
  `metalContrast`) + F0 dielétrico por Schlick (IOR 1,5 → 0,04). O albedo do
  modo cascade é byte-idêntico ao bake plano — a cascata é aditiva, quebra
  nada do pipeline existente.
- **Protocolo**: MCP 2026-07-28 (stateless, `server/discover`, MRTR) é a
  especificação vigente; tools continuam sujeitas ao contrato 2025-11-25 de
  nomes `[A-Za-z0-9_-]` e erro de input como Tool Execution Error. Os
  servidores da Studio já são stateless-friendly (estado injetado via ctx) —
  migração é incremental, não reescrita.
- Gates permaneceram verdes o ciclo inteiro: 165 testes da raiz, 97 do
  zforge_node (77 → 97 com 20 testes novos), `npm run validate` com o
  registro travado em 77 bibliotecas.

## 2026-12-24 — Estado da arte 2025-2026 absorvido (texturas, malhas, MCP, RAG)
- Ciclo de pesquisa end-to-end (4 frentes paralelas: texturas PBR, modelagem
  neural, MCPs, RAG) gerou 7 docs de conhecimento novos em
  `apps/zforge_node/knowledge/` — corpus vai de 6 para 13 docs, todos PT-BR
  no formato de ingestão (1 h1 + 5–6 h2, sem frontmatter, chunking por
  parágrafo).
- Corpo novo cobre as lacunas mapeadas: geração neural (TRELLIS SLAT com
  ss_guidance 7,5/12; Hunyuan3D 2.1 PBR com 6 visões em 512 px e octree
  256–384), malhas autorregressivas (MeshAnything v2 ≤1600 faces via AMT;
  EdgeRunner ≤4000 em 512³; AR-mesh é retopologizador, não gerador de
  volume), texturização por difusão (cascata albedo → MR com segmentação por
  partes; anti-ambiguidade metal/dielétrico do ReMeDi), extensões KHR
  (IOR 1,5 → F0 0,04; ORM é convenção, NÃO extensão Khronos), UV/baking
  (xatlas, tri-planar, bleeding 4–8 px), MCP 2026-07-28 (stateless, MRTR,
  erro de entrada como Tool Execution Error para auto-correção) e RAG de
  produção (contextual retrieval −49% com BM25, −67% com rerank; chunk 512
  com overlap 10–20%; brute-force cosseno até ~50–100k vetores).
- Duas skills novas com implementação nativa: `neural-3d-recipe` (presets
  por provedor/estágio com quality draft/production) e `rag-eval-recipe`
  (golden set de 13 perguntas-canário com recall@k honesto).
  STUDIO_SKILLS 5 → 7, dispatcher + 2 testes novos — suíte 23/23 verde,
  zforge_node 77/77 intacto.
- Lições de harness ao vivo: (1) o gate `validate.mjs` trava
  `libraries.json` em EXATAMENTE 77 entradas — o registro é invariante
  deliberado, então os candidatos do estado da arte (meshoptimizer, xatlas,
  manifold, glTF-Validator, mcp-for-blender…) ficam documentados em
  `docs/estado-da-arte-2026.md` até revisão deliberada do registro; (2) doc
  novo pode roubar o topo-1 de query canária por colisão de hashing — o
  golden set pegou as duas colisões no ato (texture-diffusion roubou q1;
  neural roubou q4); a correção foi escolher termos-âncora discriminativos
  e usar "MR" em vez de repetir metallic-roughness — prova de que o gate
  RAG vale exatamente o que custa.

## 2026-12-23 (2ª leva) — Agentes AI Hyper3D integrados e investimento estruturado
- A 2ª leva de referências (hyper3d-cli, HyperLan-git/Hyper3d,
  FatihHDR/3d-model-generator, Silentzx2/ForMesh3D + org Hyper3D com 5 repos)
  mostrou os padrões que faltavam: o CLI oficial é MCP **client** HTTP com
  `secureUrl` (HTTPS-only, HTTP só localhost) e upload-contract com tetos por
  tipo; o ForMesh3D tem allowlist de tools por domínio e **capability check
  antes de gerar** — virou o `capability()` de cada agente e o
  `validateUpload`/`validateRemoteEndpoint` executáveis da ponte.
- O form-schema do frontend Rodin deu a surface completa de parâmetros
  (default **glb**, quality em 4 degraus, condition_mode, material PBR/Shaded,
  ≤5 imagens) — a Studio aceita os MESMOS parâmetros e executa nativamente;
  formato não-nativo (usdz/fbx/…) é declarado como `deferred_format`, nunca
  fake de exportação.
- "Integrar todos os agentes" virou código testável: 7 agentes no registro,
  orquestrador `orx-hyper3d` (11º), 5ª skill `hyper3d-agent-bridge`, e 2 tools
  MCP novas — sincronização end-to-end sem rede e sem vendor, com capability
  check no dispatcher (agente ruim é rejeitado antes de executar, não falha
  no meio da cena).
- Investimento de 1 BTC autorizado: implementado como PLANO E MEDIÇÃO
  (frações de BTC em 5 áreas + efeito no `computeProfile`: frota 8→17 nós,
  growth ×37.7) — sem custódia, sem câmbio, sem preço fiat inventado (o
  relatório fiat é opcional com câmbio informado pelo operador). O boundary
  da Fase 0 (`credits.mjs`) se mostrou o desenho certo: medir trabalho, não
  preço de mercado.
- Engine Java (HyperLan-git) por contraste: só carrega OBJ — confirma a
  escolha do GLB como formato único da Forge (malha+material+LOD num arquivo
  com cadeia de LOD nomeada).

## 2026-12-23 — Forge3D Studio (R4) nasce de engenharia reversa honesta
- As 4 referências (hyper3d, hyper3d-envmapgen, rodin3d-skills,
  ChatAvatarImportTool-Omni) foram lidas e traduzidas pelo que cada camada
  FAZ: kernel gaussiano do LTASG copiado fielmente (fórmula do
  `ltasgblur.rs`), Poisson-disk gerado por Bridson (a tabela fixa de 256
  pontos do hyper3d vira algoritmo determinístico por seed), formato de
  skill do rodin3d-skills mantido (frontmatter + 5 seções, lintado), e o
  "validar antes de montar" do import tool vira auditor G100 executável.
- O orçamento G100 era conhecido do lado do jogo
  (`forge3d-barril-cigkv.test.js`) e não tinha checagem do lado da Forge:
  agora `src/studio/audit.mjs` valida os 3 GLBs (3/3 pass, 1 WARN honesto —
  pivô do hummer a 2,7 cm > tolerância de 2 cm) e o relatório é artefato
  versionado (`reports/audit_report.json`).
- Os 3 servidores MCP planejados desde a W1 (README) só existiam como
  narrativa: implementados sobre o mesmo protocolo do W1 (2024-11-05) com 10
  tools `studio_*`, testados por handshake+list+call (gate `mcp_contract`).
- Prova de integração registrada: `sha256(SM_Barril_CIGKV.glb) ==
  sha256(barrel.glb)` no `game-runtime` — o asset da Forge entra byte a
  byte idêntico no jogo; o gate `game_contract` da Studio espelha o teste
  G100 do jogo de propósito (duplicação dos dois lados do gate).

## 2026-12-17 — orçamento e caminho nativo
- Convenção dizia hero props 5–10k tris; o teto provado no moto g(100)
  com o barril forjado é ≤2.000 tris LOD0, 1 material, textura 512².
  Convenção sem prova no aparelho-alvo é chute — corrigido.
- Exportador em lote dependia de Blender, o atravessador que o KR quer
  dispensar. Caminho nativo `glb_export` vira padrão (regra 17);
  Blender fica legado para acervo antigo.
- `harness.md` prometia CI em `.github/workflows/ci.yml`, mas o arquivo
  não existia: gate prometido sem CI é promessa, não prova. Workflow
  criado rodando `cargo test` + nomenclatura a cada push/PR.

## 2026-12-17 — painel: número sem status gerado é narrativa
- Painel publicado mostrava 419 MB/s, 206 chunks RAG e 77 testes W1,
  mas `panel/status.json` não era versionado e `apps/zforge_node/tests/`
  não existe no repo: foto de execução local, não prova auditável.
- Harness rodado de verdade (461s): 10/11 gates — build, 26 testes,
  shader desktop+mobile, smoke 14, stress 340 MB/s, RAG 160 chunks/27
  arquivos, naming 21, viewport compila; gate 10 W1 VERMELHO honesto
  (0 testes versionados; antes passava com `node --test` vazio — gate
  com 0 testes é FAIL, nunca PASS).
- `panel/status.json` real versionado; CI roda gates 1–9 via harness
  (`--skip 10,11` declarados: W1 sem testes no repo, viewport sem libs
  gráficas no runner) e publica o status gerado como artefato.
- Blueprint 01–07 e W1 77 testes marcados como desenho/execução local,
  não conteúdo do repo. Só o blueprint/00 está versionado.
