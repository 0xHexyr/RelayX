# Where everything goes, and how frontend connects to backend

"Backend" here means the smart contracts (there's no server) plus one
off-chain script — the keeper — that has to run somewhere for the vault's
timers to actually advance. Four things need wiring together, in this order.

## The four pieces

1. **VaultFactory** — deployed once. Everyone's frontend points at the same
   factory address. Individual vaults are created FROM the frontend, not by
   running a deploy script per vault.
2. **InheritanceVault instances** — one per user, created by calling
   `factory.createVault(...)`. Never deployed directly, never has its own
   config file — the frontend looks its address up dynamically per connected
   wallet via `factory.vaultsOwnedBy(address)`.
3. **VaultPriceReader** (optional) — deployed once if you want the FTSO USD
   estimate. Independent of the factory; skip it and the UI just omits the
   USD figure.
4. **keeper.js** — the one actual "server" in this project. Nothing calls
   `markWarning()` / `markTriggered()` / `finalize()` automatically on-chain;
   something has to poll and call them. This script does that. It needs to
   run continuously somewhere (your laptop during the demo is fine; a cheap
   VPS or a cron-triggered serverless function is fine post-hackathon).

## Step-by-step: connecting it all

```
# 1. Deploy the factory (once)
cp .env.example .env    # fill in DEPLOYER_PRIVATE_KEY, funded via Coston2 faucet
node deploy-factory.js
# -> prints a factory address, writes deployed-factory.json

# 2. Point the frontend at it
cd web
cp .env.local.example .env.local
# paste the factory address into VITE_FACTORY_ADDRESS
# paste an FXRP token address (from the Coston2 faucet) into VITE_FXRP_ADDRESS
npm install
npm run dev

# 3. Point the keeper at it (separate terminal, back in repo root)
# add to the SAME .env from step 1:
#   FACTORY_ADDRESS=<the address from step 1>
#   KEEPER_PRIVATE_KEY=<any funded wallet — doesn't need to be the deployer>
node keeper.js
# leave this running — it polls every 30s and drives every vault's state
# machine forward. For a demo, `node keeper.js --once` right when you want
# a transition to happen is more predictable than waiting on the poll loop.

# 4. Create a vault
# open the running frontend, connect a wallet, go to the Setup tab, fill in
# beneficiaries/guardians/periods, click Create vault, then approve + deposit
```

## Why this order matters

The keeper needs `FACTORY_ADDRESS` to know which vaults exist — it reads
`factory.allVaults()` every tick. If you deploy a new factory later (e.g.
redeploying after a contract change), the keeper's `.env` and the frontend's
`.env.local` both need updating to the new address, or they'll be watching
different sets of vaults than the ones you're actually creating.

## No API key anywhere

- **FTSO price reads** — free, resolved via `ContractRegistry.getFtsoV2()`
  inside `VaultPriceReader.sol`. No key to request.
- **Wallet connection** — wagmi's `injected()` connector talks directly to
  whatever wallet extension is in the browser. No key needed for MVP.
- **FDC** — not implemented (cut from MVP). If revived, this is the one
  piece that does need its own endpoint/attestation setup — flag it
  explicitly if you build it back in.

The only actual secret in the whole stack is a private key — the deployer's
and the keeper's, both in the root `.env`, both gitignored, both fine to be
fresh testnet-only wallets holding nothing but a bit of C2FLR for gas.

## File map

```
/deploy-factory.js        deploys VaultFactory once → deployed-factory.json
/deploy.js                (legacy) single-vault deploy — superseded by the
                           factory + Setup tab flow, kept for reference
/keeper.js                the "backend" — run continuously
/.env                     DEPLOYER_PRIVATE_KEY, KEEPER_PRIVATE_KEY,
                           FACTORY_ADDRESS (added after step 1)
/web/.env.local           VITE_FACTORY_ADDRESS, VITE_FXRP_ADDRESS,
                           VITE_PRICE_READER_ADDRESS (optional), VITE_RPC_URL
/web/src/abi/*.json       ABIs — regenerate via `node compile.js` then
                           `cp artifacts/*.json web/src/abi/` after any
                           contract change
```

## .gitignore

```
.env
web/.env.local
deployed.json
deployed-factory.json
artifacts/
node_modules/
```

Never commit a private key, even a testnet-only one.
