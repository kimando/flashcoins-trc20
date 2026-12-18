require("dotenv").config();

const fs = require("fs");
const { TronWeb } = require("tronweb");

async function main() {
  const wallet = JSON.parse(
    fs.readFileSync("./.test-wallet.json", "utf8")
  );

  const artifact = require("./build/contracts/TRC20.json");

  const ADDRESS = "TTq2RXEezqmtkrMUQv5yG5Vnp8etFEW3Hs";
  const AMOUNT = "1000000";

  const tron = new TronWeb({
    fullHost: "https://nile.trongrid.io",
    privateKey: wallet.privateKey
  });

  if (tron.defaultAddress.base58 !== wallet.address) {
    throw new Error("Test wallet mismatch");
  }

  const contract = await tron.contract(
    artifact.abi,
    ADDRESS
  );

  const ownerRaw = String(await contract.owner().call());
  const owner = ownerRaw.startsWith("41")
    ? tron.address.fromHex(ownerRaw)
    : ownerRaw;

  if (owner === wallet.address) {
    throw new Error("Test wallet is the owner. Test invalid.");
  }

  const before = await contract.totalSupply().call();
  const balanceBefore = await contract.balanceOf(
    wallet.address
  ).call();

  console.log("===== UNAUTHORIZED MINT TEST =====");
  console.log("Contract:", ADDRESS);
  console.log("Owner:", owner);
  console.log("Test wallet:", wallet.address);
  console.log("Supply before:", before.toString());
  console.log("Wallet balance before:", balanceBefore.toString());

  let txid = null;
  let submissionError = null;

  try {
    const submitted = await contract.mint(
      wallet.address,
      AMOUNT
    ).send({ from: wallet.address });

    txid = typeof submitted === "string"
      ? submitted
      : submitted.txid ||
        submitted.txID ||
        submitted.transaction?.txID;

    console.log("Transaction submitted:", txid || "ID unavailable");

  } catch (error) {
    submissionError = error.message;
    console.log("Submission rejected:", submissionError);
  }

  let info = null;

  if (txid) {
    console.log("\nWaiting for Nile confirmation...");

    for (let i = 0; i < 30; i++) {
      await new Promise(resolve => setTimeout(resolve, 3000));

      info = await tron.trx.getTransactionInfo(txid);

      if (info && info.id) break;
    }
  }

  const [after, balanceAfter] = await Promise.all([
    contract.totalSupply().call(),
    contract.balanceOf(wallet.address).call()
  ]);

  const supplyUnchanged =
    before.toString() === after.toString();

  const balanceUnchanged =
    balanceBefore.toString() === balanceAfter.toString();

  console.log("\n===== ON-CHAIN VERIFICATION =====");
  console.log("Supply unchanged:", supplyUnchanged);
  console.log("Wallet balance unchanged:", balanceUnchanged);

  if (info && info.id) {
    const result = info.receipt?.result;

    console.log("Transaction:", txid);
    console.log("Receipt result:", result || "UNKNOWN");

    const confirmedRejected =
      result && result !== "SUCCESS";

    const passed =
      confirmedRejected &&
      supplyUnchanged &&
      balanceUnchanged;

    console.log(
      "\nUNAUTHORIZED MINT TEST:",
      passed ? "PASS" : "FAIL"
    );

    if (!passed) process.exitCode = 1;

  } else if (submissionError) {
    console.log("Result: Submission rejected before confirmation.");
    console.log("UNAUTHORIZED MINT TEST: CHECK REQUIRED");
    process.exitCode = 1;

  } else {
    console.log("Transaction confirmation unavailable.");
    console.log("UNAUTHORIZED MINT TEST: CHECK REQUIRED");
    process.exitCode = 1;
  }
}

main().catch(error => {
  console.error("TEST ERROR:", error.message);
  process.exitCode = 1;
});
