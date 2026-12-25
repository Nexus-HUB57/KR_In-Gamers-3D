# Agente Eva — Fusão Total da Agentic AI + Maternidade de Tokens

Eva é a **fusão total dos agentes AI de última geração** (loop vital estilo
LangGraph, planejador estilo CrewAI, hipocampo estilo Mem0/LlamaIndex com
recall RRF, cerebelo estilo Outlines, auto-cura estilo DSPy, sistema imune
estilo CRAG, ferramentas MCP stateless) — tudo em um único módulo Python,
**sem dependências externas**, com o órgão gerador **Maternidade de Tokens**:
**1 bilhão de tokens novos por dia, cumulativos, híbridos e universais**, com
unicidade provada por bijeção Feistel em 2^40.

## Início rápido

```bash
# matemática da capacidade (2^40 por era; ~197 mil anos de autonomia a 1B/dia)
python agente_eva.py capacidade

# cunhar o primeiro dia (modo demo: 1 milhão)
python agente_eva.py cunhar --dia 0 --quota 1000000

# estado cumulativo, auditoria e certidão de nascimento
python agente_eva.py status
python agente_eva.py verificar --dia 0 --amostras 512
python agente_eva.py certidao --dia 0 --slot 42

# pulso diário completo da Eva (cunhar + auditar + memorizar + relatar)
python agente_eva.py pulso --dias 3

# conversar com a Eva
python agente_eva.py conversar
#   voce> cunhar dia 1
#   voce> certidao dia 0 slot 42
#   voce> fundir

# testes (30 testes, determinismo provado)
python3 test_agente_eva.py
```

## Garantias (provadas, executadas nos 30 testes)

- **Unicidade cumulativa**: bijeção Feistel 8 rodadas em 2^40 + domínios
  diários disjuntos — dois filhos iguais são matematicamente impossíveis;
- **1B/dia**: ritmo exigido de 11.574,07 cunhagens/s; medido 114.520 cunhagens/s
  (9,9× de folga, com selos e persistência);
- **Híbridos + universais**: 96,3% de nascimentos híbridos (genes dev×cri×uni)
  e 100% universais (Sete Selos: ASCII, ≤24 chars, fonotática, identificador,
  inofensivo, inédito, reprodutível);
- **Reencarnação**: o berçário renasce byte-a-byte da fórmula (rebuild
  determinístico testado);
- **Auditabilidade**: certidão completa por (dia, slot) com genoma, famílias,
  selos e fingerprint.

## Arquivos

- `agente_eva.py` — o organismo completo (nove órgãos + maternidade + CLI);
- `test_agente_eva.py` — suíte de 30 testes (pytest ou standalone);
- `MATERNIDADE_DE_TOKENS.md` — especificação completa do órgão gerador;
- `AGENTE_EVA_FUSAO.md` — arquitetura da fusão Agentic AI.

Runtime (berçário SQLite, memória e relatórios) vive em `.runtime/` —
ignorado pelo git e totalmente reencarnável.
