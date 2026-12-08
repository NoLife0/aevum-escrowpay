// End-to-end demo of EscrowPay on QDay Aevum Testnet (chain ID 44005).
//
// Flow 1 (happy path): payer approves -> createEscrow -> payee
//   markDelivered -> payer release. Asserts the payee received exactly
//   the escrow amount and the contract balance returns to 0.
// Flow 2 (cancel path): payer creates a second escrow -> payer cancels
//   before delivery. Asserts the payer's tUSD8 balance is restored and
//   the contract balance returns to 0.
//
// All transactions are legacy type-0. Every tx hash and explorer URL is
// printed so the whole run can be saved as demo evidence, e.g.:
//   node scripts/e2e.js | tee build/e2e-run.log
//
// Env:
//   ESCROW_AMOUNT  escrow amount in tUSD8 base units (default 2000000 = 2 tUSD8)
//
// Keys are read from .keys/wallets.json and never printed.

const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");

const ROOT = path.join(__dirname, "..");
const RPC_URL = "https://rpc-test.qday.info";
const CHAIN_ID = 44005;
const EXPLORER = "https://explorer-test.qday.info";
const TUSD8 = "0x456569838f1d43009A91ebA4263147Afd7233483";
const AMOUNT = BigInt(process.env.ESCROW_AMOUNT || "2000000"); // 2 tUSD8
const LEGACY = { type: 0 };

const ERC20_ABI = [
  "function balanceOf(address account) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function transfer(address to, uint256 amount) returns (bool)",
];

function assert(cond, msg) {
  if (!cond) throw new Error("ASSERT FAILED: " + msg);
  console.log("  assert OK:", msg);
}

function logTx(label, hash) {
  console.log(`${label} tx: ${hash}`);
  console.log(`${label} explorer: ${EXPLORER}/tx/${hash}`);
}

async function waitTx(label, txPromise) {
  const tx = await txPromise;
  logTx(label, tx.hash);
  const receipt = await tx.wait();
  assert(receipt.status === 1, `${label} confirmed (status 1)`);
  return receipt;
}

function escrowIdFromReceipt(escrow, receipt) {
  for (const log of receipt.logs) {
    try {
      const parsed = escrow.interface.parseLog(log);
      if (parsed && parsed.name === "EscrowCreated") return parsed.args.id;
    } catch (_) {
      /* not our event */
    }
  }
  throw new Error("EscrowCreated event not found in receipt");
}

async function main() {
  const artifact = JSON.parse(
    fs.readFileSync(path.join(ROOT, "build", "EscrowPay.json"), "utf8")
  );
  const deployment = JSON.parse(
    fs.readFileSync(path.join(ROOT, "build", "deployment.json"), "utf8")
  );
  const wallets = JSON.parse(
    fs.readFileSync(path.join(ROOT, ".keys", "wallets.json"), "utf8")
  );

  const provider = new ethers.JsonRpcProvider(RPC_URL);
  const network = await provider.getNetwork();
  if (Number(network.chainId) !== CHAIN_ID) {
    throw new Error(`Wrong chain: got ${network.chainId}, expected ${CHAIN_ID}`);
  }

  const payer = new ethers.Wallet(wallets.payer.privateKey, provider);
  const payee = new ethers.Wallet(wallets.payee.privateKey, provider);
  const escrowAddress = deployment.address;
  const escrowPayer = new ethers.Contract(escrowAddress, artifact.abi, payer);
  const escrowPayee = new ethers.Contract(escrowAddress, artifact.abi, payee);
  const tokenPayer = new ethers.Contract(TUSD8, ERC20_ABI, payer);

  console.log("=== EscrowPay E2E — QDay Aevum Testnet (chain 44005) ===");
  console.log("Contract:", escrowAddress);
  console.log("Contract explorer:", `${EXPLORER}/address/${escrowAddress}`);
  console.log("Payer:", payer.address);
  console.log("Payee:", payee.address);
  console.log("Escrow amount:", AMOUNT.toString(), "base units (", ethers.formatUnits(AMOUNT, 6), "tUSD8 )");

  const payerBal0 = await tokenPayer.balanceOf(payer.address);
  const payeeBal0 = await tokenPayer.balanceOf(payee.address);
  const contractBal0 = await tokenPayer.balanceOf(escrowAddress);
  console.log("Start balances (tUSD8 base units) — payer:", payerBal0.toString(),
    "| payee:", payeeBal0.toString(), "| contract:", contractBal0.toString());
  assert(payerBal0 >= AMOUNT * 2n, "payer holds at least 2x the escrow amount");
  assert(contractBal0 === 0n, "contract starts empty");

  // The payee must pay gas for markDelivered. If it has no tQDAY yet,
  // top it up with a small amount from the payer (testnet gas money).
  const payeeGas = await provider.getBalance(payee.address);
  if (payeeGas === 0n) {
    console.log("Payee has 0 tQDAY for gas; topping up 0.05 tQDAY from payer...");
    await waitTx("gas-topup", payer.sendTransaction({ to: payee.address, value: ethers.parseEther("0.05"), ...LEGACY }));
  }

  // Approve the contract to pull 2 escrows' worth of tUSD8.
  const allowance = await tokenPayer.allowance(payer.address, escrowAddress);
  if (allowance < AMOUNT * 2n) {
    await waitTx("approve", tokenPayer.approve(escrowAddress, AMOUNT * 2n, LEGACY));
  } else {
    console.log("approve: existing allowance sufficient, skipped");
  }

  const deadline = BigInt(Math.floor(Date.now() / 1000) + 2 * 24 * 3600); // now + 2 days

  // ---------- Flow 1: create -> delivered -> release ----------
  console.log("\n--- Flow 1: create -> markDelivered -> release ---");
  const payeeBefore = await tokenPayer.balanceOf(payee.address);
  const createReceipt = await waitTx(
    "createEscrow#1",
    escrowPayer.createEscrow(payee.address, AMOUNT, deadline, LEGACY)
  );
  const id1 = escrowIdFromReceipt(escrowPayer, createReceipt);
  console.log("Escrow #1 id:", id1.toString());
  let bal = await tokenPayer.balanceOf(escrowAddress);
  assert(bal === AMOUNT, "contract holds exactly the escrow amount after create");

  await waitTx("markDelivered#1", escrowPayee.markDelivered(id1, LEGACY));
  await waitTx("release#1", escrowPayer.release(id1, LEGACY));

  const payeeAfter = await tokenPayer.balanceOf(payee.address);
  assert(payeeAfter - payeeBefore === AMOUNT, "payee balance increased by exactly the escrow amount");
  bal = await tokenPayer.balanceOf(escrowAddress);
  assert(bal === 0n, "contract balance back to 0 after release");
  const e1 = await escrowPayer.getEscrow(id1);
  assert(Number(e1.state) === 2, "escrow #1 state is Released (2)");

  // ---------- Flow 2: create -> cancel ----------
  console.log("\n--- Flow 2: create -> cancel (before delivery) ---");
  const payerBefore2 = await tokenPayer.balanceOf(payer.address);
  const createReceipt2 = await waitTx(
    "createEscrow#2",
    escrowPayer.createEscrow(payee.address, AMOUNT, deadline, LEGACY)
  );
  const id2 = escrowIdFromReceipt(escrowPayer, createReceipt2);
  console.log("Escrow #2 id:", id2.toString());
  bal = await tokenPayer.balanceOf(escrowAddress);
  assert(bal === AMOUNT, "contract holds exactly the escrow amount after create #2");

  await waitTx("cancel#2", escrowPayer.cancel(id2, LEGACY));

  const payerAfter2 = await tokenPayer.balanceOf(payer.address);
  assert(payerAfter2 === payerBefore2, "payer tUSD8 balance fully restored after cancel");
  bal = await tokenPayer.balanceOf(escrowAddress);
  assert(bal === 0n, "contract balance back to 0 after cancel");
  const e2 = await escrowPayer.getEscrow(id2);
  assert(Number(e2.state) === 4, "escrow #2 state is Cancelled (4)");

  console.log("\n=== E2E PASSED: both flows verified on-chain ===");
}

main().catch((err) => {
  console.error("E2E FAILED:", err.message || err);
  process.exit(1);
});
