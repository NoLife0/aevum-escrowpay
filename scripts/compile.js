// Compile contracts/EscrowPay.sol with solc, targeting EVM "shanghai"
// (QDay Aevum Testnet does not support Cancun opcodes).
// Writes ABI + bytecode to build/EscrowPay.json.
//
// Usage: node scripts/compile.js

const fs = require("fs");
const path = require("path");
const solc = require("solc");

const ROOT = path.join(__dirname, "..");
const SRC_PATH = path.join(ROOT, "contracts", "EscrowPay.sol");
const OUT_DIR = path.join(ROOT, "build");
const OUT_PATH = path.join(OUT_DIR, "EscrowPay.json");

function main() {
  const source = fs.readFileSync(SRC_PATH, "utf8");

  const input = {
    language: "Solidity",
    sources: {
      "EscrowPay.sol": { content: source },
    },
    settings: {
      evmVersion: "shanghai",
      optimizer: { enabled: true, runs: 200 },
      outputSelection: {
        "*": { "*": ["abi", "evm.bytecode.object"] },
      },
    },
  };

  const output = JSON.parse(solc.compile(JSON.stringify(input)));

  const errors = (output.errors || []).filter((e) => e.severity === "error");
  const warnings = (output.errors || []).filter((e) => e.severity === "warning");
  for (const w of warnings) console.log("WARNING:", w.formattedMessage.trim());
  if (errors.length > 0) {
    for (const e of errors) console.error("ERROR:", e.formattedMessage.trim());
    console.error(`Compilation FAILED with ${errors.length} error(s).`);
    process.exit(1);
  }

  const compiled = output.contracts["EscrowPay.sol"]["EscrowPay"];
  const artifact = {
    contractName: "EscrowPay",
    sourcePath: "contracts/EscrowPay.sol",
    compilerVersion: solc.version(),
    evmVersion: "shanghai",
    abi: compiled.abi,
    bytecode: "0x" + compiled.evm.bytecode.object,
  };

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(OUT_PATH, JSON.stringify(artifact, null, 2));

  console.log("Compilation OK: 0 errors.");
  console.log("Compiler:", artifact.compilerVersion);
  console.log("EVM version:", artifact.evmVersion);
  console.log("Bytecode size:", (artifact.bytecode.length - 2) / 2, "bytes");
  console.log("Artifact written to:", OUT_PATH);
}

main();
