// keeper.js — the actual "backend" for this project.
//
// Blockchains don't have cron jobs. markWarning(), markTriggered(), and
// finalize() on InheritanceVault are all deliberately permissionless (see
// the contract comments) specifically so something like this can call them
// — but *something* still has to call them, on a schedule, watching every
// deployed vault. That's what this script is.
//
// This is NOT a custodian: it never touches funds, never signs on anyone's
// behalf, and calling these functions early is impossible (each checks its
// own block.timestamp requirement) — the keeper can only ever push a vault
// forward exactly on schedule, never early, never on funds it controls.
// If this script goes down entirely, the worst case is a vault sits past
// its deadline until someone (anyone) calls the function manually — it does
// not lose funds or skip a state.
//
// Run: node keeper.js   (polls forever, Ctrl+C to stop)
// For an actual hackathon demo, running this once via `node keeper.js --once`
// right when you want a transition to happen is usually more predictable
// than leaving it polling in the background.

require("dotenv").config();
const { ethers } = require("ethers");
const factoryArtifact = require("./artifacts/VaultFactory.json");
const vaultArtifact = require("./artifacts/InheritanceVault.json");

const RPC_URL = process.env.RPC_URL || "https://coston2-api.flare.network/ext/C/rpc";
const FACTORY_ADDRESS = process.env.FACTORY_ADDRESS;
const POLL_INTERVAL_MS = Number(process.env.KEEPER_POLL_MS || 30_000);
const RUN_ONCE = process.argv.includes("--once");

if (!FACTORY_ADDRESS) {
  throw new Error("Set FACTORY_ADDRESS in .env — the deployed VaultFactory address");
}
if (!process.env.KEEPER_PRIVATE_KEY) {
  throw new Error(
    "Set KEEPER_PRIVATE_KEY in .env — any funded wallet works, these calls " +
    "don't need special permissions, they just need someone to pay the gas"
  );
}

const provider = new ethers.JsonRpcProvider(RPC_URL);
const wallet = new ethers.Wallet(process.env.KEEPER_PRIVATE_KEY, provider);

const State = { Active: 0, Warning: 1, Triggered: 2, Finalized: 3 };

async function tick() {
  const factory = new ethers.Contract(FACTORY_ADDRESS, factoryArtifact.abi, provider);
  const count = await factory.allVaultsCount();
  console.log(`[${new Date().toISOString()}] checking ${count} vault(s)`);

  for (let i = 0; i < count; i++) {
    const addr = await factory.allVaults(i);
    const vault = new ethers.Contract(addr, vaultArtifact.abi, wallet);

    let state;
    try {
      state = Number(await vault.state());
    } catch (e) {
      console.log(`  ${addr}: read failed (${e.message}), skipping`);
      continue;
    }

    if (state === State.Finalized) continue; // nothing left to do, ever

    // Deliberately NOT gating on an off-chain deadline comparison here.
    // Comparing our own clock (or even provider.getBlock("latest")) against
    // the vault's nextDeadline() looked reasonable but reads through
    // ethers' internal block-caching layer, which can return a stale
    // "latest" block for longer than expected — a keeper making decisions
    // on that stale read would skip transitions that are actually already
    // due, exactly the bug this comment used to have before it was caught
    // by test/keeper.js. Optimistically attempt the transition instead —
    // the contract's own block.timestamp check inside markWarning /
    // markTriggered / finalize is the real source of truth, and calling
    // too early just reverts cheaply. Never a source of incorrect behavior,
    // only of occasional wasted gas on a rejected call.
    try {
      if (state === State.Active) {
        console.log(`  ${addr}: attempting markWarning()`);
        await (await vault.markWarning()).wait();
        console.log(`  ${addr}: -> Warning`);
      } else if (state === State.Warning) {
        console.log(`  ${addr}: attempting markTriggered()`);
        await (await vault.markTriggered()).wait();
        console.log(`  ${addr}: -> Triggered`);
      } else if (state === State.Triggered) {
        console.log(`  ${addr}: attempting finalize()`);
        await (await vault.finalize()).wait();
        console.log(`  ${addr}: -> Finalized`);
      }
    } catch (e) {
      // Expected and routine: either the deadline hasn't passed yet
      // (TooEarly) or someone checked in / guardians cancelled between our
      // read and our transaction landing. Neither is a bug.
      console.log(`  ${addr}: not due or raced with an update (${e.shortMessage || e.message}) — safe to ignore`);
    }
  }
}

async function main() {
  console.log("Keeper starting. Factory:", FACTORY_ADDRESS, "Keeper wallet:", wallet.address);
  await tick();
  if (RUN_ONCE) {
    console.log("Ran once, exiting (--once flag set).");
    return;
  }
  setInterval(tick, POLL_INTERVAL_MS);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
