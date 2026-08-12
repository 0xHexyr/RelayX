# Inheritance Vault — Phase 1–2 build

## What's here

- **`InheritanceVault.sol`** — the core contract. State machine (Active → Warning → Triggered → Finalized), M-of-N guardian cancel, bounded to one cancel per trigger cycle, config locked outside Active, pull-based beneficiary claims.
- **`MockToken.sol`** — stand-in for FXRP for local testing.
- **`test/lifecycle.js`** — full end-to-end run through every phase, including the failure paths (bad bps sum, too-early state transitions, double-claim, non-beneficiary claim). All checks pass on a real local EVM.
- **`vault-ui.jsx`** — the three-state owner UI (Active/Warning/Triggered) plus the beneficiary claim screen.

## A real bug the tests caught

First version of `voteCancel` tracked votes in a flat `mapping(address => bool)`. It worked for the *first* trigger cycle, but a guardian who'd already voted once could never vote again — the flag just stayed `true` forever, silently breaking guardian cancel on every subsequent trigger. The lifecycle test caught it because it deliberately re-triggers the vault twice, not just once. Fixed by scoping votes to a `cancelRound` that increments every time the vault enters `Triggered`, rather than trying to clear the mapping (which would need iterating every guardian).

This is exactly why Phase 1 tests should exercise the full cycle at least twice, not just once — a single-trigger test would have shipped this bug straight into a demo.

## Why the network sandbox note

Compiling here didn't go through `npx hardhat compile` — this sandbox's network allowlist blocks `binaries.soliditylang.org`, which is where Hardhat normally downloads the solc binary from. Worked around it with the `solc` npm package (pure JS compiler, installs fine from the npm registry) and a small `compile.js` that writes ABI + bytecode straight to `artifacts/`. Tests then deploy that bytecode via plain `ethers` against a `hardhat node` instance. On your own machine with normal internet access, standard `npx hardhat compile` / `npx hardhat test` will work fine — this workaround is sandbox-specific, not a project requirement.

## Where each build-order phase stands

- **Phase 1 (state machine)** — done, tested.
- **Phase 2 (guardian safety layer)** — done, tested, one real bug found and fixed.
- **Phase 3 (distribution & claim)** — contract side done (pull-based `claim()`), UI mockup done. Not yet wired: an actual wallet connection (e.g. wagmi/viem) in the UI — right now it's a static mock with simulated state transitions for demoing the flow.
- **Phase 4 (FTSO price display)** — not started. The vault UI has a placeholder "≈ $30,700" that needs to become a real FTSO feed read.
- **Phase 5 (polish/demo narrative)** — the three-state visuals and "Extend protection" flow exist in the mockup; still need to connect them to live contract reads instead of local component state.
- **Coston2 deployment** — `deploy.js` is written and sanity-checked (fails cleanly without config), but hasn't actually run against Coston2 — this sandbox's network allowlist doesn't include `coston2-api.flare.network`. Run it from your own machine; see below.

## Running the frontend

The `web/` folder is a real, buildable Vite + React + wagmi app — not a mockup. It's a full four-tab flow now: **My vault** (owner dashboard), **Setup** (create + configure + fund your vault), **Guardian** (vote to cancel a trigger on any vault you guard), **Claim** (beneficiary claim screen). Everything's been built and dev-server-tested end to end.

**See CONFIG_MAP.md for the full connection walkthrough** — deploy the factory once, point the frontend at it, run the keeper, then create a vault from the UI.

Quick version:
```
node deploy-factory.js          # once — deploys VaultFactory
cd web && cp .env.local.example .env.local   # fill in VITE_FACTORY_ADDRESS, VITE_FXRP_ADDRESS
npm install && npm run dev
# in another terminal, back at the repo root:
node keeper.js                  # drives every vault's timers forward — leave running
```

Note: `vault-ui.jsx` (shared earlier) is the **design mockup** — three states simulated with fake local data. `web/src/App.jsx` is the **real connected app**.

## Deploying to Coston2

1. `cp .env.example .env` and fill in `DEPLOYER_PRIVATE_KEY` — use a fresh testnet-only wallet, never a real one.
2. Get testnet C2FLR and FXRP from the Coston2 faucet: https://faucet.flare.network/coston2 — Coston2 gives you testnet FXRP directly, no minting flow needed. Put the FXRP address it gives you into `.env` as `FXRP_ADDRESS`. FAssets uses a dynamic contract registry, so don't hardcode an address from documentation or an old deployment — always use what the faucet/registry gives you at the time.
3. Set `GUARDIAN_ADDRESSES` (comma-separated) and `GUARDIAN_THRESHOLD` in `.env`.
4. `npm install` then `node deploy.js`. It writes `deployed.json` with the deployed address — that's what the UI should read from once it's wired to a live contract.

## Next concrete steps, in order

1. ~~Deploy `InheritanceVault` + a real FXRP FAsset reference to Flare testnet (Coston2).~~ Script ready — run it from a machine with access to Coston2's RPC.
2. Wire the UI to the deployed contract with wagmi/viem — replace the `useState` phase toggles in `vault-ui.jsx` with real reads of `state()`, `nextDeadline()`, `claimableAmount()`.
3. Add the FTSO price read for the "estimated value" line.
4. Write the guardian-view screen (currently just a "simulate cancel" button in the mockup) so a guardian can actually see and vote on a live trigger.
5. Rehearse the full demo path end to end at least twice, exactly like the test script does — deposit → check-in → force-trigger → guardian cancel → re-trigger → finalize → claim.
