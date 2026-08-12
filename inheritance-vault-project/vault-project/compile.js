const fs = require("fs");
const path = require("path");
const solc = require("solc");

function findImports(importPath) {
  try {
    const full = path.join(__dirname, "node_modules", importPath);
    return { contents: fs.readFileSync(full, "utf8") };
  } catch (e) {
    return { error: "File not found: " + importPath };
  }
}

const source = fs.readFileSync(
  path.join(__dirname, "contracts/InheritanceVault.sol"),
  "utf8"
);
const mockSource = fs.readFileSync(
  path.join(__dirname, "contracts/MockToken.sol"),
  "utf8"
);
const priceReaderSource = fs.readFileSync(
  path.join(__dirname, "contracts/VaultPriceReader.sol"),
  "utf8"
);
const factorySource = fs.readFileSync(
  path.join(__dirname, "contracts/VaultFactory.sol"),
  "utf8"
);

const input = {
  language: "Solidity",
  sources: {
    "InheritanceVault.sol": { content: source },
    "MockToken.sol": { content: mockSource },
    "VaultPriceReader.sol": { content: priceReaderSource },
    "VaultFactory.sol": { content: factorySource },
  },
  settings: {
    optimizer: { enabled: true, runs: 200 },
    outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } },
  },
};

const output = JSON.parse(
  solc.compile(JSON.stringify(input), { import: findImports })
);

let hasError = false;
if (output.errors) {
  for (const err of output.errors) {
    console.log(err.severity.toUpperCase() + ": " + err.formattedMessage);
    if (err.severity === "error") hasError = true;
  }
}

if (hasError) {
  process.exit(1);
}

fs.mkdirSync(path.join(__dirname, "artifacts"), { recursive: true });

const vault = output.contracts["InheritanceVault.sol"]["InheritanceVault"];
fs.writeFileSync(
  path.join(__dirname, "artifacts/InheritanceVault.json"),
  JSON.stringify(
    { abi: vault.abi, bytecode: vault.evm.bytecode.object },
    null,
    2
  )
);

const mock = output.contracts["MockToken.sol"]["MockToken"];
fs.writeFileSync(
  path.join(__dirname, "artifacts/MockToken.json"),
  JSON.stringify(
    { abi: mock.abi, bytecode: mock.evm.bytecode.object },
    null,
    2
  )
);

console.log("\nCompiled OK. Vault ABI functions:", vault.abi.filter(x => x.type === "function").length);

const priceReader = output.contracts["VaultPriceReader.sol"]["VaultPriceReader"];
fs.writeFileSync(
  path.join(__dirname, "artifacts/VaultPriceReader.json"),
  JSON.stringify(
    { abi: priceReader.abi, bytecode: priceReader.evm.bytecode.object },
    null,
    2
  )
);
console.log("VaultPriceReader compiled OK.");

const factory = output.contracts["VaultFactory.sol"]["VaultFactory"];
fs.writeFileSync(
  path.join(__dirname, "artifacts/VaultFactory.json"),
  JSON.stringify(
    { abi: factory.abi, bytecode: factory.evm.bytecode.object },
    null,
    2
  )
);
console.log("VaultFactory compiled OK.");
