# ForgeNet genuína e produtiva — estado medido (2026-12-25)

## O que passou a existir (provado em teste)
- **Jobs produtivos do Studio** (`src/forgenet/jobs.mjs`): `asset.measure`
  (parse real de GLB: meshes, vértices, triângulos por accessor, materiais,
  texturas, SHA-256), `asset.hash`, `asset.budget` (orçamento de triângulos).
- **Nó worker real**: identidade Ed25519 gerada localmente (id = hash da chave
  pública, sem cadastro central), capacidade **medida** por benchmark local
  (hash/s), claim com lease, execução, **recibo assinado**.
- **Verificação por re-execução**: o coordenador só aceita resultado cuja
  re-execução determinística bate o `resultHash` e cuja assinatura confere.
  Worker que forja resultado é rejeitado, contabilizado, e o job volta à fila.
- **Transporte HTTP** (`src/forgenet/transport.mjs` + `scripts/forgenet-node.mjs`):
  qualquer máquina com Node entra como nó worker apontando para a URL do
  coordenador. Provado em teste com worker remoto via HTTP.
- **Studio alimentado** (`scripts/forgenet-studio-feed.mjs`): varre
  `assets/*.glb`, distribui measure+budget entre workers e grava
  `panel/forgenet-studio-feed.json` com resultado, nó executor, tempo e hash.

## O que NÃO é (sem inflar)
- **Não é descentralizado hoje**: há um coordenador central hospedando a fila.
  Descentralização real = nós externos rodando em máquinas de terceiros,
  medidos — nenhum nó externo foi medido ainda.
- Não é P2P permissionless, não tem descoberta de pares, não tem GPU coletiva
  medida, não tem multiplicador x122 (simulação, ver REAL_E_GENUINO.md).
- O ledger/PoW e o tick do Actions seguem como estavam: registro local
  determinístico, não rede.

## Próximos degraus honestos
1. Rodar 1 worker em máquina fora do Actions e registrar o recibo (primeiro nó externo medido).
2. Jobs de forja (receita -> GLB) como tipo de job, com o mesmo recibo/verificação.
3. Múltiplos coordenadores / descoberta — só depois do degrau 1 provado.

## Degrau 0 — verdade e trava (auditoria 2026-12-25, provado em `test/forgenet-degrau0.test.mjs`)
- **Identidade amarrada**: `nodeId` é derivado da chave pública Ed25519;
  registro exige prova de posse (desafio do coordenador assinado, nonce de
  uso único); re-registro legítimo preserva contadores (reputação não zera
  por sobrescrita); claim/fail exigem prova assinada do nó — string não basta.
- **Coordenador HTTP com trava**: bind padrão `127.0.0.1`; escutar fora do
  loopback exige `FORGENET_TOKEN` (Bearer, comparação timing-safe, rate
  limit por IP, teto de corpo). `/health` público é mínimo, sem stats.
  HTTP puro: em rede aberta, TLS/reverse proxy na frente — não expor direto.
- **Poison job**: submit valida schema fechado, base64 canônico, teto de
  16 MB e GLB parseável antes de enfileirar; job inválido pós-submit vira
  falha assinada e contabilizada (teto de 3 tentativas → `failed`), o
  worker não morre e a fila anda.
- **Recibo completo**: timestamp + nonce dentro do corpo assinado, replay
  recusado, lease conferido na conclusão.
- **Budget LOD0**: `asset.budget` compara o LOD0 com o teto (Apache:
  LOD0 3.454 ≤ 3.500 dentro; soma dos LODs 6.350 reportada à parte).
- **Studio**: HTML escapado + CSP, selo `local · 0 nós externos medidos`,
  data do feed/status exibida, estado vazio honesto sem feed, e o feed
  versionado (`panel/forgenet-studio-feed.json`) exporta assinatura +
  recibo + chave pública para verificação offline.
- **Persistência**: `coordinator --state <arquivo>` restaura fila/recibos/
  contadores (claim em andamento volta à fila); `worker --identity
  <arquivo>` persiste a identidade (0600, contém chave privada — não
  versionar). Sem essas flags, coordenador e identidade seguem efêmeros.
- **`syncFrom` da cadeia clássica**: adoção exige cadeia inteira válida na
  dificuldade **local** (hash recalculado, PoW, reward = tarefas×FTOK,
  teto de tarefas, mesma gênese) — bloco forjado com reward inflado é
  recusado, com ou sem PoW minerado.

## Duas ForgeNets (honesto, sem fundir por narrativa)
Existem dois sistemas com o mesmo nome e eles **não se falam**: (1) os jobs
produtivos acima (`jobs.mjs`/`transport.mjs`, coordenador central, workers
distribuíveis); (2) a cadeia clássica de simulação (`ledger.mjs`/`node.mjs`/
`router.mjs`/`lora-tor.mjs`, PoW/FTOK local, minerador sem assinatura,
onion simulado). Unificar ou aposentar um dos dois é decisão de degrau
posterior — hoje nenhum dos dois é rede descentralizada.

## Pendências nomeadas (não cumpridas neste degrau)
- Capacidade medida é exibida mas **não decide o claim** (FIFO) —
  escalonamento por capacidade segue pendente.
- Parsers GLB: jobs e auditor do Studio agora compartilham `parseGlb`;
  outros parsers do repo (agentic/gltf, measure-real, zforge_node) seguem
  divergentes até unificação própria. `measureGlb` ainda confia nos
  `count` declarados dos accessors (validados quanto a sanidade, não
  conferidos contra o buffer binário).
- Router/lora-tor (onion determinístico, IV derivado) e SDK
  (download/SSRF) são frentes próprias, não tocadas aqui.
- Verificação por re-execução custa ~100% do job; job de forja com
  verificação barata é o degrau 2.

## Como um nó externo entra (quando Lucas autorizar abrir)
```bash
# hospedeiro (LAN): token obrigatório fora do loopback
FORGENET_TOKEN=<segredo> node scripts/forgenet-node.mjs coordinator --port 8787 --host 0.0.0.0 --state estado.json
# qualquer máquina:
FORGENET_TOKEN=<segredo> node scripts/forgenet-node.mjs worker --coordinator http://HOST:8787 --identity identidade.json
```
