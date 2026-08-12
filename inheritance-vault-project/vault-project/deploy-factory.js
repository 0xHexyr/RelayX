// Deploy VaultFactory to Coston2. This is the ONE contract deployment step —
// individual InheritanceVault instances get created afterward by users
// clicking "Create vault" in the frontend's Setup tab (which calls
// factory.createVault(...) directly, no further deploy scripts needed).
//
// Setup: same .env as deploy.js — DEPLOYER_PRIVATE_KEY, funded with C2FLR
// from https://faucet.flare.network/coston2.
//
// Run: node deploy-factory.js
//
// Does NOT run in the sandbox that built it — coston2-api.flare.network
// isn't on this environment's allowlist. Run from your own machine.

const fs = require("fs");
const path = require("path");
require("dotenv").config();
const { ethers } = require("ethers");

const factoryArtifact = require("./artifacts/VaultFactory.json");

async function main() {
  if (!process.env.DEPLOYER_PRIVATE_KEY) {
    throw new Error("Set DEPLOYER_PRIVATE_KEY in .env");
  }

  const provider = new ethers.JsonRpcProvider("https://coston2-api.flare.network/ext/C/rpc");
  const wallet = new ethers.Wallet(process.env.DEPLOYER_PRIVATE_KEY, provider);
  console.log("Deploying from", wallet.address);

  const balance = await provider.getBalance(wallet.address);
  console.log("C2FLR balance:", ethers.formatEther(balance));
  if (balance === 0n) {
    console.warn("Warning: 0 C2FLR — fund the wallet first at https://faucet.flare.network/coston2");
  }

  const factory = new ethers.ContractFactory(factoryArtifact.abi, factoryArtifact.bytecode, wallet);
  const deployed = await factory.deploy();
  await deployed.waitForDeployment();
  const address = await deployed.getAddress();

  console.log("\nVaultFactory deployed at:", address);
  console.log("Explorer:", `https://coston2-explorer.flare.network/address/${address}`);

  fs.writeFileSync(
    path.join(__dirname, "deployed-factory.json"),
    JSON.stringify({ address, network: "coston2", chainId: 114 }, null, 2)
  );

  console.log("\nNext steps:");
  console.log("1. Copy this address into web/.env.local as VITE_FACTORY_ADDRESS");
  console.log("2. Copy this address into .env as FACTORY_ADDRESS (for keeper.js)");
  console.log("3. Run the keeper: node keeper.js");
  console.log("4. npm run dev in web/ and create your first vault from the Setup tab");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
