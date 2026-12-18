require("dotenv").config();

const { TronWeb } = require("tronweb");

async function main() {
  const wallet = require("./.test-wallet.json");
  const artifact = require("./build/contracts/TRC20.json");

  const ADDRESS = "TTq2RXEezqmtkrMUQv5yG5Vnp8etFEW3Hs";
  const AMOUNT = 10n * 10n ** 6n;

  if (!wallet.privateKey || !process.env.PRIVATE_KEY_NILE) {
    throw new Error("Wallet credentials unavailable");
  }

  const tron = new TronWeb({
    fullHost: "https://nile.trongrid.io",
    privateKey: wallet.privateKey
  });

  const sender = tron.defaultAddress.base58;

  if (sender !== wallet.address) {
    throw new Error("Test wallet address mismatch");
  }

  const contract = await tron.contract(
    artifact.abi,
    ADDRESS
  );

  const [supplyBefore, senderBefore] = await Promise.all([
    contract.totalSupply().call(),
    contract.balanceOf(sender).call()
  ]);

  const ownerTron = new TronWeb({
    fullHost: "https://nile.trongrid.io",
    privateKey: process.env.PRIVATE_KEY_NILE
  });

  const recipient = ownerTron.defaultAddress.base58;

  if (BigInt(senderBefore.toString()) < AMOUNT) {
    throw new Error("Insufficient test wallet balance");
  }

  const recipientBefore =
    await contract.balanceOf(recipient).call();

  console.log("===== TRANSFER TEST =====");
  console.log("Sender:", sender);
  console.log("Recipient:", recipient);
  console.log("Amount: 10 TRC-20");

  const txid = await contract.transfer(
    recipient,
    AMOUNT.toString()
  ).send({ feeLimit: 100000000 });

  console.log("Transaction:", txid);

  let info;

  for (let i = 0; i < 30; i++) {
    await new Promise(r => setTimeout(r, 3000));
    info = await tron.trx.getTransactionInfo(txid);

    if (info && info.id) break;
  }

  if (!info || !info.id) {
    throw new Error("Transaction confirmation pending");
  }

  if (info.receipt?.result !== "SUCCESS") {
    throw new Error("Transfer transaction failed");
  }

  const [supplyAfter, senderAfter, recipientAfter] =
    await Promise.all([
      contract.totalSupply().call(),
      contract.balanceOf(sender).call(),
      contract.balanceOf(recipient).call()
    ]);

  const passed =
    BigInt(senderBefore.toString()) -
      BigInt(senderAfter.toString()) === AMOUNT &&
    BigInt(recipientAfter.toString()) -
      BigInt(recipientBefore.toString()) === AMOUNT &&
    supplyBefore.toString() === supplyAfter.toString();

  console.log("\n===== TRANSFER VERIFICATION =====");
  console.log("Sender balance:", senderAfter.toString());
  console.log("Recipient balance:", recipientAfter.toString());
  console.log("Supply unchanged:",
    supplyBefore.toString() === supplyAfter.toString());
  console.log("TRANSFER TEST:", passed ? "PASS" : "CHECK REQUIRED");
}

main().catch(e => {
  console.error("TRANSFER ERROR:", e.message);
  process.exitCode = 1;
});
