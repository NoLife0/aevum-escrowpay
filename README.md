# EscrowPay — tUSD8 escrow for freelance & service payments

**Aevum Builder Challenge #1** entry. A non-custodial escrow for paying
freelancers and service providers in **tUSD8** on the **QDay Aevum Testnet**.

## The problem

Paying a stranger for remote work is a trust deadlock: the client does not
want to pay before delivery, the freelancer does not want to deliver before
payment. Bank escrow is slow and expensive; "pay first and hope" is how
people get scammed. A smart-contract escrow solves this in one transaction
flow — the money is visibly locked on-chain, and it can only move along two
pre-agreed paths.

## The solution

`EscrowPay` is a single Solidity contract that holds tUSD8 for one job at a
time, with a state machine both sides can verify on the explorer:

1. **Create** — the payer creates an escrow for a payee, an amount, and a
   deadline. The amount is pulled into the contract with `transferFrom`.
   State: `Funded`.
2. **Deliver** — the payee marks the work delivered. State: `Delivered`.
3. **Release** — the payer releases; the contract sends the full amount to
   the payee. State: `Released`.

Safety exits, so a payer can never lose funds to a no-show:

- **Cancel** — payer, while `Funded` and at/before the deadline: funds
  return to the payer. State: `Cancelled`.
- **Refund** — payer, while `Funded` and after the deadline passed with no
  delivery: funds return to the payer. State: `Refunded`.

There is no owner, no admin key, and no arbitrary withdrawal function.
Locked funds can only ever go **to the payee on release** or **back to the
payer** — never anywhere else.

## Architecture

| Piece | File | Role |
|---|---|---|
| Smart contract | `contracts/EscrowPay.sol` | Escrow state machine, holds tUSD8, emits events for every transition |
| Compiler script | `scripts/compile.js` | Compiles with solc (EVM `shanghai`) to `build/EscrowPay.json` (ABI + bytecode) |
| Deploy script | `scripts/deploy.js` | Deploys to Aevum testnet with the payer wallet, writes `build/deployment.json` |
| E2E demo script | `scripts/e2e.js` | Runs both flows on-chain (release path + cancel path) with assertions and explorer links |
| Web interface | `web/index.html` | Single-file prototype UI: connect wallet, create escrow, track and act on your escrows |

## Workflow

```
payer --approve--> tUSD8
payer --createEscrow(payee, amount, deadline)--> EscrowPay   [Funded]
payee --markDelivered--> EscrowPay                           [Delivered]
payer --release--> EscrowPay --amount--> payee               [Released]
   or, if never delivered:
payer --cancel (<= deadline)--> EscrowPay --amount--> payer  [Cancelled]
payer --refund (> deadline)-->  EscrowPay --amount--> payer  [Refunded]
```

## Tech stack

- Solidity `^0.8.20`, compiled with solc 0.8.26, EVM target **shanghai**
  (Aevum does not support Cancun opcodes)
- Node.js + ethers.js v6 for deploy / e2e scripts (legacy type-0
  transactions, per the chain's starter-kit practice)
- Plain HTML + ethers.js (CDN) for the web interface — no build step

## Network details

| Item | Value |
|---|---|
| Network | QDay Aevum Testnet |
| Chain ID | 44005 |
| RPC | https://rpc-test.qday.info |
| Explorer | https://explorer-test.qday.info |
| Gas token | tQDAY |
| Escrowed token | tUSD8 — `0x456569838f1d43009A91ebA4263147Afd7233483` (6 decimals) |

## Deployed contract

**EscrowPay: `0x5bF63DdC07D9285adD9d1BA55992774F08Db66Ea`**
(https://explorer-test.qday.info/address/0x5bF63DdC07D9285adD9d1BA55992774F08Db66Ea)

Deploy tx: `0x3fbc469a9e91539c6517eaf769527ada3555aac91e51fcc71d78731387138ab2`
(https://explorer-test.qday.info/tx/0x3fbc469a9e91539c6517eaf769527ada3555aac91e51fcc71d78731387138ab2)

Full end-to-end run evidence (both flows, all tx hashes, on-chain assertions):
`build/e2e-log.txt`. Machine-readable deployment record: `build/deployment.json`.

Note on source verification: the Aevum explorer's contract-verification feature
is not available yet (per the official Aevum starter-kit docs,
`forge verify-contract` fails platform-side), so the verified source of record
for this submission is this repository — the exact source that produced
`build/EscrowPay.json` (solc 0.8.26, evmVersion shanghai) — together with the
deployed address and commit hash above.

## How to reproduce

Prerequisites: Node.js 22+, and the two throwaway testnet wallets in
`.keys/wallets.json` funded with tQDAY (gas) and tUSD8 from the QDay
faucet. Keys are read from that file by the scripts and are never printed
or committed (`.keys/` is git-ignored).

```bash
npm install                 # ethers + solc (already in package.json)
node scripts/compile.js     # -> build/EscrowPay.json (must report 0 errors)
node scripts/deploy.js      # -> build/deployment.json (address + tx hash)
node scripts/e2e.js         # full on-chain demo; save as evidence:
node scripts/e2e.js | tee build/e2e-run.log
```

Web interface: fill the deployed contract address into the `CONFIG` block
at the top of `web/index.html`, then open the file in a browser with an
EVM wallet (or serve it with any static file server). The page prompts a
switch to chain 44005.

## Security notes

- **Non-custodial by construction**: no owner/admin, no upgrade path, no
  sweep function. The contract can only move escrowed funds to the payee
  (release) or back to the payer (cancel/refund).
- **Checks-effects-interactions** ordering in every state-changing
  function, plus an inline reentrancy guard on all functions that move
  tokens.
- **Token transfer return values are checked** (`require(... == true)`)
  on every `transfer` / `transferFrom`.
- **Role checks**: only the escrow's payee can mark delivery; only its
  payer can release, cancel, or refund.
- Testnet only: wallets are throwaway, tokens are test tokens with no
  real-world value.

## Roadmap

- Milestone-based escrows (split one job into staged releases)
- Optional arbiter role for disputed deliveries
- EIP-2612 permit flow so creating an escrow takes one signature instead
  of approve + create
- Subgraph / event indexer for a full escrow history view

## License

MIT
