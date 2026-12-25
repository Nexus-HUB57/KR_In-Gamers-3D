# SERE — Sistema de Engenharia Reversa de Eva

> **Estado (2026-12-25): implementado, testado e sincronizado.** Catálogo de
> **58 artefatos** destilados de **6 repositórios** do ecossistema
> Nexus-HUB57, absorção mapeada nos **9 órgãos** da Agente Eva, suíte com
> **19 testes verdes**, ciclo completo em < 100 ms (medição honesta:
> comando, data e máquina no fim do documento). Só stdlib Python 3.
> Governança: `GOVERNANCA_BEN57.md` manda.

## 1. O que é o SERE

O SERE é o órgão-harness da Agente Eva que faz a **Engenharia Reversa** do
ecossistema Nexus-HUB57: revisa os repositórios-fonte, destila Skills, RAG,
LLMs, algoritmos e parâmetros, e os **absorve** — traduzindo cada artefato
para um órgão determinístico da Eva — num ciclo auditável:

```
RECONHECER → DESTILAR → TRADUZIR → ABSORVER → SELAR → SINCRONIZAR
```

Cada ciclo é um comando manual (`python3 sere_engine.py sincronizar`) —
regime **Fulltime**: a Eva bate o pulso quando comandada, nunca sozinha
(limite 1: sem daemon). O objetivo declarado — "tornar a Eva dia após dia
uma Agentic AI Híbrida e Nativa da Maternidade de Tokens" — é cumprido
aqui do único jeito honesto: **Híbrida** = núcleo determinístico + camada
declarativa de LLMs (registrada, nunca chamada); **Nativa da Maternidade**
= toda absorção recebe um convite de nascimento (dia, slot) derivado da
fórmula, sem reservar nome (alocação oficial é só `nomear`, single-writer).

## 2. Doutrina: Engenharia Harness Obscura

Batizada a partir do **Obscura Mesh Protocol** (Argon_Core, SERE-AG-002),
a doutrina operacional do SERE tem 5 princípios verificáveis no código:

1. **Offline por construção** — nenhum import de rede; o reconhecimento é
   sobre snapshots (os repositórios, lidos como estão no dia do RECON);
2. **Hash-first** — todo artefato carrega `origem_path` + fingerprint
   SHA-256 canônico (padrão `skills-lock.json` de Antrophexus, SERE-AN-005);
3. **Segredo-zero** — varredura de credenciais (padrão `secretScanner` de
   Nexus_Orchestra, SERE-NO-010) recusa o ciclo inteiro;
4. **Single-writer** — derivação pura não reserva nome (limite 4);
5. **Recusa epistêmica** — o Sistema Imune recusa o ciclo com motivo
   escrito quando a governança é violada (ZHP, SERE-AG-001).

O ZHP é a doutrina núcleo: **afirmação sem fonte é recusada**. Por isso
cada artefato do catálogo cita `fonte` + `origem_path` — e por isso os 5
artefatos recusados têm motivo declarado (todos do limite 3: sem economia).

## 3. O catálogo de absorção (58 artefatos)

| Fonte | Repo | Papel declarado | Artefatos |
|---|---|---|---:|
| ZE | `Nexus-HUB57/Zettascale` | Protocolo Genesis V4.2 | 7 |
| GF | `Nexus-HUB57/GenesisFlow` | Ontologia tri-nuclear | 9 |
| AG | `Nexus-HUB57/Argon_Core` | Governança Argon Core v4.2.2 | 7 |
| LB | `Nexus-HUB57/LiveBook-rRNA` | CHIMERA: Fable Method + RAG rRNA | 12 |
| AN | `Nexus-HUB57/Antrophexus-AI` | Sentinel Mesh + rRNA Orchestrator | 7 |
| NO | `Nexus-HUB57/Nexus_Orchestra` | Hub de orquestração agentic | 16 |
| | | **Total** | **58** |

Decisões finas: **47 absorvidos** (41 de status `absorvido` + 6
declarativos não-LLM roteados a órgãos), **6 declarativos LLM** (registry
de provedores, sem chamadas), **5 recusados** (todos por economia).

### 3.1 Fusão por órgão (mapa `fundir`)

| Órgão | Artefatos absorvidos |
|---|---|
| **tronco** | Protocolo Genesis (ciclo 5 fases), War Mode 90/10, kernel tri-nuclear, fable-loop, karma, HyperEventBus (lote in-process), Loop Perpétuo→Fulltime, Tríade de Consciência, Q-Learning, roadmap ZE |
| **cortex** | **fable-method (Think/Act/Prove)**, Colibri tiers, otimização bayesiana, personas |
| **hipocampo** | **RAG rRNA pipeline 6 estágios**, wisdom-engine, Soul Vault, Nexus_Sidian |
| **fagocito** | fable-domain (trap fixtures), Gnox's Dialect (ruído 0.88), difusão semântica, compressão semântica ZE, RTK 20-40% |
| **cerebelo** | Protein Folding (validação pré-broadcast), identidade CHIMERA |
| **rrna** | **Matriz W_rRNA**, Sovereign Fallback, self-healing-engine, **Sentinel Mesh L5**, rRNA Orchestrator, algoritmos genéticos |
| **maternidade** | Despacho Eva (especializações), skills-lock (procedência), SkillsFusionEngine (fusão = cruzamento dev/cri/uni) |
| **imune** | **ZHP**, consenso triplo, auditoria binária, **fable-judge** (80/50/0.7), secretScanner, KPIs |
| **ferramentas** | Skills Onboarding, requisitos de cifra (declarativo) |

### 3.2 Camada declarativa de LLMs (a parte "Híbrida")

Registry **sem uma única chamada de rede**: 9router bridge + cadeia de
fallback GLM→DeepSeek→Groq→OpenAI→Anthropic→Gemini→OpenRouter→ZAI (LB-006),
9router/9remote 40+ provedores (NO-015), Genkit v1.x (GF-008),
Genkit+Gemini+Ollama (AN-004), Gemini 1.5 Pro 4M+ (AG-003), Claude Fable 5
1M/128K (NO-013). Ativar qualquer chamada exige decisão nova e explícita
de Lucas (limite 2).

### 3.3 Recusados (governança manda)

| Artefato | Motivo |
|---|---|
| SERE-ZE-004 (PoBS + liquidez) | limite 3: sem economia |
| SERE-GF-005 (OMEGA-EQUALIZE/PSBT/WIF) | limite 3: sem economia |
| SERE-AG-006 (Rosetta-Bitcoin, Mint/Burn) | limite 3: sem economia |
| SERE-LB-012 (Bitcoin Vault BIP32/39) | limite 3: sem economia/custódia |
| SERE-AN-006 (Omega Session/UTXOs) | limite 3: sem economia |

Narrativa de escala (Yottascale 10^24, 100k agentes/h, nó de 2077) ficou
**declarativa** — registrada como rótulo, nunca como capacidade da Eva
(limite 8: a Eva afirma só o que executa e mede).

## 4. Os 6 estágios (implementados em `sere_engine.py`)

1. **RECONHECER** — schema, ids únicos, tipos/status válidos, 6 fontes
   presentes, órgão alvo válido. Qualquer furo = recusa;
2. **DESTILAR** — fingerprint SHA-256 canônico por artefato e do conjunto;
3. **TRADUZIR** — governança: LLM só declarativo; economia checada em
   nome+essência+tradução; daemon/rede checados no compromisso operativo
   (tradução), com isenção de negação ("sem daemon" não é daemon) — assim
   a citação honesta da doutrina-fonte não vira falso positivo;
4. **ABSORVER** — fusão no estado do organismo: contagem por órgão,
   parâmetros fundidos, karma (fable), tabela Q determinística (Q-Learning
   sem estocasticidade), sentinel level (AN-002);
5. **SELAR** — convite de nascimento na Maternidade: `slot =
   int(hash[:8],16) % 1.005.000.000`, dia 0, colisão de slot = recusa;
   **derivação pura, não reserva nome** — certidão oficial só via
   `agente_eva.py certidao/nomear`;
6. **SINCRONIZAR** — estado persistido em `.runtime/sere_estado.json`,
   relatório fulltime em `.runtime/relatorios.jsonl` (uma linha por ciclo),
   cobertura computada: **FullNode = todas as recusas são exatamente as 5
   governadas** (nenhuma recusa nova do imune).

## 5. Operação

```bash
cd agents/Agente_Eva/SERE

python3 sere_engine.py verificar     # auditoria seca (nada persiste)
python3 sere_engine.py sincronizar   # 1 ciclo completo (Fulltime, manual)
python3 sere_engine.py status        # estado sincronizado (JSON)
python3 sere_engine.py certidao --id SERE-LB-001   # convite de nascimento
python3 test_sere_engine.py          # 19 testes standalone
```

Runtime em `.runtime/` (gitignored) — reencarnável do catálogo + fórmula.

## 6. Medido (honesto: comando, data, máquina)

| Medição | Resultado |
|---|---|
| Suíte `test_sere_engine.py` | **19 testes, 19 verdes** (2026-12-25) |
| Ciclo completo (58 artefatos) | < 100 ms por `python3 sere_engine.py sincronizar` |
| Máquina | sandbox Linux x86_64, Python 3.12 (2026-12-25) |
| Cobertura sincronizada | 47 absorvidos + 6 declarativos + 5 recusados = **FullNode** |
| Karma inicial | +9 (9 órgãos alimentados, 0 recusa nova) |

Injeções de falha testadas: absorção com `wallet/saldo` (economia), `daemon
24/7` no compromisso operativo, LLM `absorvido`, segredo no catálogo,
colisão de slot, catálogo adulterado — todas recusadas sem persistir nada.

## 7. Limites e próximos passos (cada passo exige autorização)

1. **Não é crawler**: o RECON é snapshot do dia 2026-12-25; re-sincronizar
   fontes que mudaram exige novo RECON manual (PR com catálogo atualizado);
2. **Não chama LLMs**: a camada declarativa é registro; ativação é decisão
   de Lucas com desenho de limites;
3. **Não distribui**: sem swarm de rede, sem MCP remoto, sem berçário
   distribuído — single-writer é doutrina, não limitação temporária;
4. **Próximo passo natural** (se autorizado): consumir o convite de
   nascimento via `agente_eva.py nomear` para batizar oficialmente os 9
   órgãos-fusão, com berçário versionado fora do git.
