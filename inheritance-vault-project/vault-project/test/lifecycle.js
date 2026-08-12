// Standalone lifecycle test — runs against a live `npx hardhat node` instance
// via plain ethers, deploying the artifacts produced by compile.js. This
// sidesteps hardhat's own compile task (blocked by network egress rules in
// this sandbox for downloading the solc binary) while still exercising the
// real deployed bytecode on a real EVM.
//
// Run: node test/lifecycle.js   (with `npx hardhat node` already running)

const { ethers } = require("ethers");
const vaultArtifact = require("../artifacts/InheritanceVault.json");
const tokenArtifact = require("../artifacts/MockToken.json");

const provider = new ethers.JsonRpcProvider("http://127.0.0.1:8545");

let failures = 0;
function assert(cond, msg) {
  if (!cond) {
    failures++;
    console.log("  FAIL:", msg);
  } else {
    console.log("  ok:", msg);
  }
}

async function increaseTime(seconds) {
  await provider.send("evm_increaseTime", [seconds]);
  await provider.send("evm_mine", []);
}

async function main() {
  const signers = [];
  for (let i = 0; i < 8; i++) {
    signers.push(await provider.getSigner(i));
  }
  const [owner, guardian1, guardian2, wife, son, charity, stranger] = signers;
  const ownerAddr = await owner.getAddress();
  const guardian1Addr = await guardian1.getAddress();
  const guardian2Addr = await guardian2.getAddress();
  const wifeAddr = await wife.getAddress();
  const sonAddr = await son.getAddress();
  const charityAddr = await charity.getAddress();

  console.log("\n== Deploy MockToken ==");
  const TokenFactory = new ethers.ContractFactory(
    tokenArtifact.abi,
    tokenArtifact.bytecode,
    owner
  );
  const token = await TokenFactory.deploy();
  await token.waitForDeployment();
  console.log("  token at", await token.getAddress());

  console.log("\n== Deploy InheritanceVault ==");
  const INACTIVITY = 100; // seconds, compressed for test speed
  const WARNING = 50;
  const GRACE = 30;

  const VaultFactory = new ethers.ContractFactory(
    vaultArtifact.abi,
    vaultArtifact.bytecode,
    owner
  );
  const vault = await VaultFactory.deploy(
    ownerAddr,
    await token.getAddress(),
    INACTIVITY,
    WARNING,
    GRACE,
    [guardian1Addr, guardian2Addr],
    2 // 2-of-2 guardian threshold
  );
  await vault.waitForDeployment();
  const vaultAddr = await vault.getAddress();
  console.log("  vault at", vaultAddr);

  console.log("\n== Configure beneficiaries: wife 60%, son 25%, charity 15% ==");
  await (
    await vault.setBeneficiaries([
      [wifeAddr, 6000],
      [sonAddr, 2500],
      [charityAddr, 1500],
    ])
  ).wait();
  const bens = await vault.beneficiaries();
  assert(bens.length === 3, "3 beneficiaries stored");

  console.log("\n== Reject bad bps sum ==");
  try {
    await (
      await vault.setBeneficiaries([
        [wifeAddr, 6000],
        [sonAddr, 2500],
      ])
    ).wait();
    assert(false, "should have reverted on bps != 10000");
  } catch (e) {
    assert(/BadBps|revert/i.test(e.message), "reverted on bad bps sum");
  }
  // restore valid config after the failed attempt
  await (
    await vault.setBeneficiaries([
      [wifeAddr, 6000],
      [sonAddr, 2500],
      [charityAddr, 1500],
    ])
  ).wait();

  console.log("\n== Deposit 10,000 tokens ==");
  const amount = ethers.parseEther("10000");
  await (await token.connect(owner).approve(vaultAddr, amount)).wait();
  await (await vault.connect(owner).deposit(amount)).wait();
  assert(
    (await token.balanceOf(vaultAddr)) === amount,
    "vault holds 10,000 tokens"
  );

  console.log("\n== Config locked once past Active is attempted mid-cycle (sanity: still Active now) ==");
  assert((await vault.state()) === 0n, "state is Active (0)");

  console.log("\n== markWarning too early reverts ==");
  try {
    await (await vault.markWarning()).wait();
    assert(false, "should revert before inactivity period elapses");
  } catch (e) {
    assert(/TooEarly|revert/i.test(e.message), "reverted: too early for warning");
  }

  console.log("\n== Fast-forward past inactivity period -> Warning ==");
  await increaseTime(INACTIVITY + 1);
  await (await vault.connect(stranger).markWarning()).wait(); // permissionless keeper call
  assert((await vault.state()) === 1n, "state is Warning (1)");

  console.log("\n== Owner checks in during Warning -> back to Active ==");
  await (await vault.connect(owner).checkIn()).wait();
  assert((await vault.state()) === 0n, "state back to Active (0) after check-in");

  console.log("\n== Full trigger path: Active -> Warning -> Triggered ==");
  await increaseTime(INACTIVITY + 1);
  await (await vault.connect(stranger).markWarning()).wait();
  await increaseTime(WARNING + 1);
  await (await vault.connect(stranger).markTriggered()).wait();
  assert((await vault.state()) === 2n, "state is Triggered (2)");

  console.log("\n== Config change attempt while Triggered must revert ==");
  try {
    await (
      await vault.setBeneficiaries([[wifeAddr, 10000]])
    ).wait();
    assert(false, "should revert — config locked outside Active");
  } catch (e) {
    assert(/WrongState|revert/i.test(e.message), "reverted: config locked in Triggered state");
  }

  console.log("\n== Guardian quorum cancels the trigger (Alice was just on vacation) ==");
  await (await vault.connect(guardian1).voteCancel()).wait();
  assert((await vault.state()) === 2n, "still Triggered after 1-of-2 votes");
  await (await vault.connect(guardian2).voteCancel()).wait();
  assert((await vault.state()) === 0n, "state back to Active (0) after 2-of-2 guardian cancel");

  console.log("\n== Re-trigger: a fresh trigger cycle gets its own cancel allowance ==");
  await increaseTime(INACTIVITY + 1);
  await (await vault.connect(stranger).markWarning()).wait();
  await increaseTime(WARNING + 1);
  await (await vault.connect(stranger).markTriggered()).wait();
  assert((await vault.state()) === 2n, "state is Triggered (2) again");
  // markTriggered() resets cancelUsedThisTrigger, so this trigger cycle can
  // be cancelled again — the one-shot bound applies per cycle, not globally.
  await (await vault.connect(guardian1).voteCancel()).wait();
  await (await vault.connect(guardian2).voteCancel()).wait();
  assert((await vault.state()) === 0n, "guardians cancelled the second trigger cycle too");

  console.log("\n== Third trigger cycle: run it to Triggered and leave it uncancelled ==");
  await increaseTime(INACTIVITY + 1);
  await (await vault.connect(stranger).markWarning()).wait();
  await increaseTime(WARNING + 1);
  await (await vault.connect(stranger).markTriggered()).wait();
  assert((await vault.state()) === 2n, "state is Triggered (2) for the finalize test below");

  console.log("\n== Finalize before grace period elapses reverts ==");
  try {
    await (await vault.finalize()).wait();
    assert(false, "should revert before grace period elapses");
  } catch (e) {
    assert(/TooEarly|revert/i.test(e.message), "reverted: too early to finalize");
  }

  console.log("\n== Fast-forward past grace period -> Finalize ==");
  await increaseTime(GRACE + 1);
  await (await vault.connect(stranger).finalize()).wait(); // permissionless
  assert((await vault.state()) === 3n, "state is Finalized (3)");

  console.log("\n== Beneficiaries claim their shares ==");
  const wifeClaimable = await vault.claimableAmount(wifeAddr);
  const sonClaimable = await vault.claimableAmount(sonAddr);
  const charityClaimable = await vault.claimableAmount(charityAddr);
  assert(wifeClaimable === (amount * 6000n) / 10000n, "wife claimable = 60% of 10,000");
  assert(sonClaimable === (amount * 2500n) / 10000n, "son claimable = 25% of 10,000");
  assert(charityClaimable === (amount * 1500n) / 10000n, "charity claimable = 15% of 10,000");

  await (await vault.connect(wife).claim()).wait();
  assert((await token.balanceOf(wifeAddr)) === wifeClaimable, "wife received her share");

  console.log("\n== Double-claim reverts ==");
  try {
    await (await vault.connect(wife).claim()).wait();
    assert(false, "should revert on double claim");
  } catch (e) {
    assert(/AlreadyClaimed|revert/i.test(e.message), "reverted: already claimed");
  }

  console.log("\n== Non-beneficiary claim reverts ==");
  try {
    await (await vault.connect(stranger).claim()).wait();
    assert(false, "should revert — stranger is not a beneficiary");
  } catch (e) {
    assert(/NotABeneficiary|revert/i.test(e.message), "reverted: not a beneficiary");
  }

  await (await vault.connect(son).claim()).wait();
  await (await vault.connect(charity).claim()).wait();
  assert((await token.balanceOf(sonAddr)) === sonClaimable, "son received his share");
  assert(
    (await token.balanceOf(charityAddr)) === charityClaimable,
    "charity received its share"
  );

  console.log(
    failures === 0
      ? "\nALL CHECKS PASSED"
      : `\n${failures} CHECK(S) FAILED`
  );
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
