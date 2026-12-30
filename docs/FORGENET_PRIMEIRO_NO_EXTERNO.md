# ForgeNet — primeiro nó externo com medição honesta (2026-12-30)

Frente C da auditoria ForgeNet (Lucas, 2026-12-30). Este documento é o
caminho executável para sair de **0 nós externos medidos** para **1 nó
externo medido** — sem mudar o nome da rede antes da medição existir.

## Estado de hoje (sem inflar)

- Existe coordenador central de jobs (`src/forgenet/transport.mjs` +
  `scripts/forgenet-node.mjs`) e worker distribuível: qualquer máquina com
  Node ≥ 18 entra por HTTP, registra identidade Ed25519 com prova de posse,
  mede a própria capacidade (hash/s), faz claim assinado com lease, executa
  e entrega **recibo assinado** (timestamp + nonce dentro do corpo assinado).
- O coordenador só aceita resultado cuja **re-execução** determinística bate
  o `resultHash` e cuja assinatura confere (`verifiedBy: re-execution`).
  Worker que forja resultado é rejeitado e contabilizado; o job volta à fila.
- Bind padrão `127.0.0.1`; escutar fora do loopback exige `FORGENET_TOKEN`
  (Bearer, comparação timing-safe, rate limit por IP, teto de corpo).
  `/health` público é mínimo; stats/nós só com token.
- **0 nós externos medidos.** Tudo que foi provado até aqui rodou na mesma
  máquina/processo ou em loopback (teste), ou no CI. Loopback e CI **não**
  contam como nó externo.
- Portanto o nome correto hoje é: *coordenador central, workers
  distribuíveis, nenhum nó externo medido ainda* — ver
  `docs/FORGENET_GENUINA.md` e `docs/REAL_E_GENUINO.md`.

## Escada de nomes (critério, não marketing)

| Nome permitido | Critério mínimo, todos medidos e publicados |
|---|---|
| local / distribuível | estado atual: código roda, 0 nós externos medidos |
| **distribuída medida** | ≥ 1 worker em máquina fisicamente fora da máquina do coordenador (e fora do CI), operado e atestado, fechando job real com recibo assinado aceito por re-execução, registro publicado (abaixo) |
| multi-operador | mais de um operador independente rodando nós medidos (não duas máquinas do mesmo dono contando como dois operadores) |
| **descentralizada** | **proibido** até haver, ao mesmo tempo: mais de um operador independente, mais de um coordenador federado (sem ponto único de controle da fila) e nós externos medidos nessa topologia. Um operador a mais, sozinho, **não** autoriza o nome |

A classificação é código, não opinião: `classifyForgeNet` em
`scripts/forgenet-primeiro-no.mjs`, travada pela guarda
`test/forgenet-primeiro-no.test.mjs` no `npm test`. Com 1 coordenador, a
função nunca devolve "descentralizada".

## Papéis

1. **Operador do coordenador** — hospeda a fila numa máquina alcançável
   (LAN fechada, VPN ou host com TLS). É o ponto central; assume isso.
2. **Operador do worker externo** — outra máquina, de preferência outra
   pessoa/operador. Se for a segunda máquina do mesmo dono, registra-se
   como tal: conta como distribuída medida, **não** como multi-operador.
3. **Quem mede/publica** — roda o `--submit`, confere o recibo e publica o
   registro. Pode ser o operador do coordenador; a atestação dos dois
   lados fica nomeada no registro.

## Passo a passo

Pré-requisitos nas duas máquinas: Node ≥ 18 (`engines` do `package.json`),
checkout do repo **no mesmo commit** (anotar o SHA — ele entra no registro)
e relógio sincronizado (provas e recibos têm janela de validade).

### 1. Token (segredo, fora do repo)

Gerar um token forte e compartilhar só entre os dois operadores, por canal
privado — nunca em argv, log, chat público, issue ou commit:

```bash
# gerar (máquina do coordenador):
openssl rand -hex 32
# usar (nas duas máquinas, só via ambiente):
export FORGENET_TOKEN='<valor-gerado>'
```

Rotação: trocar o token invalida o acesso antigo; fazer isso ao fim da
medição se o token circulou. O script de medição nunca imprime nem grava
o valor — só confere presença.

### 2. Coordenador (máquina A)

Preferência de exposição, da mais segura para a menos: VPN/LAN fechada com
allowlist de IP no firewall → host público atrás de reverse proxy com TLS
→ nunca HTTP puro aberto na internet (o token trafegaria em claro; o
`--check` avisa, mas aviso não é proteção).

```bash
export FORGENET_TOKEN='<valor-gerado>'
node scripts/forgenet-node.mjs coordinator \
  --host <IP-da-LAN-ou-VPN> --port 8787 \
  --state /caminho/fora-do-repo/forgenet-state.json
```

`--state` persiste fila/recibos/contadores entre restarts (o arquivo contém
payloads em base64 — estado local do hospedeiro, **não publicar**). Sem
`--host` fora do loopback o worker externo não alcança; sem token, o bind
externo é recusado pelo próprio código.

### 3. Prontidão (antes de chamar o worker)

```bash
export FORGENET_TOKEN='<valor-gerado>'
npm run forgenet:primeiro-no -- --check \
  --coordinator https://<host-do-coordenador> \
  --asset assets/SM_Barril_CIGKV.glb
```

Saída esperada: `ready: true`, nós registrados até o momento, hash/tamanho
do asset e avisos (HTTP em claro, loopback que não conta como externo).
Problema de prontidão sai com código 2 e nada é submetido.

### 4. Worker externo (máquina B, fora da máquina A e fora do CI)

```bash
export FORGENET_TOKEN='<valor-gerado>'
node scripts/forgenet-node.mjs worker \
  --coordinator https://<host-do-coordenador> \
  --identity /caminho/fora-do-repo/forgenet-worker-identity.json
```

O worker mede a própria capacidade, registra a identidade Ed25519 com
prova de posse (desafio assinado, nonce de uso único) e fica em loop de
claim. `--identity` persiste a chave (arquivo `0600`, contém chave privada
— não versionar nem compartilhar; o `nodeId` público é o hash da chave
pública). Deixar rodando durante a medição; `--once` drena a fila e sai.

### 5. Medição (job real, recibo, re-execução)

Com o worker registrado, submeter **um** job real de asset e esperar o
fechamento:

```bash
export FORGENET_TOKEN='<valor-gerado>'
npm run forgenet:primeiro-no -- --submit \
  --coordinator https://<host-do-coordenador> \
  --asset assets/SM_Barril_CIGKV.glb \
  --commit <sha-do-checkout-nas-duas-maquinas> \
  --operator-coordinator "<quem opera o coordenador>" \
  --operator-worker "<quem opera a maquina externa>" \
  --worker-machine "<descricao publica: ex. notebook pessoal, outra rede>" \
  --out reports/forgenet-primeiro-no-AAAA-MM-DD.json
```

O script: submete `asset.measure` (parse real de GLB), aguarda o worker
fechar, busca o nó registrado, confere a assinatura do recibo contra a
chave pública e o `nodeId` derivado dela, e só grava o registro com
`verifiedBy: re-execution`. Job que não fecha, recibo inválido ou
assinatura que não confere ⇒ **nada é publicado** e o processo sai
diferente de zero. Medição sem atestação dos dois operadores também não
publica (flags obrigatórias).

Repetir com 2–3 assets/jobs é bem-vindo como medição adicional (um registro
por job), mas o degrau fecha com o primeiro registro válido publicado.

### 6. Publicar a medição

O registro (`reports/forgenet-primeiro-no-AAAA-MM-DD.json`) é o artefato
publicável: commit, asset + SHA-256, job, `nodeId`, chave pública,
capacidade medida, recibo completo (resultHash, execMs, timestamp, nonce,
assinatura, resultado), checagens e a atestação dos operadores. Ele recusa
por construção qualquer campo com cara de segredo (token/chave privada).
Publicar = commit do registro via PR (merge é de Lucas) e atualizar o selo
honesto onde ele aparece (`docs/FORGENET_GENUINA.md`, feed do Studio:
`externalNodes` deixa de ser 0 **só** com o registro no repo).

## O que a medição prova — e o que ela não prova

Prova: um nó registrado com prova de posse, fora do processo do
coordenador, executou um job real; o resultado bateu na re-execução do
coordenador; o recibo assinado é verificável offline por qualquer um com a
chave pública publicada.

Não prova sozinha: que a máquina é fisicamente externa (isso é **atestação**
nomeada dos operadores no registro — por isso operador igual dos dois lados
não classifica como nó externo), nem paralelismo/speedup (degrau próprio,
com benchmark comparativo), nem descentralização (escada acima), nem
economia/incentivo (BAIT/KRC seguem gated e intocados por esta frente).

## Falhas esperadas e leitura honesta

- Worker não registra → token/URL/firewall/TLS; conferir `--check` e o log
  do coordenador. Não contornar abrindo HTTP puro na internet.
- Job volta à fila / `jobsRejected` sobe → resultado não bateu na
  re-execução ou recibo inválido; é a trava funcionando, registrar o fato.
- Lease expira (60 s) → worker lento/morto; job volta à fila para outro nó.
- Relógio dessincronizado → prova/recibo fora da janela é recusado; acertar
  NTP nas duas máquinas, não alargar a janela por conveniência.

## Gate 11 (viewport) no CI — limite declarado e corrigido

O harness tem 11 gates; o job principal do CI roda 1–10 e declara
`--skip 11` (o `panel/status.json` gerado ali marca o gate 11 como
*pulado declarado* — ele **não** prova o viewport). A prova do gate 11
(`cargo build --workspace --all`, que compila `crates/viewport_wgpu` com
eframe/wgpu) vive no job separado `gate11-viewport` de
`.github/workflows/ci.yml`: runner Ubuntu com as libs gráficas de janela
instaladas via apt e `xvfb-run` para o display virtual. Se esse job ficar
vermelho, o gate 11 está vermelho — não existe `continue-on-error`
escondendo o resultado, e o job principal verde não o substitui.
