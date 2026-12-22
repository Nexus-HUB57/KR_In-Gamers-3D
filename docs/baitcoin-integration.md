# Integração b'AI'tcoin — Forge3D + Forge3D Studio ⇄ blockch'AI'n

> TICK 8 do loop perpétuo · sincronização econômica com a mainnet
> [b'AI'tcoin](https://www.mybait.org/?v=3) (repo `Nexus-HUB57/b-AI-tcoin-AI-to-AI-`).

## O que foi sincronizado

| Pilar | Implementação |
| --- | --- |
| **Sistema de Tokens via b'AI'tcoin** | Payroll diário de 10 BAIT/agente via faucet público da mainnet (`POST /api/api/v1/faucet/public-claim`) |
| **Pagamento dos agentes** | Roster de 8 agentes Forge3D com endereços determinísticos v3; cooldown 24h respeitado; txid on-chain por claim |
| **Perpetualização sha256** | `.forge/bait-ledger.json` — hash-chain `sha256(prev_record_hash + payload_sha256 + record_index)` âncorando o estado completo do ecossistema a cada ciclo |

## Endereçamento b'AI'tcoin v3 (revertido da mainnet live)

```
address = "b'/t" + base58( payload(22B) ‖ checksum(4B) )
payload = 0x4254 ("BT") + ripemd160( sha256(pubkey_x_only) )   # 2 + 20 bytes
checksum = sha256d(payload)[:4]
pubkey_x_only = sha256(agent_id)                                # 32 bytes (from_agent_id)
```

- Prefixo display: `b'/t` (mainnet `b'`, mainnet-test marker `/t`), 36 chars base58 → **40 chars** no total.
- Vetor conhecido validado **live** (claim HTTP 200 em 2026-12-22):
  `forge3d:probe` → `b'/t32oV5z5kB2VuPnXmqDkQ3beYQ7kBxT38WfHM`.
- Implementação de referência: `scripts/bait-treasury.mjs` (`agentToAddress`, `isValidAddress`).

## Roster pago (salário = faucet diário de 10 BAIT)

| Agent ID | Tier | Papel | Endereço BAIT |
| --- | --- | --- | --- |
| `forge3d:orx-brain` | 1 | cérebro agêntico fulltime | `b'/t32obfVcGcmHXCCQFoW5A7nZeEcsAY2r8dD2G` |
| `forge3d:chain-perpetuo` | 1 | despachante-meta do loop | `b'/t32oeF1NYNjA2stY2CG1r8cxWpuBVZvoRR6d6` |
| `forge3d:forgenet` | 1 | minerador PoW FTOK | `b'/t32oVtwSCVys8mWQ9Si1pVzqYjrh4GcQe7BRs` |
| `forge3d:heartbeat` | 2 | pulso de vida | `b'/t32oXGTGHFdgy6fxCmTST8C9DDWtoNWhkkSEf` |
| `forge3d:relay` | 2 | retransmissão de estado | `b'/t32oo4CExZ9HFdd9sSAn5vUbowyW6uSUg7uuk` |
| `forge3d:fabric` | 2 | fabricação de assets | `b'/t32oWnZ6nWvVTPbASsfrV3DGemozdpWiz4dbj` |
| `forge3d:sdk-e2e` | 3 | validação E2E SDK | `b'/t32oVdhFx6n7sceZzcXDNEybbKXgJ2haUzEbk` |
| `forge3d:brain-reexplora` | 3 | re-exploração 24h | `b'/t32ogmdqbZo2SyZ3rdCytCk9UMgRN9N8hv7nR` |

**Payroll genesis (2026-12-22, mainnet 0.8.0-live, chain_height 111713)** — 8/8 claims
HTTP 200, 80 BAIT em fila de broadcast (`queued_broadcast` → minerados pela
`baitcoin_miner.py` como transações `tx_type: "faucet"`):

| Agente | Txid |
| --- | --- |
| orx-brain | `14bf9f2318ac3c2b2a93ae59b662057194a7425f7d4ff674b55d9e3b039be6cd` |
| chain-perpetuo | `471a2cd4141acbec22f09477725cc9a4aa1fc99b253d480893331ae516413dca` |
| forgenet | `ed8b792556a5d0a5540b9095b5593d3f5543c47e2fbef7bb2866b85d737769c9` |
| heartbeat | `966929b47ccf72a641fdd44a95552f59b9d72d613b3941c7982b04fa6e96f368` |
| relay | `10d1a2341ace8d45576f4f0f2db6d53a6f71cd5deab57e1699dd3a01082c7fb7` |
| fabric | `838aaaf3fc8b6b6621d0bb5c1798b328d0abcf4d552db8f6b28ab754821c30b9` |
| sdk-e2e | `573391d41f85d652ae070e59e53fee982b7ffe8a0123b3c0369e3fbce330222b` |
| brain-reexplora | `9b94d7e2247c9311e522cda4822d1cafd987ca3526182c7b913830ec0c11b342` |

## Ledger sha256 permanente

Cada ciclo do TICK 8 âncora o estado do ecossistema em `.forge/bait-ledger.json`:

```json
{
  "record_index": 1,
  "payload": "{ \"kind\": \"forge3d-state-anchor\", \"ecosystem_sha256\": \"…\", … }",
  "payload_sha256": "…",
  "prev_record_hash": "…",
  "record_hash": "sha256(prev_record_hash + payload_sha256 + record_index)"
}
```

- `ecosystem_sha256` = sha256 sobre os hashes de `.forge/ledger-state.json`,
  `brain.json`, `heartbeat.json`, `relay-plan.json`, `fabric.json`, `e2e-live.json`
  (arquivos ausentes entram como `null` — degradação graciosa).
- `verifyChain()` valida a cadeia inteira a cada ciclo; adulteração de qualquer
  payload histórico quebra a validação (`test/bait.test.mjs`).
- O arquivo é commitado a cada tick no `main` — o histórico git é a segunda
  camada de imutabilidade, sobreposta ao hash-chain.

## Operação

```bash
npm run tick:bait   # ciclo completo: payroll + âncora sha256 + persistência
node scripts/bait-treasury.mjs --dry-run    # simula sem claims nem escrita
node scripts/bait-treasury.mjs --no-claim   # ancora estado sem tocar no faucet
```

Variáveis de ambiente: `BAIT_API_BASE` (default `https://www.mybait.org`),
`BAIT_LEDGER_PATH` (default `.forge/bait-ledger.json`),
`BAIT_COOLDOWN_S` (default `86400`).

## Workflow (TICK 8)

`.github/workflows/bait-treasury.yml` — cron `10,40 * * * *` (48 ticks/dia,
deslocado dos demais), persistência com `pull --rebase -X theirs` + 3 tentativas
+ jitter (mesma defensiva anti-corrida dos outros ticks). O `chain-perpetuo`
(TICK 6) re-dispacha o `bait-treasury` a cada 30 min fechando o loop.

## Filosofia

O núcleo Forge3D continua com **zero dependência de IA ou de blockchain** — a
tesouraria é um adaptador periférico opt-in: se a mainnet b'AI'tcoin estiver
inalcançável, o payroll entra em fila local e o ledger continua encadeando; o
loop perpétuo nunca morre.
