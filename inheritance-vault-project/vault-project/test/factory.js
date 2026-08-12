const { ethers } = require("ethers");
const factoryArtifact = require("../artifacts/VaultFactory.json");
const tokenArtifact = require("../artifacts/MockToken.json");
const vaultArtifact = require("../artifacts/InheritanceVault.json");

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

async function main() {
  const signers = [];
  for (let i = 0; i < 6; i++) signers.push(await provider.getSigner(i));
  const [alice, bob, aliceGuardian, bobGuardian, wife, son] = signers;
  const aliceAddr = await alice.getAddress();
  const bobAddr = await bob.getAddress();
  const aliceGuardianAddr = await aliceGuardian.getAddress();
  const bobGuardianAddr = await bobGuardian.getAddress();
  const wifeAddr = await wife.getAddress();
  const sonAddr = await son.getAddress();

  console.log("\n== Deploy MockToken + VaultFactory ==");
  const TokenFactory = new ethers.ContractFactory(tokenArtifact.abi, tokenArtifact.bytecode, alice);
  const token = await TokenFactory.deploy();
  await token.waitForDeployment();

  const FactoryFactory = new ethers.ContractFactory(factoryArtifact.abi, factoryArtifact.bytecode, alice);
  const factory = await FactoryFactory.deploy();
  await factory.waitForDeployment();
  console.log("  factory at", await factory.getAddress());

  console.log("\n== Alice creates a vault via the factory ==");
  const aliceTx = await factory.connect(alice).createVault(
    await token.getAddress(),
    100, 50, 30,
    [aliceGuardianAddr],
    1
  );
  const aliceReceipt = await aliceTx.wait();
  const aliceCreatedEvent = aliceReceipt.logs
    .map((l) => { try { return factory.interface.parseLog(l); } catch { return null; } })
    .find((e) => e && e.name === "VaultCreated");
  const aliceVaultAddr = aliceCreatedEvent.args.vault;
  assert(!!aliceVaultAddr, "Alice's vault was created and address emitted");

  console.log("\n== Bob creates a separate vault via the same factory ==");
  const bobTx = await factory.connect(bob).createVault(
    await token.getAddress(),
    200, 60, 40,
    [bobGuardianAddr],
    1
  );
  const bobReceipt = await bobTx.wait();
  const bobCreatedEvent = bobReceipt.logs
    .map((l) => { try { return factory.interface.parseLog(l); } catch { return null; } })
    .find((e) => e && e.name === "VaultCreated");
  const bobVaultAddr = bobCreatedEvent.args.vault;
  assert(!!bobVaultAddr && bobVaultAddr !== aliceVaultAddr, "Bob's vault was created at a different address");

  console.log("\n== Registry: vaultsOwnedBy is correct per-owner, not shared ==");
  const aliceVaults = await factory.vaultsOwnedBy(aliceAddr);
  const bobVaults = await factory.vaultsOwnedBy(bobAddr);
  assert(aliceVaults.length === 1 && aliceVaults[0] === aliceVaultAddr, "Alice owns exactly her own vault");
  assert(bobVaults.length === 1 && bobVaults[0] === bobVaultAddr, "Bob owns exactly his own vault");

  console.log("\n== Registry: vaultsGuardedBy resolves correctly ==");
  const aliceGuardianVaults = await factory.vaultsGuardedBy(aliceGuardianAddr);
  const bobGuardianVaults = await factory.vaultsGuardedBy(bobGuardianAddr);
  assert(aliceGuardianVaults.length === 1 && aliceGuardianVaults[0] === aliceVaultAddr, "Alice's guardian only sees Alice's vault");
  assert(bobGuardianVaults.length === 1 && bobGuardianVaults[0] === bobVaultAddr, "Bob's guardian only sees Bob's vault");

  console.log("\n== allVaults / allVaultsCount reflect both ==");
  const count = await factory.allVaultsCount();
  assert(count === 2n, "factory has 2 vaults total");

  console.log("\n== Alice's vault is independently owned and configured — not shared state with Bob's ==");
  const aliceVault = new ethers.Contract(aliceVaultAddr, vaultArtifact.abi, alice);
  const bobVault = new ethers.Contract(bobVaultAddr, vaultArtifact.abi, bob);
  assert((await aliceVault.owner()) === aliceAddr, "Alice's vault owner is Alice");
  assert((await bobVault.owner()) === bobAddr, "Bob's vault owner is Bob");
  assert((await aliceVault.inactivityPeriod()) === 100n, "Alice's vault kept her own inactivity period (100)");
  assert((await bobVault.inactivityPeriod()) === 200n, "Bob's vault kept his own inactivity period (200)");

  console.log("\n== Bob cannot configure Alice's vault ==");
  try {
    await (await aliceVault.connect(bob).setBeneficiaries([[wifeAddr, 10000]])).wait();
    assert(false, "should revert — Bob is not Alice's vault owner");
  } catch (e) {
    assert(/NotOwner|revert/i.test(e.message), "reverted: Bob cannot touch Alice's vault");
  }

  console.log(failures === 0 ? "\nALL CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
