require("dotenv").config();

const fs = require("fs");
const { TronWeb } = require("tronweb");

async function main() {
  const CONTRACT = "TTq2RXEezqmtkrMUQv5yG5Vnp8etFEW3Hs";
  const AMOUNT = 5_000_000; // 5 TRC-20

  const privateKey = process.env.PRIVATE_KEY_NILE;
  if (!privateKey) throw new Error("PRIVATE_KEY_NILE missing");

  const wallet = JSON.parse(
    fs.readFileSync("./.test-wallet.json", "utf8")
  );

  const tronWeb = new TronWeb({
    fullHost: "https://nile.trongrid.io",
    privateKey
  });

  const deployer = tronWeb.address.fromPrivateKey(privateKey);
  const recipient = wallet.address;

  if (!recipient || !/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(recipient)) {
    throw new Error("Invalid test wallet address");
  }

  if (recipient === deployer) {
    throw new Error("Sender and recipient cannot be identical");
  }

  const contract = await tronWeb.contract().at(CONTRACT);

  const [supplyBefore, senderBefore, recipientBefore] =
    await Promise.all([
      contract.totalSupply().call(),
      contract.balanceOf(deployer).call(),
      contract.balanceOf(recipient).call()
    ]);

  const format = value =>
    (Number(value.toString()) / 1e6).toLocaleString("en-US", {
      minimumFractionDigits: 6,
      maximumFractionDigits: 6
    });

  console.log("===== REVERSE TRANSFER TEST =====");
  console.log("Network: Nile");
  console.log("Contract:", CONTRACT);
  console.log("Deployer:", deployer);
  console.log("Test wallet:", recipient);
  console.log("Transfer: 5 TRC-20");
  console.log("Deployer before:", format(senderBefore));
  console.log("Test wallet before:", format(recipientBefore));
  console.log("Supply before:", format(supplyBefore));

  if (BigInt(senderBefore.toString()) < BigInt(AMOUNT)) {
    throw new Error("Insufficient deployer balance");
  }

  console.log("\nSubmitting reverse transfer...");

  const txid = await contract.transfer(
    recipient,
    AMOUNT
  ).send({
    from: deployer,
    feeLimit: 100_000_000
  });

  console.log("Transaction:", txid);

  let info;
  for (let i = 0; i < 20; i++) {
    await new Promise(resolve => setTimeout(resolve, 3000));
    info = await tronWeb.trx.getTransactionInfo(txid);
    if (info && info.id) break;
  }

  if (!info || !info.id) {
    throw new Error("Transaction confirmation pending. Check Nile explorer.");
  }

  if (info.receipt?.result !== "SUCCESS") {
    throw new Error("Transfer transaction failed");
  }

  const [supplyAfter, senderAfter, recipientAfter] =
    await Promise.all([
      contract.totalSupply().call(),
      contract.balanceOf(deployer).call(),
      contract.balanceOf(recipient).call()
    ]);

  const passed =
    BigInt(senderBefore.toString()) -
      BigInt(senderAfter.toString()) === BigInt(AMOUNT) &&
    BigInt(recipientAfter.toString()) -
      BigInt(recipientBefore.toString()) === BigInt(AMOUNT) &&
    supplyBefore.toString() === supplyAfter.toString();

  console.log("\n===== POST-TRANSFER VERIFICATION =====");
  console.log("Deployer after:", format(senderAfter));
  console.log("Test wallet after:", format(recipientAfter));
  console.log("Total supply unchanged:",
    supplyBefore.toString() === supplyAfter.toString());
  console.log("Transaction:", txid);
  console.log("\nREVERSE TRANSFER TEST:", passed ? "PASS" : "FAIL");

  if (!passed) process.exitCode = 1;
}

main().catch(error => {
  console.error("TRANSFER ERROR:", error.message);
  process.exitCode = 1;
});
