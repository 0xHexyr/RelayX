// Deploy InheritanceVault to Flare Coston2 testnet.
//
// Setup:
//   1. cp .env.example .env, then fill in DEPLOYER_PRIVATE_KEY
//      (a fresh testnet-only wallet — never your real one).
//   2. Fund that wallet with C2FLR from the Coston2 faucet:
//      https://faucet.flare.network/coston2
//   3. Get testnet FXRP directly from the same faucet (no minting needed
//      on Coston2), and set FXRP_ADDRESS below to the token address it gives
//      you. FAssets uses a dynamic contract registry — don't hardcode an
//      AssetManager or FXRP address from anywhere except your own faucet
//      output or the live registry, addresses do change between deployments.
//   4. node deploy.js
//
// This script does NOT run in the sandbox that built it — Coston2's RPC
// (coston2-api.flare.network) isn't on this environment's network allowlist.
// Run it from your own machine.

const fs = require("fs");
const path = require("path");
require("dotenv").config();
const { ethers } = require("ethers");

const vaultArtifact = require("./artifacts/InheritanceVault.json");

// ---- Fill these in for your demo ----
const FXRP_ADDRESS = process.env.FXRP_ADDRESS || ""; // from the Coston2 faucet
const INACTIVITY_PERIOD_SECONDS = 90 * 24 * 60 * 60; // 90 days
const WARNING_PERIOD_SECONDS = 14 * 24 * 60 * 60; // 14 days
const GRACE_PERIOD_SECONDS = 14 * 24 * 60 * 60; // 14 days
const GUARDIANS = (process.env.GUARDIAN_ADDRESSES || "").split(",").filter(Boolean);
const GUARDIAN_THRESHOLD = Number(process.env.GUARDIAN_THRESHOLD || "1");
// --------------------------------------

async function main() {
  if (!process.env.DEPLOYER_PRIVATE_KEY) {
    throw new Error("Set DEPLOYER_PRIVATE_KEY in .env");
  }
  if (!FXRP_ADDRESS) {
    throw new Error("Set FXRP_ADDRESS in .env — get it from the Coston2 faucet output");
  }
  if (GUARDIANS.length === 0) {
    throw new Error("Set GUARDIAN_ADDRESSES in .env (comma-separated)");
  }

  const provider = new ethers.JsonRpcProvider("https://coston2-api.flare.network/ext/C/rpc");
  const wallet = new ethers.Wallet(process.env.DEPLOYER_PRIVATE_KEY, provider);
  console.log("Deploying from", wallet.address);

  const balance = await provider.getBalance(wallet.address);
  console.log("C2FLR balance:", ethers.formatEther(balance));
  if (balance === 0n) {
    console.warn("Warning: wallet has 0 C2FLR — get testnet funds from https://faucet.flare.network/coston2 first");
  }

  const factory = new ethers.ContractFactory(vaultArtifact.abi, vaultArtifact.bytecode, wallet);
  const vault = await factory.deploy(
    wallet.address, // owner — change if deploying on behalf of someone else
    FXRP_ADDRESS,
    INACTIVITY_PERIOD_SECONDS,
    WARNING_PERIOD_SECONDS,
    GRACE_PERIOD_SECONDS,
    GUARDIANS,
    GUARDIAN_THRESHOLD
  );
  await vault.waitForDeployment();
  const address = await vault.getAddress();

  console.log("\nInheritanceVault deployed at:", address);
  console.log("Explorer:", `https://coston2-explorer.flare.network/address/${address}`);

  fs.writeFileSync(
    path.join(__dirname, "deployed.json"),
    JSON.stringify({ address, fxrp: FXRP_ADDRESS, network: "coston2", chainId: 114 }, null, 2)
  );
  console.log("\nWrote deployed.json — the UI reads this to know which contract to talk to.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
