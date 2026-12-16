require("dotenv").config();

const fs = require("fs");
const { TronWeb } = require("tronweb");

async function main() {
  const CONTRACT = "TTq2RXEezqmtkrMUQv5yG5Vnp8etFEW3Hs";
  const AMOUNT = 1000000n; // 1 token

  const deployerKey = process.env.PRIVATE_KEY_NILE;
  const wallet = JSON.parse(
    fs.readFileSync("./.test-wallet.json", "utf8")
  );

  if (!deployerKey || !wallet.privateKey || !wallet.address) {
    throw new Error("Required wallet configuration missing");
  }

  const deployerWeb = new TronWeb({
    fullHost: "https://nile.trongrid.io",
    privateKey: deployerKey
  });

  const testWeb = new TronWeb({
    fullHost: "https://nile.trongrid.io",
    privateKey: wallet.privateKey
  });

  const deployer = deployerWeb.address.fromPrivateKey(deployerKey);
  const recipient = wallet.address;

  if (testWeb.address.fromPrivateKey(wallet.privateKey) !== recipient) {
    throw new Error("Test wallet key/address mismatch");
  }

  const ownerContract = await deployerWeb.contract().at(CONTRACT);
  const testContract = await testWeb.contract().at(CONTRACT);

  const fmt = value => {
    const n = BigInt(value.toString());
    return (n / 1000000n).toString() + "." +
      (n % 1000000n).toString().padStart(6, "0");
  };

  async function confirm(txid) {
    for (let i = 0; i < 20; i++) {
      await new Promise(r => setTimeout(r, 3000));
      const info = await deployerWeb.trx.getTransactionInfo(txid);
      if (info && info.id) {
        if (info.receipt?.result !== "SUCCESS") {
          throw new Error("Transaction failed: " + txid);
        }
        return;
      }
    }
    throw new Error("Confirmation pending: " + txid);
  }

  const initialSupply = await ownerContract.totalSupply().call();
  const initialOwnerBalance =
    await ownerContract.balanceOf(deployer).call();
  const initialTestBalance =
    await ownerContract.balanceOf(recipient).call();

  console.log("===== BURN SECURITY TEST =====");
  console.log("Deployer:", deployer);
  console.log("Test wallet:", recipient);
  console.log("Supply before:", fmt(initialSupply));
  console.log("Deployer before:", fmt(initialOwnerBalance));
  console.log("Test wallet before:", fmt(initialTestBalance));

  if (BigInt(initialOwnerBalance.toString()) < AMOUNT) {
    throw new Error("Insufficient deployer balance");
  }

  if (BigInt(initialTestBalance.toString()) < AMOUNT) {
    throw new Error("Insufficient test wallet balance");
  }

  console.log("\n===== TEST A: BURN =====");

  const burnTx = await ownerContract.burn(AMOUNT.toString())
    .send({ from: deployer });

  console.log("Burn transaction:", burnTx);
  await confirm(burnTx);

  const supplyAfterBurn = await ownerContract.totalSupply().call();
  const ownerAfterBurn =
    await ownerContract.balanceOf(deployer).call();

  const burnPassed =
    BigInt(initialSupply.toString()) -
      BigInt(supplyAfterBurn.toString()) === AMOUNT &&
    BigInt(initialOwnerBalance.toString()) -
      BigInt(ownerAfterBurn.toString()) === AMOUNT;

  console.log("Supply after burn:", fmt(supplyAfterBurn));
  console.log("Deployer after burn:", fmt(ownerAfterBurn));
  console.log("BURN TEST:", burnPassed ? "PASS" : "FAIL");

  if (!burnPassed) throw new Error("Burn verification failed");

  console.log("\n===== TEST B: BURN FROM =====");

  const approvalTx = await testContract
    .approve(deployer, AMOUNT.toString())
    .send({ from: recipient });

  console.log("Approval transaction:", approvalTx);
  await confirm(approvalTx);

  const allowance = await ownerContract
    .allowance(recipient, deployer).call();

  if (BigInt(allowance.toString()) !== AMOUNT) {
    throw new Error("Allowance verification failed");
  }

  const supplyBeforeBurnFrom = await ownerContract.totalSupply().call();
  const testBeforeBurnFrom =
    await ownerContract.balanceOf(recipient).call();

  const burnFromTx = await ownerContract
    .burnFrom(recipient, AMOUNT.toString())
    .send({ from: deployer });

  console.log("BurnFrom transaction:", burnFromTx);
  await confirm(burnFromTx);

  const supplyAfterBurnFrom = await ownerContract.totalSupply().call();
  const testAfterBurnFrom =
    await ownerContract.balanceOf(recipient).call();

  const remainingAllowance = await ownerContract
    .allowance(recipient, deployer).call();

  const burnFromPassed =
    BigInt(supplyBeforeBurnFrom.toString()) -
      BigInt(supplyAfterBurnFrom.toString()) === AMOUNT &&
    BigInt(testBeforeBurnFrom.toString()) -
      BigInt(testAfterBurnFrom.toString()) === AMOUNT &&
    BigInt(remainingAllowance.toString()) === 0n;

  console.log("Supply after burnFrom:", fmt(supplyAfterBurnFrom));
  console.log("Test wallet after:", fmt(testAfterBurnFrom));
  console.log("Remaining allowance:", remainingAllowance.toString());
  console.log("BURN FROM TEST:",
    burnFromPassed ? "PASS" : "FAIL");

  console.log("\n===== FINAL RESULTS =====");
  console.log("Burn:", burnPassed ? "PASS" : "FAIL");
  console.log("BurnFrom:", burnFromPassed ? "PASS" : "FAIL");
  console.log("Total supply:", fmt(supplyAfterBurnFrom));

  if (!burnFromPassed) process.exitCode = 1;
}

main().catch(error => {
  console.error("BURN TEST ERROR:", error.message);
  process.exitCode = 1;
});
