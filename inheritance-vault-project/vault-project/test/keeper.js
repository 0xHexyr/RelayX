// Runs the keeper's tick() logic directly (not via its own process) against
// a local vault, to prove the polling logic actually drives the state
// machine end-to-end without any of the manual mark*/finalize calls that
// test/lifecycle.js uses.

const { ethers } = require("ethers");
const factoryArtifact = require("../artifacts/VaultFactory.json");
const vaultArtifact = require("../artifacts/InheritanceVault.json");
const tokenArtifact = require("../artifacts/MockToken.json");

const provider = new ethers.JsonRpcProvider("http://127.0.0.1:8545");

let failures = 0;
function assert(cond, msg) {
  if (!cond) { failures++; console.log("  FAIL:", msg); }
  else console.log("  ok:", msg);
}

async function increaseTime(seconds) {
  await provider.send("evm_increaseTime", [seconds]);
  await provider.send("evm_mine", []);
  // ethers v6's JsonRpcProvider caches recent RPC results for a short window
  // to dedupe concurrent identical requests. That's invisible in normal use
  // (block times are ~2s on real networks) but in a tight local test loop,
  // consecutive evm_increaseTime/evm_mine calls can land inside that cache
  // window and the next read/tx gets evaluated against a stale cached
  // "latest" block. A short pause here is a test-harness accommodation for
  // that, not something the real keeper needs — a real 30s poll interval
  // against Coston2 is far outside any such cache window.
  await new Promise((r) => setTimeout(r, 300));
}

const State = { Active: 0, Warning: 1, Triggered: 2, Finalized: 3 };

// Mirrors keeper.js's tick() logic: no off-chain time comparison, just
// optimistically attempt the transition and let the contract's own
// block.timestamp check accept or reject it.
async function keeperTick(factory, keeperWallet) {
  const count = await factory.allVaultsCount();
  for (let i = 0; i < count; i++) {
    const addr = await factory.allVaults(i);
    const vault = new ethers.Contract(addr, vaultArtifact.abi, keeperWallet);
    const state = Number(await vault.state());
    if (state === State.Finalized) continue;
    try {
      if (state === State.Active) await (await vault.markWarning()).wait();
      else if (state === State.Warning) await (await vault.markTriggered()).wait();
      else if (state === State.Triggered) await (await vault.finalize()).wait();
    } catch (e) {
      const block = await provider.getBlock("latest");
      console.log(`    [debug] tick call reverted: ${e.shortMessage || e.message} | data: ${e.data || e.info?.error?.data} | block.timestamp at revert time=${block.timestamp}`);
    }
  }
}

async function main() {
  const signers = [];
  for (let i = 0; i < 6; i++) signers.push(await provider.getSigner(i));
  const [owner, keeper, guardian1, wife, son, stranger] = signers;
  const wifeAddr = await wife.getAddress();
  const sonAddr = await son.getAddress();
  const guardian1Addr = await guardian1.getAddress();

  const TokenFactory = new ethers.ContractFactory(tokenArtifact.abi, tokenArtifact.bytecode, owner);
  const token = await TokenFactory.deploy();
  await token.waitForDeployment();

  const FactoryFactory = new ethers.ContractFactory(factoryArtifact.abi, factoryArtifact.bytecode, owner);
  const factory = await FactoryFactory.deploy();
  await factory.waitForDeployment();

  const INACTIVITY = 100, WARNING = 50, GRACE = 30;
  const tx = await factory.connect(owner).createVault(
    await token.getAddress(), INACTIVITY, WARNING, GRACE, [guardian1Addr], 1
  );
  const receipt = await tx.wait();
  const event = receipt.logs.map(l => { try { return factory.interface.parseLog(l); } catch { return null; } }).find(e => e?.name === "VaultCreated");
  const vaultAddr = event.args.vault;
  const vault = new ethers.Contract(vaultAddr, vaultArtifact.abi, owner);

  console.log("\n== Configure and fund the vault ==");
  await (await vault.setBeneficiaries([[wifeAddr, 7000], [sonAddr, 3000]])).wait();
  const amount = ethers.parseEther("5000");
  await (await token.approve(vaultAddr, amount)).wait();
  await (await vault.deposit(amount)).wait();

  console.log("\n== Keeper tick while still Active: does nothing (contract rejects early call) ==");
  await keeperTick(factory, keeper);
  assert((await vault.state()) === 0n, "still Active — TooEarly revert correctly swallowed, no state change");

  console.log("\n== Fast-forward past inactivity period, keeper drives Active -> Warning ==");
  await increaseTime(INACTIVITY + 1);
  const blockCheck = await provider.getBlock("latest");
  const deadlineCheck = await vault.nextDeadline();
  console.log(`    [debug] after increaseTime: block.timestamp=${blockCheck.timestamp}, vault.nextDeadline()=${deadlineCheck}, diff=${blockCheck.timestamp - Number(deadlineCheck)}`);
  await keeperTick(factory, keeper);
  assert((await vault.state()) === 1n, "keeper moved vault to Warning without any manual call");

  console.log("\n== Fast-forward past warning period, keeper drives Warning -> Triggered ==");
  await increaseTime(WARNING + 1);
  await keeperTick(factory, keeper);
  assert((await vault.state()) === 2n, "keeper moved vault to Triggered");

  console.log("\n== Fast-forward past grace period, keeper drives Triggered -> Finalized ==");
  await increaseTime(GRACE + 1);
  await keeperTick(factory, keeper);
  assert((await vault.state()) === 3n, "keeper finalized the vault");

  console.log("\n== Keeper tick on a Finalized vault: no-op, doesn't revert or loop forever ==");
  await keeperTick(factory, keeper);
  assert((await vault.state()) === 3n, "still Finalized — keeper correctly skips finalized vaults");

  console.log("\n== Beneficiaries can claim after keeper-driven finalize ==");
  await (await vault.connect(wife).claim()).wait();
  assert((await token.balanceOf(wifeAddr)) === (amount * 7000n) / 10000n, "wife claimed correctly after keeper-driven finalize");

  console.log(failures === 0 ? "\nALL CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
