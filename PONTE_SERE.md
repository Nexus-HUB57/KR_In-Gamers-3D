# PONTE SERE — SERE → Forge3D → KR

> **Documento de implantação corrigido.** Não é lore nem declaração de
> capacidade futura. Cada afirmação abaixo distingue **implementado**,
> **medido** e **pendente**.
>
> **Versão:** 1.0.0 — 2026-12-26
> **Autoridade:** Lucas Thomaz decide e mergeia; Ben57 AI orquestra a EVA.
> **Regime:** pulso manual, offline, sem daemon, sem rede, sem GPU e sem
> economia na EVA/Ponte.
> **Governança:** `agents/Agente_Eva/GOVERNANCA_BEN57.md` manda.

## 0. O que a ponte é — e o que ela não é

A Ponte SERE é um **adaptador com travas** entre três camadas existentes:

1. **SERE / Agente EVA** — catálogo de absorção e Maternidade de nomes;
2. **Forge3D** — receitas procedurais e assets GLB medidos;
3. **Khaaos Run** — jogo onde o asset só vale depois do veredito de Lucas
   no moto g(100) (G100).

Ela **não cria sistema novo**, não modela, não exporta GLB, não chama LLM,
não reserva nome por derivação pura e não declara asset pronto. Receita,
convite, preview ou arquivo no servidor não são entrega no jogo.

Fórmula de trabalho, sem inflar consciência:

```text
procedência provada + nascimento oficial + asset medido + veredito humano
= travessia auditável
```

## 1. Estado real na implantação

| Item | Estado |
|---|---|
| Catálogo SERE | **85 artefatos, 9 fontes, v1.2.0**; 59 absorvidos, 12 declarativos roteados, 6 declarativos LLM e 8 recusados |
| Órgãos-fusão | 9 batismos oficiais via `nomear`, índices 0–8, tokens preservados |
| Berçário versionado | v2, ancorado no catálogo vigente do batismo re-derivado; drift futuro é declarado, não reescreve batismo |
| EVA | nomeia/cataloga; **não modela nem decide sozinha** |
| ForgeNet | coordenador central; nenhum nó externo medido — não declarar descentralização atual |
| Apache | GLB medido na Forge; travessia e veredito no jogo são camadas separadas |
| Abutre | tamanho de referência 2,7 m; **nenhum GLB de abutre é declarado pronto por este documento** |
| Soldado Zu | issue própria do jogo; não entra como carona automática da ponte |

Números de performance só entram em documento com comando, data e
máquina. Contagens de teste são as das suítes versionadas e do CI da PR,
não constantes eternas copiadas entre documentos.

## 2. Doutrina como trava estruturada

PZ-009..015 permanecem doutrina de governança, mas a implementação não
varre texto livre procurando palavras proibidas. Isso causava auto-recusa:
a própria lista de proibições contém os termos proibidos.

A trava examina **campos estruturados**:

```python
EXECUCAO = {
    "runtime": "stdlib Python 3, uma máquina",
    "gpu": False,
    "rede": False,
    "daemon": False,
    "supercomputador": False,
    "llm_chamada": False,
    "economia": False,
    "segredo": False,
}
```

- `execucao.*` diferente do valor acima: recusa.
- Termos de economia/daemon/rede em campos operacionais
  (`acao`, `destino`, `operacao` e parâmetros textuais): recusa.
- Doutrina, lista `proibido` e notas históricas podem citar os termos
  para proibi-los; citar não é executar.
- Token da EVA é nome/identificador. Nada de BAIT, KRC, saldo, custódia,
  compra, venda ou transferência na ponte.

## 3. As três travas

### Trava 1 — Procedência real

- `origem_path` é relativo e confinado à raiz declarada.
- `blob_sha` é **recalculado dos bytes** no pulso.
- Hash de exemplo, placeholder ou SHA divergente: recusa.
- O convite carrega fingerprint canônico de procedência + parâmetros;
  qualquer adulteração posterior quebra o fingerprint.

### Trava 2 — Governança e nascimento oficial

- Convite recém-criado está `aguardando_nomear`; ele não contém dia/slot
  inventados nem reserva nome.
- Nome oficial nasce somente em `agente_eva.py nomear`, single-writer,
  idempotente por `(tipo, rótulo, hash)`.
- Repetir o mesmo nascimento devolve o mesmo nome, sem consumir índice.
- Derivação pura continua sendo sugestão/convite, nunca alocação.

### Trava 3 — Real, medido e julgado

No retorno, o veredito só é aceito com:

- fingerprint do convite e nome oficial idênticos aos do nascimento;
- GLB confinado à raiz e SHA-256 recalculado dos bytes;
- preview confinado à raiz e SHA-256 recalculado dos bytes;
- medição estruturada: `tris_lod0`, cadeia de 4 LODs estritamente
  decrescente, exatamente 1 material, textura ≤ 512 px e pivô na base;
- `tris_lod0` dentro do teto declarado no convite;
- aprovação com `olho_de_lucas` explícito, ou recusa com `motivo`
  obrigatório gravado — erro não é apagado.

Sem GLB, sem preview, sem medição ou sem veredito humano: **não atravessa
como entregue**.

## 4. Fluxo implantado

```text
[1] RECONHECER fonte/artefato
  -> [2] DESTILAR procedência (bytes -> SHA-256)
    -> [3] CRIAR convite (fingerprint; nenhum nome reservado)
      -> [4] NOMEAR na Maternidade (single-writer, idempotente)
        -> [5] FORJAR pela receita Forge existente/aprovada
          -> [6] MEDIR GLB + preview (bytes, LOD, material, textura, pivô)
            -> [7] VEREDITO de Lucas no G100
              -> [8] SINCRONIZAR memória (idempotente e atômica)
```

Os passos 5–7 não são fingidos pela ponte. Se não houver receita
geométrica real, asset medido, preview e veredito, o fluxo para antes da
declaração de entrega.

## 5. Contratos

### 5.1 Convite antes do nascimento

```json
{
  "versao_ponte": "1.0.0",
  "sistema": "PONTE_SERE",
  "estado": "aguardando_nomear",
  "origem_path": "caminho/relativo/no/repo",
  "blob_sha": "<sha256 recalculado dos bytes>",
  "artefato": "SERE-...",
  "especie": "identificador",
  "parametros": {"teto_tris_lod0": 3500},
  "execucao": {"rede": false, "daemon": false, "economia": false},
  "fingerprint": "<sha256 canônico do convite>"
}
```

### 5.2 Nascimento

```json
{
  "estado": "nomeado",
  "nascimento": {
    "via_nomear": true,
    "tipo": "asset",
    "rotulo": "asset/exemplo",
    "nome_oficial": "<token EVA>",
    "dia": 0,
    "slot": 0,
    "indice": 0,
    "ja_existia": false
  }
}
```

Dia/slot/índice do exemplo são forma do contrato, não valores prometidos;
os valores reais vêm da certidão do `nomear`.

### 5.3 Veredito de retorno

```json
{
  "fingerprint_convite": "<igual ao convite>",
  "nome_oficial": "<igual ao nascimento>",
  "glb": "assets/SM_Exemplo.glb",
  "sha_glb": "<sha256 recalculado>",
  "preview": "assets/SM_Exemplo_preview.png",
  "sha_preview": "<sha256 recalculado>",
  "medicao": {
    "tris_lod0": 1000,
    "lod_tris": [1000, 500, 250, 125],
    "materiais": 1,
    "textura_max_px": 512,
    "pivo_na_base": true
  },
  "veredito": "aprovado",
  "olho_de_lucas": "veredito explícito registrado"
}
```

## 6. Comandos

Pulso de procedência + nascimento:

```bash
python3 agents/Agente_Eva/SERE/sere_bridge.py pulsar \
  --origem agents/Agente_Eva/SERE/sere_catalogo.json \
  --artefato SERE-CATALOGO-1.2.0 \
  --especie catalogo_sere \
  --rotulo asset/catalogo-sere \
  --db .eva-bercario.db \
  --saida /tmp/convite-nomeado.json
```

Sincronização do veredito medido:

```bash
python3 agents/Agente_Eva/SERE/sere_bridge.py sincronizar-veredito \
  --convite /tmp/convite-nomeado.json \
  --veredito /tmp/veredito.json \
  --estado /tmp/ponte-sere-estado.json
```

Testes:

```bash
python3 agents/Agente_Eva/test_agente_eva.py
python3 agents/Agente_Eva/SERE/test_sere_engine.py
python3 agents/Agente_Eva/SERE/test_sere_bridge.py
```

As três suítes Python rodam no job `gates` do CI.

## 7. Berçário ancorado e drift

O berçário versionado dos órgãos carrega a âncora do catálogo que gerou
os convites vigentes (`hashes_artefatos`, `catalogo_versao` e
`hashes_catalogo`). A verificação:

1. prova `hash_canonico(hashes_artefatos) == hashes_catalogo`;
2. re-deriva convites da âncora, sem depender do catálogo vivo;
3. confere batismos/tokens sem alterá-los;
4. compara com o catálogo vivo e **declara drift**, sem recusar um
   batismo legítimo só porque o catálogo evoluiu;
5. recusa âncora adulterada.

## 8. Parâmetros e limites honestos

| Parâmetro | Valor/regra |
|---|---|
| Alcance diário EVA | 1.005.000.000 slots |
| Teto hero padrão da ponte | 3.500 tris LOD0, salvo teto explícito no convite |
| Materiais | exatamente 1 |
| Textura | ≤ 512 px |
| LOD | 4 níveis estritamente decrescentes |
| Escala | 1 unidade = 1 metro quando a receita declarar tamanho real |
| Estado da ponte | JSON local, lock exclusivo, escrita atômica, idempotente por fingerprint |
| Rede/daemon/GPU/economia | proibidos na EVA/Ponte |

Parâmetros de outros subsistemas (ForgeNet, router, ledger, cena do jogo)
não viram constantes da ponte por cópia. Se um parâmetro mudar, a fonte
dele, a medição e os testes mudam juntos.

## 9. Critérios de aceite

- SERE e Ponte no CI, sem suíte Python fora do gate.
- Nenhum batismo/token dos 9 órgãos alterado.
- Âncora adulterada recusada; drift declarado sem reescrever batismo.
- Placeholder de hash recusado; procedência sempre recalculada.
- Doutrina não causa auto-recusa; operação proibida continua recusada.
- Nascimento somente via `nomear`, idempotente.
- Veredito sem GLB/preview/medicao/veredito humano recusado.
- Sincronização repetida não duplica memória.
- Nenhum GLB declarado pronto sem asset medido, preview e olho de Lucas.
- Merge é de Lucas.
