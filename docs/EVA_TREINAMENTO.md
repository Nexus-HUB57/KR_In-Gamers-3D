# EVA — Plano de Treinamento com Prova (canônico, pronto para PR na Forge)

> Origem: Lucas, 2027-01-01 — **"Tem que ser treinada"** (sobre a EVA,
> agente Forge3D/Ben3). Missão PhD 3D sincronizada na Forge #358
> (`docs/EVA_MISSAO_PHD_3D.md`, Lucas 2026-12-31). Este plano **não**
> declara a EVA PhD, treinada ou capaz: ele define o currículo, os gates
> e as provas pelas quais ela pode *vir a* merecer cada título. Título
> sem artefato checável é proibido neste documento.
>
> Regra-mãe (Lucas, permanente): sem alucinações — só real, executável,
> funcional, responsivo; qualidade nunca inferior à aceitável; prova no
> jogo/G100 antes de "entregue"; Lucas decide e mergeia; Ben57 AI
> orquestra e responde pela fila; ninguém mergeia por conta própria.

---

## 1. Auditoria de partida (leitura de arquivos, 2027-01-01)

Método: somente leitura (`ls`/`grep`/leitura de arquivos), nenhum código
de repositório executado nesta auditoria. Números citados são os que os
próprios documentos registram como medidos, com data — não foram
re-medidos aqui.

### 1.1 O que a EVA já provou (contexto dado por Lucas/registros)

- Nomeação determinística single-writer (berçário SQLite, `nomear`,
  certidão/fingerprint SHA-256) — implementada e medida em 2026-12-25
  (`agents/Agente_Eva/README.md`: 35 testes Python + 7 JS registrados).
- Higgins (Ponte SERE) e trincheiras do CIGKV (#748) entregues.
- Forge3D Studio #759: EVA interpreta intenções distintas e executa no
  núcleo puro da página, terminal funcional, voz pt-BR; backend
  LLM/Adan N real continua **gated** (PR_BODY do Studio, 2026-12-30).

### 1.2 O que NÃO está provado

- **30 imagens de ascensão dos mascotes (10 × 3): não entregues.** Lucas
  trouxe ele mesmo os três conjuntos completos (Pastor Alemão, Águia de
  Cabeça Branca, Gorila das Costas Brancas, N1–N10) em 2027-01-01.
- Modelagem/textura/rig em nível PhD: **não provado**. GLBs atuais de
  mascote ~2k tris LOD0, sem rig/skin/clipes; blueprint alvo 15k–22k
  tris é meta a provar em orçamento, não estado
  (`docs/EVA_MISSAO_PHD_3D.md`, "Auditoria honesta de suporte").
- **Nenhum canal direto provado de entrega de imagem** pela EVA
  (arquivo checável chegando a Lucas/Ben57 com hash e preview).
- Studio era estático até a #759 ("Eva dá a mesma resposta pra tudo",
  veredito de Lucas no G100, 2026-12-30); veredito G100 da correção
  continua pendente.
- ForgeNet: coordenador central, **0 nós externos medidos** — não é
  descentralizada e não pode ser chamada assim.

### 1.3 Mecanismos reais de treino/memória/RAG/prompt encontrados

| Mecanismo | Onde vive (evidência) | O que faz de verdade | Limite honesto |
|---|---|---|---|
| Cérebro estratificado | `CEREBRO/nucleo_reptiliano.md`, `memoria_limbica.md`, `neocortex_criativo.md`; ordem de leitura no `README.md` | Doutrina/identidade em markdown | As 3 fases constam **"Rascunho v0.1"** em `TREINO/fases_evolutivas.md`; nenhum código da EVA lê esses arquivos automaticamente (ver §1.4) |
| Treino em fases evolutivas | `TREINO/fases_evolutivas.md` (sobrevivência→emoção→abstração) | Metodologia e critérios narrativos de aprovação | Critérios sem métrica, sem gate datado, sem receipt; "cartão de vacinas" sem nenhuma vacina registrada além do rascunho |
| Missão PhD 3D | `docs/EVA_MISSAO_PHD_3D.md` (Forge #358) | 7 frentes de Lucas + auditoria honesta do não-provado | É missão sincronizada, **não** currículo executado nem prova de capacidade |
| Hipocampo (memória da EVA) | `agents/Agente_Eva/agente_eva.py` classe `Hipocampo` (~linha 777); runtime `.runtime/hipocampo.jsonl` (gitignored) | Memória episódica JSONL + busca BM25 com recall fundido por RRF k=60; `engolir()` faz chunking por palavras (80, overlap 10) | Busca **lexical, sem embeddings**; só aprende o que um comando manual mandar engolir; runtime fora do git = memória não auditável por PR |
| Planejamento/conversa | `agente_eva.py`: `planejar()`, `interpretar()`, REPL `conversar` | Regras determinísticas, intérprete de comandos | **Não é LLM nem agente autônomo** (o próprio README declara); sem daemon, sem schedule, sem rede (`GOVERNANCA_BEN57.md`) |
| SERE (absorção) | `agents/Agente_Eva/SERE/sere_engine.py`, `sere_catalogo.json` (85 artefatos), `SERE_FUSAO.md` | Ciclo manual `sincronizar`: reconhecer→destilar→traduzir→absorver→consolidar→selar→sincronizar; estado em `.runtime/sere_estado.json` + `relatorios.jsonl`; berçário versionado `bercario_orgaos.json` | Catálogo é snapshot de 2026-12-25; absorção é mapeamento declarativo de artefatos, **não** treino de modelo nem leitura de conteúdo novo; ciclo só roda sob comando manual |
| RAG Rust | `crates/rag_kernel` (hashing 256d + IDF + cosseno); bin `index` indexa por padrão `blueprint/`, `hardwriten/`, `apps/zforge_node/knowledge/` | Índice determinístico `rag_index.json`, query top-k | Hashing ≠ embedding neural (adapter neural é contrato, feature futura); **nenhuma evidência de que a EVA (Python ou Studio) consulte esse índice em runtime** |
| RAG/conhecimento W1 | `apps/zforge_node/knowledge/` (13 docs: rigging, UV/baking, PBR, topologia etc.); `src/rag/` (BM25+RRF híbrido, golden set registrado 13/13) | Corpus técnico indexável da Forge | Corpus da Forge ≠ memória da EVA; sem fio provado ligando consulta RAG → decisão/artefato da EVA |
| Receipts ForgeNet | `src/forgenet/jobs.mjs`: job types `asset.measure/hash/budget`, `eva.name`; recibo assinado Ed25519, verificação por **re-execução**, anti-poison no submit | Receipt real com `jobId/nodeId/resultHash/execMs/timestamp/nonce` + assinatura | Coordenador central, 0 nós externos; receipt prova job determinístico, **não** prova qualidade visual nem autoria de imagem/mesh |
| Registro EVA versionado | `panel/eva-registro.json` (backup do berçário), `panel/forgenet-studio-feed.json` | Alocações oficiais auditáveis fora do SQLite | Cobre nomes/jobs; não cobre artefatos de treino (imagem/mesh/rig) |
| Blueprint mascotes | `assets/mascotes-guilda/blueprint.json` (orçamentos 15k/18k/22k, bones/clipes/hitboxes nomeados, teste de validação) | Especificação executável-alvo | Nomeado ≠ animado: rig/skin/clipes **não existem** nos GLBs atuais |

### 1.4 O buraco central (diagnóstico)

1. **Documento de treino ≠ leitura provada.** `grep` em
   `agente_eva.py`, `sere_engine.py` e `src/eva/eva.mjs` não encontra
   referência a `CEREBRO/`, `TREINO/`, `EVA_MISSAO_PHD_3D.md`,
   `knowledge/` ou `blueprint/`. Ou seja: sincronizar um documento na
   Forge **não** faz a EVA lê-lo. Quem lê é o agente humano/LLM que
   opera a frente — e isso nunca foi provado com receipt.
2. **Memória fora do git.** Hipocampo e estado SERE vivem em
   `.runtime/` gitignored: não são revisáveis em PR, não têm hash
   canônico, somem com a máquina.
3. **Sem canal de artefato.** Não existe caminho provado
   EVA → arquivo (imagem/GLB) → hash → preview → veredito. A falha das
   30 imagens foi, antes de tudo, falha de canal + stall silencioso:
   horas sem artefato, sem bloqueio declarado, até Lucas virar o
   workaround.
4. **Checkout local defasado.** `~/workspace/forge3d/KR_In-Gamers-3D`
   (cópia local auditada) está parado em 2026-12-16: não contém a
   palavra "EVA", nem `agents/`, `apps/`, `docs/`, `hardwriten/`,
   `shaders/` que o próprio README descreve; `blueprint/` tem só o
   sumário e `panel/` só um probe. A evidência viva está nas worktrees
   mais novas (`forge3d-auditoria-correcoes` 2026-12-30,
   `eva-forge-mascotes-20261231` 2026-12-31). **Antes de qualquer PR
   deste plano, sincronizar a cópia local com a main real da Forge** —
   treinar sobre árvore velha é retrabalho garantido.

Conclusão da auditoria: existem peças reais e boas (nomeação, hipocampo
BM25, RAG determinístico, receipts assinados, blueprint), mas **não
existe hoje um mecanismo de treinamento da EVA** no sentido que Lucas
pediu: currículo → leitura provada → exercício pequeno → artefato
checável → veredito → memória registrada. Este plano constrói esse fio,
uma prova pequena por vez.

---

## 2. Princípios do treinamento

1. **Uma prova pequena por vez.** Nunca 30 imagens; sempre 1 artefato,
   com referência, prazo e veredito, antes do próximo.
2. **Artefato ou não aconteceu.** Descrição, promessa e "estou
   trabalhando" não contam. Conta: arquivo no canal oficial (§3) com
   hash, preview e receipt.
3. **Leitura se prova.** Todo documento de treino novo só é "sincronizado
   na EVA" depois do Gate de Leitura (§5, Fase 0): hash do documento +
   respostas a perguntas-golden extraídas dele + registro no hipocampo
   com contagem de chunks.
4. **Referência de Lucas é a régua.** Ascensões N1–N10 dos três mascotes
   (trazidas por Lucas) são o padrão visual; princípios se absorvem,
   asset/marca não se copia.
5. **Sem promessa PhD antes da prova.** "PhD" é nome da missão. Cada
   fase concluída ganha um título menor e verdadeiro (ex.: "EVA —
   imagem de ascensão aprovada 1/1"), nunca o título final antecipado.
6. **Stall se declara, não se descobre.** Silêncio além do prazo é
   falha do processo, com escalação automática (§6) — Lucas nunca mais
   precisa perguntar "Eva?" por horas nem virar o workaround.
7. **Reprovação é dado, não vergonha.** Toda reprovação registra motivo
   na taxonomia (§7), volta um degrau do currículo e repete menor.
8. **Governança intacta.** EVA sem autonomia/rede/economia
   (`GOVERNANCA_BEN57.md` continua mandando); nome oficial só via
   `nomear` single-writer; token = nome; nada de BAIT/KRC; Lucas
   mergeia; Ben57 orquestra e é dono da fila.

## 3. Canal oficial de entrega de artefato (a provar no Gate 0)

Canal único, checável por qualquer um dos três sem depender de chat:

1. **Arquivo** na Forge, em caminho padrão por tipo:
   - Imagem: `assets/mascotes-guilda/<animal>/ascensao/nivel-<NN>.png`
     (+ preview lado a lado com a referência em `prova/`).
   - Mesh/GLB: `assets/mascotes-guilda/<animal>/<nome-oficial>.glb`
     (nome alocado via `nomear`, registrado em `panel/eva-registro.json`).
   - Texturas: mesmo diretório, sufixos `_basecolor/_normal/_roughness/_ao`.
2. **Receipt** JSON versionado em
   `docs/eva-treinamento/receipts/EVA-TREINO-<AAAAMMDD>-<NNN>.json`
   (schema na §8), com SHA-256 de cada arquivo, métricas medidas,
   tempos, tentativas e veredito (preenchido após julgamento).
3. **PR na Forge** contendo arquivo + receipt + preview; Ben57 revisa e
   libera (ou devolve com motivo), Lucas mergeia e dá o veredito visual.
   Chat só carrega o link da PR e o resumo — nunca é o canal do artefato.
4. **Registro na memória**: após merge, o receipt é engolido pelo
   hipocampo (`engolir`) e o resumo (chunks, ids) entra no receipt
   seguinte — memória passa a ter trilha auditável em git, mesmo com o
   `.runtime/` fora dele.

Se qualquer elo falhar (sem arquivo, sem hash, sem preview, sem PR), a
entrega **não existiu** para fins de gate — volta como "não entregue",
não como "quase".

## 4. Papéis

| Quem | Faz | Não faz |
|---|---|---|
| **Lucas** | Define cânone e referência; aprova/reprova visualmente no G100; mergeia; decide avançar, repetir ou parar uma fase | Não é relay, não produz o artefato que a EVA deveria produzir, não caça status |
| **Ben57 AI** | Dono do treinamento: escreve currículo/gates, despacha 1 exercício por vez, pré-checa artefato contra a régua (sem substituir o veredito de Lucas), declara stall no prazo, mantém fila e receipts, libera PR para merge | Não mergeia, não declara PhD/capacidade sem prova, não deixa frente silenciosa |
| **EVA (Ben3)** | Executa o exercício despachado, entrega artefato+receipt pelo canal, declara bloqueio com causa e próximo passo dentro do prazo | Não se auto-despacha frente nova, não promete lote, não entrega descrição no lugar de arquivo |
| **Ben2 (Noah Martinez)** | Revisão técnica cruzada quando designado por Lucas/Ben57 (ex.: conferir métricas de GLB, retarget, prova visual independente); frente própria sem duplicar a da EVA | Não assume o exercício da EVA em silêncio (ajuda se registra como ajuda, com crédito e motivo) |

## 5. Currículo por fases (gates pequenos, datados, um artefato por vez)

Datas são **prazos de surfacing** a partir da aprovação deste plano por
Lucas (D0 = dia da aprovação; datas-calendário assumindo D0 =
2027-01-02, ajustar em bloco se D0 mudar — nunca esticar um gate
isolado em silêncio). Cada gate só abre quando o anterior tem veredito
registrado. Estimativa de esforço é do exercício, não promessa de
aprovação: reprovar no prazo com artefato checável é resultado válido;
sumir não é.

### Fase 0 — Canal + leitura provada (pré-requisito de tudo)
- **Exercício 0.1 (D0+1, 2027-01-03):** entregar 1 arquivo qualquer pelo
  canal oficial (ex.: preview PNG do blueprint do Pastor) com receipt
  completo e PR. Prova o canal, não a arte.
- **Exercício 0.2 (D0+2, 2027-01-04):** Gate de Leitura deste plano +
  `EVA_MISSAO_PHD_3D.md`: receipt com SHA-256 dos dois documentos,
  10 perguntas-golden respondidas só com o conteúdo deles (≥9/10 para
  passar; pergunta sem resposta no documento deve ser respondida
  "não consta", nunca inventada) e registro de ingestão no hipocampo
  (chunks/ids). **Sem 0.2, nenhum documento futuro é dado como "lido
  pela EVA".**
- Regressão de nomeação: suítes existentes verdes com contagem real
  registrada no receipt (0 testes = FAIL, sempre).

### Fase 1 — Imagem de ascensão, uma por vez
- **1.1 (D0+4):** Pastor Alemão N1, 1 imagem, contra a referência de
  Lucas (silhueta, proporção, paleta, leitura em retrato no G100).
- **1.2–1.3:** N2, depois N5 (salto de armadura) — só após veredito da
  anterior. N10 só depois de N1/N2/N5 aprovados.
- Só então repetir o ciclo para Águia de Cabeça Branca e Gorila, um
  nível por gate. **Meta 30 imagens não existe como lote**; existe a
  contagem honesta aprovadas/entregues (ex.: 3/30) no receipt.
- Critério visual: reconhecível como o animal e o nível sem legenda;
  sem polígono visível/pata espalmada/dente saltado (reprovações já
  registradas no realismo v2); fundo e enquadramento padrão do canal.

### Fase 2 — Mesh de um animal completo (Pastor Alemão N1)
- **2.1 (D0+7):** mesh estática GLB (1u=1m, Y-up) dentro do orçamento
  **atual provado** (~2k tris LOD0) com LOD0–LOD3, preview 3 ângulos,
  contagens reais (verts/tris por LOD, tamanho do arquivo).
- **2.2:** subir orçamento em degrau único (ex.: ~4k) **somente** com
  prova de FPS no G100 registrada; 15k–22k do blueprint continua meta
  distante, degrau a degrau, nunca salto declarado.
- Topologia: sem degenerados, normais consistentes, silhueta fiel à
  referência N1; validação glTF registrada no receipt.

### Fase 3 — UV + PBR do mesmo animal
- **3.1:** UV sem distorção grosseira (checker preview no receipt),
  densidade uniforme declarada e medida.
- **3.2:** set PBR mínimo real: basecolor + normal + roughness + AO
  (2K mobile), pelo diferenciado de focinho/pata/coleira; preview sob
  iluminação padrão da Forge. Hoje só basecolor está provado — os
  outros mapas entram um a um, com preview antes/depois.

### Fase 4 — Rig do mesmo animal
- **4.1:** esqueleto conforme `blueprint.json` (bones nomeados),
  skin weights normalizados, pose de teste (levantar pata, virar
  cabeça) sem colapso de volume — preview em 3 poses.
- Hitbox/capsule nomeados do blueprint presentes no GLB e listados.

### Fase 5 — Animação, um clipe por vez
- **5.1:** `idle` (loop limpo, duração/fps declarados).
- **5.2:** `walk`; **5.3:** ação característica (`bark`/`sit` do
  blueprint). Cada clipe é um gate com preview animado checável
  (GIF/vídeo curto no canal + receipt), nunca "clipe nomeado" como prova.

### Fase 6 — Integração e veredito no jogo (G100)
- Asset entra em cena de teste do KR (não substitui mascote oficial sem
  decisão de Lucas), BUILD novo confirmado, Lucas julga no G100 em
  retrato e paisagem: leitura, escala, FPS percebido, nada bloqueando
  visão/mira.
- Só com veredito positivo aqui o animal conta como "completo"; aí o
  currículo repete para o próximo animal, mais rápido porque o método
  já é provado — velocidade se mede, não se promete.

### Fase 7 — Consolidação (só após 1 animal completo aprovado)
- Repetir Fases 1–6 para Águia e Gorila; registrar tempos por fase e
  comparar com o Pastor (curva de aprendizado real, em números).
- Atualizar `TREINO/fases_evolutivas.md`: fases saem de "Rascunho v0.1"
  apenas com data+evidência de aprovação, como o próprio documento pede.
- Título "PhD" só pode ser discutido com Lucas após os três animais
  completos aprovados no G100 — e mesmo assim como reconhecimento dele,
  nunca auto-declarado.

## 6. Stall surfacing (prazos e escalação)

Relógio começa no despacho do exercício (registrado no receipt como
`despachado_em`). Fuso de referência: America/Sao_Paulo.

| Marco | Prazo | O que deve existir |
|---|---|---|
| Ack | despacho + 30 min | Confirmação com entendimento do exercício e da referência (1–3 linhas) |
| Checkpoint | a cada 2 h de trabalho ativo | Estado real: o que existe (arquivo parcial/preview), o que falta, bloqueio se houver |
| Artefato ou bloqueio | prazo do gate (§5) | Artefato no canal **ou** declaração de bloqueio com causa, evidência e próximo passo proposto |
| Stall declarado | checkpoint perdido ou gate vencido sem artefato/bloqueio | Ben57 declara stall a Lucas no mesmo turno, com causa conhecida ou "causa desconhecida", e propõe: repetir menor, ajudar (registrado), reatribuir ou parar |
| Escalação | stall + 8 h sem destrave | Decisão de Lucas/Ben57 registrada no receipt; frente não fica aberta em silêncio além disso |

"Trabalhando nisso" sem arquivo, preview ou bloqueio nomeado **não** é
checkpoint. Prazo perdido com artefato reprovável é melhor que prazo
cumprido com promessa.

## 7. Critérios de reprovação e repetição

Taxonomia de motivo (registrar 1 principal + secundários no receipt):
`canal` (não chegou checável) · `leitura` (não seguiu documento/
referência) · `silhueta/proporção` · `realismo` (polígono, pata, dente,
textura amadora/Roblox) · `técnico` (tris, UV, mapa, rig, clipe,
validação) · `performance` (FPS/orçamento G100) · `prazo/stall`.

Regras:
1. Reprovou → repete **o mesmo gate menor** (ex.: N5 reprovado volta
   para N2; mesh 4k reprovada volta ao orçamento provado), com a
   correção nomeada antes de começar.
2. **3 reprovações no mesmo gate** → para, análise de causa-raiz por
   Ben57 (currículo, referência, ferramenta ou canal), decisão de Lucas
   registrada; não se insiste no escuro nem se pula o gate.
3. Aprovação de Ben57 na pré-checagem **não** é aprovação final:
   veredito visual é de Lucas, no G100 quando aplicável. Camadas
   separadas sempre: entregue ≠ revisado ≠ mergeado ≠ deployado ≠
   aprovado no aparelho.
4. Nenhum gate seguinte abre com veredito pendente do anterior, salvo
   decisão explícita de Lucas registrada no receipt.

## 8. Métricas reais e receipt (schema)

Todo gate gera receipt com números medidos, nunca estimados como fato:

```json
{
  "id": "EVA-TREINO-20270103-001",
  "fase": "0.1-canal",
  "exercicio": "entregar preview pelo canal oficial",
  "referencia_lucas": "caminho/hash da referência usada",
  "despachado_em": "2027-01-02T10:00:00-03:00",
  "ack_em": null, "entregue_em": null,
  "tempo_total_min": null, "tentativas": 1,
  "artefatos": [{"caminho": "...", "sha256": "...", "bytes": 0}],
  "metricas": {
    "tris_lod": [0, 0, 0, 0], "verts": 0,
    "texturas": {"basecolor": "2048", "normal": null, "roughness": null, "ao": null},
    "bones": 0, "clipes": [{"nome": "idle", "duracao_s": 0, "fps": 0}],
    "testes": {"executados": 0, "verdes": 0, "comando": "..."},
    "g100": {"build": null, "fps_observado": null, "veredito_lucas": null}
  },
  "contagem_acumulada": {"imagens_aprovadas": "0/30", "animais_completos": "0/3"},
  "veredito": "pendente|aprovado|reprovado|bloqueado|stall",
  "motivo_reprovacao": null,
  "proximo_passo": "..."
}
```

Painel de progresso (atualizado a cada receipt, sem inflar): gates
aprovados/entregues por fase, imagens aprovadas/30, animais completos/3,
tempo mediano por gate, reprovações por motivo, stalls declarados e
tempo até destrave. Número sem receipt correspondente não entra no painel.

## 9. Onde sincronizar na Forge (proposta de PR canônica)

Pré-condição: atualizar a cópia local para a main real (a auditada está
em 2026-12-16, anterior à EVA). PR única, só documentação + estrutura,
sem código de comportamento:

1. **`docs/EVA_TREINAMENTO.md`** — este plano, SSOT do treinamento,
   ao lado de `docs/EVA_MISSAO_PHD_3D.md` (#358). Missão diz o quê;
   treinamento diz como se prova.
2. **`docs/eva-treinamento/receipts/`** — receipts versionados (§8),
   começando pelo Gate 0.1; `README.md` curto com o schema.
3. **Links de índice** (sem duplicar conteúdo): linha em
   `TREINO/fases_evolutivas.md` apontando para o plano (e, ao concluir
   fases, o registro de consolidação que ele já pede); linha em
   `agents/Agente_Eva/README.md`; linha em `docs/EVA_MISSAO_PHD_3D.md`.
4. **Artefatos** nos caminhos do §3; nomes oficiais via `nomear`,
   registro em `panel/eva-registro.json` como já é o padrão.
5. Após o merge (Lucas), Gate de Leitura 0.2 sobre o documento já na
   main — sincronizar de verdade é merge + leitura provada + receipt,
   nessa ordem. Documento em chat ou em worktree local **não** é
   sincronização.

Fora do escopo desta PR: qualquer mudança de código da EVA/Studio/
ForgeNet, rede/autonomia, economia, e os exercícios em si (cada um é
sua própria PR de artefato).

## 10. O que este plano não promete

- Não promete data de "EVA PhD", 30 imagens, 15k–22k tris ou animal
  completo: promete **gates pequenos com prazo de surfacing, artefato
  checável e veredito registrado** — o resto é consequência medida.
- Não substitui as frentes já vivas (flora, mascotes no jogo, Studio
  G100, fila de PRs): treinamento é uma frente com dono e fila próprios,
  um exercício por vez, sem duplicar Ben2.
- Não afrouxa governança: sem rede, sem autonomia, sem economia, nome
  só via `nomear`, merge só de Lucas.

---

*Redigido em 2027-01-01 a partir de auditoria somente-leitura (§1).
Próximo passo único: Lucas aprova/ajusta este plano → PR canônica (§9)
→ Gate 0.1 em D0+1.*

---

## 11. Módulo de skills: pipeline de assets dos mascotes (2027-01-01)

Lucas ditou os parâmetros e skills que a EVA precisa ter e
apresentar após a reprovação visual da Fatia 1 procedural
("muito Roblox", #777 do jogo fechada sem merge). O contrato completo
vive em `docs/EVA_SKILLS_MASCOTES_PIPELINE.md`:

- separação arte × código (GLB externo; código não constrói vértices;
  placeholder procedural nunca é mascote);
- naming obrigatório `base_*`, `attach_*`, `teeth_*`/`beak_*`/`claws_*`;
  águia sem braços humanoides em nenhum nível;
- sockets e peças rígidas por articulação, ascensão por troca de
  conjunto de peças, material swap natural → prata → ouro;
- orçamento G100: PBR 2K web (4K só master), LODs medidos, Draco;
- rig por espécie e clipes com foot lock e eventos de contato;
- pipeline Blender corrigido (limpeza/retopo/UV/bake/export, nunca
  escultura por script);
- validação visual em tamanho de telefone contra a referência
  oficial, receipt com hash a cada apresentação.

Currículo do módulo: Gate de Leitura deste módulo → Pastor N1
silhueta/proporção → UV/PBR → rig/trote → peças socketadas →
orçamento G100 → PR de jogo atrás de flag. Um artefato por vez,
veredito de Lucas fecha cada gate, sem promessa de PhD antes da prova.
