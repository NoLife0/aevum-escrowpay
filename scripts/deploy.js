// Deploy EscrowPay to QDay Aevum Testnet (chain ID 44005).
// Deployer: the payer wallet from .keys/wallets.json (key is read from
// disk only, never printed).
// Transactions are legacy type-0, per the chain's starter-kit practice.
// Writes the result to build/deployment.json.
//
// Usage: node scripts/deploy.js   (run scripts/compile.js first)

const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");

const ROOT = path.join(__dirname, "..");
const RPC_URL = "https://rpc-test.qday.info";
const CHAIN_ID = 44005;
const EXPLORER = "https://explorer-test.qday.info";
const TUSD8 = "0x456569838f1d43009A91ebA4263147Afd7233483";

async function main() {
  const artifact = JSON.parse(
    fs.readFileSync(path.join(ROOT, "build", "EscrowPay.json"), "utf8")
  );
  const wallets = JSON.parse(
    fs.readFileSync(path.join(ROOT, ".keys", "wallets.json"), "utf8")
  );

  const provider = new ethers.JsonRpcProvider(RPC_URL);
  const network = await provider.getNetwork();
  if (Number(network.chainId) !== CHAIN_ID) {
    throw new Error(`Wrong chain: got ${network.chainId}, expected ${CHAIN_ID}`);
  }

  const deployer = new ethers.Wallet(wallets.payer.privateKey, provider);
  const deployerAddress = deployer.address;
  const nativeBalance = await provider.getBalance(deployerAddress);
  console.log("Deployer (payer):", deployerAddress);
  console.log("Native tQDAY balance:", ethers.formatEther(nativeBalance));
  if (nativeBalance === 0n) {
    throw new Error("Deployer has 0 tQDAY for gas. Fund it from the faucet first.");
  }

  const factory = new ethers.ContractFactory(artifact.abi, artifact.bytecode, deployer);
  console.log("Deploying EscrowPay (token = tUSD8", TUSD8 + ") ...");
  const contract = await factory.deploy(TUSD8, { type: 0 });
  const deployTx = contract.deploymentTransaction();
  console.log("Deploy tx hash:", deployTx.hash);
  console.log("Explorer:", `${EXPLORER}/tx/${deployTx.hash}`);

  await contract.waitForDeployment();
  const address = await contract.getAddress();
  console.log("EscrowPay deployed at:", address);
  console.log("Explorer:", `${EXPLORER}/address/${address}`);

  const deployment = {
    contractName: "EscrowPay",
    address,
    deployTxHash: deployTx.hash,
    deployer: deployerAddress,
    token: TUSD8,
    chainId: CHAIN_ID,
    rpc: RPC_URL,
    explorer: EXPLORER,
    deployedAt: new Date().toISOString(),
  };
  const outPath = path.join(ROOT, "build", "deployment.json");
  fs.writeFileSync(outPath, JSON.stringify(deployment, null, 2));
  console.log("Deployment written to:", outPath);
}

main().catch((err) => {
  console.error("DEPLOY FAILED:", err.message || err);
  process.exit(1);
});
