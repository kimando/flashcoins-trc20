require("dotenv").config({
  path: __dirname + "/.env"
});

const fs = require("fs");
const path = require("path");
const { TronWeb } = require("tronweb");

const CONTRACT = require("./test/contract-address");
const ARTIFACT = require("./build/contracts/TRC20.json");

const INITIAL_SUPPLY = 900000000000000000n;
const MAX_SUPPLY = 1800000000000000000n;
const UNIT = 1000000n;

const AMOUNT = 2n * UNIT;
const TRANSFER_AMOUNT = 5n * UNIT;
const ALLOWANCE_AMOUNT = 2n * UNIT;

const checks = [];
const transactions = [];

const result = {
  network: "Nile testnet",
  timestamp: new Date().toISOString(),
  contract: CONTRACT,
  checks,
  transactions
};

function check(name, passed, detail) {
  checks.push({
    name,
    passed: Boolean(passed),
    detail: String(detail)
  });

  console.log(
    `${passed ? "PASS" : "FAIL"} | ${name} | ${detail}`
  );

  if (!passed) {
    throw new Error(name + ": " + detail);
  }
}

function raw(value) {
  return BigInt(value.toString());
}

function format(value) {
  const n = raw(value);

  return (
    (n / UNIT).toString() +
    "." +
    (n % UNIT).toString().padStart(6, "0")
  );
}

function normalizeAddress(address, tron) {
  const value = String(address);

  return value.startsWith("41")
    ? tron.address.fromHex(value)
    : value;
}

function getTxId(tx) {
  if (typeof tx === "string") return tx;

  return (
    tx?.txid ||
    tx?.txID ||
    tx?.transaction?.txID ||
    null
  );
}

async function confirmTransaction(tron, txid) {
  if (!txid) {
    throw new Error("Transaction ID unavailable");
  }

  for (let i = 0; i < 40; i++) {
    await new Promise(resolve =>
      setTimeout(resolve, 2000)
    );

    const info = await tron.trx.getTransactionInfo(txid);

    if (info && info.id && info.receipt?.result) {
      const status = info.receipt.result;

      transactions.push({
        txid,
        status
      });

      if (status !== "SUCCESS") {
        throw new Error(
          "Transaction failed: " + txid +
          " (" + status + ")"
        );
      }

      return info;
    }
  }

  throw new Error(
    "Transaction confirmation timeout: " + txid
  );
}

async function send(tron, method, from) {
  const tx = await method.send({
    from,
    feeLimit: 100000000
  });

  const txid = getTxId(tx);

  await confirmTransaction(tron, txid);

  return txid;
}

async function expectRejected(label, action) {
  let rejected = false;

  try {
    await action();
  } catch (error) {
    rejected = true;
  }

  check(
    label,
    rejected,
    rejected
      ? "Operation rejected"
      : "Operation unexpectedly accepted"
  );
}

async function main() {
  if (!process.env.PRIVATE_KEY_NILE) {
    throw new Error("PRIVATE_KEY_NILE missing from .env");
  }

  const wallet = require("./.test-wallet.json");

  if (
    !wallet.address ||
    !wallet.privateKey ||
    !TronWeb.isAddress(wallet.address)
  ) {
    throw new Error("Invalid test wallet configuration");
  }

  const ownerWeb = new TronWeb({
    fullHost: "https://nile.trongrid.io",
    privateKey: process.env.PRIVATE_KEY_NILE
  });

  const testWeb = new TronWeb({
    fullHost: "https://nile.trongrid.io",
    privateKey: wallet.privateKey
  });

  const ownerAddress = ownerWeb.defaultAddress.base58;
  const testAddress = testWeb.defaultAddress.base58;

  if (testAddress !== wallet.address) {
    throw new Error("Test wallet address/key mismatch");
  }

  const ownerContract = await ownerWeb.contract(
    ARTIFACT.abi,
    CONTRACT
  );

  const testContract = await testWeb.contract(
    ARTIFACT.abi,
    CONTRACT
  );

  console.log("\n===== NILE REGRESSION TEST =====");
  console.log("Contract:", CONTRACT);
  console.log("Owner wallet:", ownerAddress);
  console.log("Test wallet:", testAddress);
  console.log("Private keys: NOT DISPLAYED");

  // --------------------------------------------------
  // PREFLIGHT
  // --------------------------------------------------

  const [
    name,
    symbol,
    decimals,
    initialOwner,
    initialSupply,
    initialCap,
    initialOwnerBalance,
    initialTestBalance
  ] = await Promise.all([
    ownerContract.name().call(),
    ownerContract.symbol().call(),
    ownerContract.decimals().call(),
    ownerContract.owner().call(),
    ownerContract.totalSupply().call(),
    ownerContract.MAX_SUPPLY().call(),
    ownerContract.balanceOf(ownerAddress).call(),
    ownerContract.balanceOf(testAddress).call()
  ]);

  check("Token name", name === "TRC-20", name);
  check("Token symbol", symbol === "TRC-20", symbol);
  check("Decimals", Number(decimals) === 6, decimals);

  check(
    "Contract owner",
    normalizeAddress(initialOwner, ownerWeb) === ownerAddress,
    normalizeAddress(initialOwner, ownerWeb)
  );

  check(
    "MAX_SUPPLY",
    raw(initialCap) === MAX_SUPPLY,
    format(initialCap)
  );

  check(
    "Initial supply",
    raw(initialSupply) === INITIAL_SUPPLY,
    format(initialSupply)
  );

  check(
    "Initial supply allocation",
    raw(initialOwnerBalance) === INITIAL_SUPPLY &&
    raw(initialTestBalance) === 0n,
    "Owner: " + format(initialOwnerBalance) +
    "; test wallet: " + format(initialTestBalance)
  );

  // --------------------------------------------------
  // 1. OWNER-ONLY MINTING
  // --------------------------------------------------

  console.log("\n===== OWNER-ONLY MINTING =====");

  const supplyBeforeMint = raw(
    await ownerContract.totalSupply().call()
  );

  const testBeforeMint = raw(
    await ownerContract.balanceOf(testAddress).call()
  );

  const mintTx = await send(
    ownerWeb,
    ownerContract.mint(
      testAddress,
      AMOUNT.toString()
    ),
    ownerAddress
  );

  const supplyAfterMint = raw(
    await ownerContract.totalSupply().call()
  );

  const testAfterMint = raw(
    await ownerContract.balanceOf(testAddress).call()
  );

  check(
    "Owner can mint",
    supplyAfterMint - supplyBeforeMint === AMOUNT &&
    testAfterMint - testBeforeMint === AMOUNT,
    "Minted 2 tokens; transaction " + mintTx
  );

  // --------------------------------------------------
  // 2. MINTING BEYOND THE CAP
  // --------------------------------------------------

  console.log("\n===== SUPPLY CAP =====");

  const supplyBeforeCap = raw(
    await ownerContract.totalSupply().call()
  );

  const balanceBeforeCap = raw(
    await ownerContract.balanceOf(testAddress).call()
  );

  const excess = MAX_SUPPLY - supplyBeforeCap + 1n;

  await expectRejected(
    "Minting beyond MAX_SUPPLY rejected",
    async () => {
      await ownerContract.mint(
        testAddress,
        excess.toString()
      ).call({ from: ownerAddress });
    }
  );

  const supplyAfterCap = raw(
    await ownerContract.totalSupply().call()
  );

  const balanceAfterCap = raw(
    await ownerContract.balanceOf(testAddress).call()
  );

  check(
    "Cap rejection leaves state unchanged",
    supplyAfterCap === supplyBeforeCap &&
    balanceAfterCap === balanceBeforeCap,
    "Supply and recipient balance unchanged"
  );

  // --------------------------------------------------
  // 3. UNAUTHORIZED MINTING
  // --------------------------------------------------

  console.log("\n===== UNAUTHORIZED MINTING =====");

  const supplyBeforeUnauthorized = raw(
    await ownerContract.totalSupply().call()
  );

  const balanceBeforeUnauthorized = raw(
    await ownerContract.balanceOf(testAddress).call()
  );

  await expectRejected(
    "Non-owner mint rejected",
    async () => {
      await testContract.mint(
        testAddress,
        UNIT.toString()
      ).call({ from: testAddress });
    }
  );

  const supplyAfterUnauthorized = raw(
    await ownerContract.totalSupply().call()
  );

  const balanceAfterUnauthorized = raw(
    await ownerContract.balanceOf(testAddress).call()
  );

  check(
    "Unauthorized mint leaves state unchanged",
    supplyAfterUnauthorized === supplyBeforeUnauthorized &&
    balanceAfterUnauthorized === balanceBeforeUnauthorized,
    "Supply and recipient balance unchanged"
  );

  // --------------------------------------------------
  // 4. TRANSFERS AND ALLOWANCES
  // --------------------------------------------------

  console.log("\n===== TRANSFERS AND ALLOWANCES =====");

  const ownerBeforeTransfer = raw(
    await ownerContract.balanceOf(ownerAddress).call()
  );

  const walletBeforeTransfer = raw(
    await ownerContract.balanceOf(testAddress).call()
  );

  const supplyBeforeTransfer = raw(
    await ownerContract.totalSupply().call()
  );

  const transferTx = await send(
    ownerWeb,
    ownerContract.transfer(
      testAddress,
      TRANSFER_AMOUNT.toString()
    ),
    ownerAddress
  );

  const ownerAfterTransfer = raw(
    await ownerContract.balanceOf(ownerAddress).call()
  );

  const walletAfterTransfer = raw(
    await ownerContract.balanceOf(testAddress).call()
  );

  check(
    "Token transfer",
    ownerBeforeTransfer - ownerAfterTransfer === TRANSFER_AMOUNT &&
    walletAfterTransfer - walletBeforeTransfer === TRANSFER_AMOUNT,
    "Transferred 5 tokens; transaction " + transferTx
  );

  await send(
    testWeb,
    testContract.approve(
      ownerAddress,
      ALLOWANCE_AMOUNT.toString()
    ),
    testAddress
  );

  const allowanceBefore = raw(
    await ownerContract.allowance(
      testAddress,
      ownerAddress
    ).call()
  );

  check(
    "Approval allowance",
    allowanceBefore === ALLOWANCE_AMOUNT,
    format(allowanceBefore)
  );

  const walletBeforeTransferFrom = raw(
    await ownerContract.balanceOf(testAddress).call()
  );

  const ownerBeforeTransferFrom = raw(
    await ownerContract.balanceOf(ownerAddress).call()
  );

  const transferFromTx = await send(
    ownerWeb,
    ownerContract.transferFrom(
      testAddress,
      ownerAddress,
      ALLOWANCE_AMOUNT.toString()
    ),
    ownerAddress
  );

  const walletAfterTransferFrom = raw(
    await ownerContract.balanceOf(testAddress).call()
  );

  const ownerAfterTransferFrom = raw(
    await ownerContract.balanceOf(ownerAddress).call()
  );

  const allowanceAfter = raw(
    await ownerContract.allowance(
      testAddress,
      ownerAddress
    ).call()
  );

  check(
    "transferFrom accounting",
    walletBeforeTransferFrom - walletAfterTransferFrom === ALLOWANCE_AMOUNT &&
    ownerAfterTransferFrom - ownerBeforeTransferFrom === ALLOWANCE_AMOUNT,
    "Transferred 2 approved tokens; transaction " + transferFromTx
  );

  check(
    "Allowance consumed",
    allowanceAfter === 0n,
    "Remaining allowance: " + allowanceAfter.toString()
  );

  // --------------------------------------------------
  // 5. BURN AND TOTAL-SUPPLY ACCOUNTING
  // --------------------------------------------------

  console.log("\n===== BURNING AND SUPPLY ACCOUNTING =====");

  const supplyBeforeBurn = raw(
    await ownerContract.totalSupply().call()
  );

  const walletBeforeBurn = raw(
    await ownerContract.balanceOf(testAddress).call()
  );

  await send(
    testWeb,
    testContract.burn(UNIT.toString()),
    testAddress
  );

  const supplyAfterBurn = raw(
    await ownerContract.totalSupply().call()
  );

  const walletAfterBurn = raw(
    await ownerContract.balanceOf(testAddress).call()
  );

  check(
    "Holder burn",
    supplyBeforeBurn - supplyAfterBurn === UNIT &&
    walletBeforeBurn - walletAfterBurn === UNIT,
    "Burned 1 token"
  );

  // Approve one token for burnFrom.
  await send(
    testWeb,
    testContract.approve(
      ownerAddress,
      UNIT.toString()
    ),
    testAddress
  );

  const supplyBeforeBurnFrom = raw(
    await ownerContract.totalSupply().call()
  );

  const walletBeforeBurnFrom = raw(
    await ownerContract.balanceOf(testAddress).call()
  );

  const burnFromTx = await send(
    ownerWeb,
    ownerContract.burnFrom(
      testAddress,
      UNIT.toString()
    ),
    ownerAddress
  );

  const supplyAfterBurnFrom = raw(
    await ownerContract.totalSupply().call()
  );

  const walletAfterBurnFrom = raw(
    await ownerContract.balanceOf(testAddress).call()
  );

  const finalAllowance = raw(
    await ownerContract.allowance(
      testAddress,
      ownerAddress
    ).call()
  );

  check(
    "Approved burnFrom",
    supplyBeforeBurnFrom - supplyAfterBurnFrom === UNIT &&
    walletBeforeBurnFrom - walletAfterBurnFrom === UNIT,
    "Burned 1 approved token; transaction " + burnFromTx
  );

  check(
    "burnFrom allowance consumed",
    finalAllowance === 0n,
    "Remaining allowance: " + finalAllowance.toString()
  );

  // --------------------------------------------------
  // 6. RESTORE TEST WALLET BALANCE
  // --------------------------------------------------

  console.log("\n===== RESTORING TEST BALANCES =====");

  const remainingWalletBalance = raw(
    await ownerContract.balanceOf(testAddress).call()
  );

  if (remainingWalletBalance > 0n) {
    await send(
      testWeb,
      testContract.transfer(
        ownerAddress,
        remainingWalletBalance.toString()
      ),
      testAddress
    );
  }

  const finalSupply = raw(
    await ownerContract.totalSupply().call()
  );

  const finalOwnerBalance = raw(
    await ownerContract.balanceOf(ownerAddress).call()
  );

  const finalTestBalance = raw(
    await ownerContract.balanceOf(testAddress).call()
  );

  check(
    "Final supply does not exceed MAX_SUPPLY",
    finalSupply <= MAX_SUPPLY,
    format(finalSupply) + " / " + format(MAX_SUPPLY)
  );

  const finalOwner = normalizeAddress(
    await ownerContract.owner().call(),
    ownerWeb
  );

  check(
    "Final total supply restored",
    finalSupply === INITIAL_SUPPLY,
    format(finalSupply)
  );

  check(
    "Final owner balance restored",
    finalOwnerBalance === INITIAL_SUPPLY,
    format(finalOwnerBalance)
  );

  check(
    "Final test wallet balance",
    finalTestBalance === 0n,
    format(finalTestBalance)
  );

  check(
    "Ownership unchanged",
    finalOwner === ownerAddress,
    finalOwner
  );

  check(
    "Final supply accounting",
    finalOwnerBalance + finalTestBalance === finalSupply,
    "Account balances equal total supply"
  );

  result.deployer = ownerAddress;
  result.testWallet = testAddress;

  result.token = {
    name,
    symbol,
    decimals: Number(decimals),
    initialSupply: format(INITIAL_SUPPLY),
    maxSupply: format(MAX_SUPPLY),
    finalSupply: format(finalSupply)
  };

  result.overall = checks.every(item => item.passed)
    ? "PASS"
    : "CHECK REQUIRED";

  result.completedAt = new Date().toISOString();

  fs.writeFileSync(
    path.join(__dirname, "report.json"),
    JSON.stringify(result, null, 2)
  );

  console.log("\n===== REGRESSION SUMMARY =====");

  for (const item of checks) {
    console.log(
      `${item.passed ? "PASS" : "FAIL"} | ${item.name}`
    );
  }

  console.log("\nOVERALL:", result.overall);
  console.log("Checks:", checks.length);
  console.log("Transactions:", transactions.length);
  console.log("Report: report.json");

  if (result.overall !== "PASS") {
    process.exitCode = 1;
  }
}

main().catch(error => {
  console.error("\nREGRESSION RUNNER ERROR:", error.message);

  result.overall = "CHECK REQUIRED";
  result.error = error.message;
  result.completedAt = new Date().toISOString();

  try {
    fs.writeFileSync(
      path.join(__dirname, "report.json"),
      JSON.stringify(result, null, 2)
    );
  } catch (_) {}

  process.exitCode = 1;
});
