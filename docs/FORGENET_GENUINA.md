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

## Como um nó externo entra (quando Lucas autorizar abrir)
```bash
node scripts/forgenet-node.mjs coordinator --port 8787        # hospedeiro
node scripts/forgenet-node.mjs worker --coordinator http://HOST:8787  # qualquer máquina
```

## Próximos degraus honestos
1. Rodar 1 worker em máquina fora do Actions e registrar o recibo (primeiro nó externo medido).
2. Jobs de forja (receita -> GLB) como tipo de job, com o mesmo recibo/verificação.
3. Múltiplos coordenadores / descoberta — só depois do degrau 1 provado.
