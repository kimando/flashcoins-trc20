require("dotenv").config();

const fs = require("fs");
const { TronWeb } = require("tronweb");

const CONTRACT = "TTq2RXEezqmtkrMUQv5yG5Vnp8etFEW3Hs";

// All amounts are in base units (6 decimals)
const MINT_AMOUNT = 1000000n;
const EXPECTED_MAX_SUPPLY = 1800000000000000000n;

const NILЕ = "https://nile.trongrid.io";

async function main() {
  if (!process.env.PRIVATE_KEY_NILE) {
    throw new Error("PRIVATE_KEY_NILE missing from .env");
  }

  const wallet = JSON.parse(
    fs.readFileSync("./.test-wallet.json", "utf8")
  );

  if (!wallet.privateKey || !wallet.address) {
    throw new Error("Incomplete test wallet file");
  }

  const ownerWeb = new TronWeb({
    fullHost: NILЕ,
    privateKey: process.env.PRIVATE_KEY_NILE
  });

  const testWeb = new TronWeb({
    fullHost: NILЕ,
    privateKey: wallet.privateKey
  });

  const deployer = ownerWeb.address.fromPrivateKey(
    process.env.PRIVATE_KEY_NILE
  );

  if (
    testWeb.address.fromPrivateKey(wallet.privateKey) !==
    wallet.address
  ) {
    throw new Error("Test wallet address mismatch");
  }

  const ownerContract = await ownerWeb
    .contract()
    .at(CONTRACT);

  const testContract = await testWeb
    .contract()
    .at(CONTRACT);

  function normalize(address) {
    if (address.startsWith("41")) {
      return ownerWeb.address.fromHex(address);
    }
    return address;
  }

  async function currentOwner() {
    return normalize(
      String(await ownerContract.owner().call())
    );
  }

  async function confirm(txid) {
  for (let i = 0; i < 40; i++) {
    await new Promise(resolve =>
      setTimeout(resolve, 3000)
    );

    const info =
      await ownerWeb.trx.getTransactionInfo(txid);

    if (info && info.id && info.receipt) {
      const receiptResult = info.receipt.result;

      if (
        receiptResult === "SUCCESS" ||
        info.result === "SUCCESS"
      ) {
        return "SUCCESS";
      }

      if (
        receiptResult === "REVERT" ||
        info.result === "FAILED"
      ) {
        return "FAILED";
      }
    }
  }

  throw new Error("Transaction confirmation timeout: " + txid);
  }

  async function rejected(label, action) {
  try {
    const txid = await action();

    if (!txid) {
      throw new Error("Transaction returned no transaction ID");
    }

    console.log("Checking transaction:", txid);

    // Wait for confirmed transaction result.
    const succeeded = await confirm(txid);

    if (succeeded === "FAILED") {
      console.log("PASS:", label, "rejected");
      return true;
    }

    if (succeeded === "SUCCESS") {
      console.error("FAIL:", label, "was accepted");
      return false;
    }

    console.error("ERROR:", label, "unknown transaction status");
    return false;

  } catch (error) {
    console.error(
      "ERROR:",
      label,
      "could not be verified:",
      error.message
    );

    return false;
  }
}


  let transferred = false;

  try {
    console.log("===== PRE-FLIGHT VERIFICATION =====");

    const onChainCap = BigInt(
      (await ownerContract.MAX_SUPPLY().call()).toString()
    );

    const initialSupply = BigInt(
      (await ownerContract.totalSupply().call()).toString()
    );

    console.log("Contract:", CONTRACT);
    console.log("Deployer:", deployer);
    console.log("Test wallet:", wallet.address);
    console.log("On-chain maximum:", onChainCap.toString());
    console.log("On-chain supply:", initialSupply.toString());

    if (onChainCap !== EXPECTED_MAX_SUPPLY) {
      throw new Error(
        "Maximum supply mismatch. Stop and investigate."
      );
    }

    if (initialSupply > onChainCap) {
      throw new Error(
        "Current supply exceeds maximum supply."
      );
    }

    if (initialSupply + MINT_AMOUNT > onChainCap) {
      throw new Error(
        "Insufficient remaining minting capacity."
      );
    }

    const initialOwner = await currentOwner();

    if (initialOwner !== deployer) {
      throw new Error("Original deployer is not current owner");
    }

    console.log("PASS: Supply and ownership verified");

    console.log("\n===== TEST A: UNAUTHORIZED TRANSFER =====");

    const unauthorized = await rejected(
      "Unauthorized ownership transfer",
      () => testContract
        .transferOwnership(deployer)
        .send({ from: wallet.address })
    );

    if (!unauthorized || await currentOwner() !== deployer) {
      throw new Error("Unauthorized ownership protection failed");
    }

    console.log("\n===== TEST B: LEGITIMATE OWNERSHIP TRANSFER =====");

    const transferTx = await ownerContract
      .transferOwnership(wallet.address)
      .send({ from: deployer });

    if ((await confirm(transferTx)) !== "SUCCESS") {
      throw new Error("Ownership transfer failed");
    }

    transferred = true;

    if (await currentOwner() !== wallet.address) {
      throw new Error("New owner verification failed");
    }

    console.log("PASS: Test wallet is now owner");

    console.log("\n===== TEST C: NEW OWNER MINTING =====");

    const supplyBefore = BigInt(
      (await testContract.totalSupply().call()).toString()
    );

    const mintTx = await testContract
      .mint(wallet.address, MINT_AMOUNT.toString())
      .send({ from: wallet.address });

    if ((await confirm(mintTx)) !== "SUCCESS") {
      throw new Error("New owner mint failed");
    }

    const supplyAfter = BigInt(
      (await testContract.totalSupply().call()).toString()
    );

    if (supplyAfter - supplyBefore !== MINT_AMOUNT) {
      throw new Error("Mint amount incorrect");
    }

    if (supplyAfter > EXPECTED_MAX_SUPPLY) {
      throw new Error("Maximum supply exceeded");
    }

    console.log("PASS: New owner can mint");

    console.log("\n===== TEST D: PREVIOUS OWNER MINT REJECTION =====");

    const oldOwnerMint = await rejected(
      "Previous owner mint",
      () => ownerContract
        .mint(deployer, MINT_AMOUNT.toString())
        .send({ from: deployer })
    );

    if (!oldOwnerMint) {
      throw new Error("Previous owner can still mint");
    }

    console.log("\nALL OWNERSHIP TESTS PASSED");

  } finally {

    if (transferred) {
      console.log("\n===== RESTORING ORIGINAL OWNER =====");

      const restoreTx = await testContract
        .transferOwnership(deployer)
        .send({ from: wallet.address });

      if ((await confirm(restoreTx)) !== "SUCCESS") {
        throw new Error("Original owner restoration failed");
      }
    }

    const finalOwner = await currentOwner();

    console.log("Original owner:", deployer);
    console.log("Current owner:", finalOwner);
    console.log("Private keys: NOT DISPLAYED");

    if (finalOwner !== deployer) {
      throw new Error("Ownership restoration requires attention");
    }
  }
}

main().catch(error => {
  console.error("OWNERSHIP TEST ERROR:", error.message);
  process.exitCode = 1;
});
