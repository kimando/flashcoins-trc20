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

  let lastLookupError = null;

  for (let i = 0; i < 40; i++) {
    await new Promise(resolve =>
      setTimeout(resolve, 2000)
    );

    let info;

    try {
      info = await tron.trx.getTransactionInfo(txid);
      lastLookupError = null;
    } catch (error) {
      lastLookupError = String(error?.message || error);
      continue;
    }

    if (info && info.id) {
      const status = info.receipt?.result || "UNKNOWN";

      const record = transactions.find(
        item => item.txid === txid
      );

      const confirmed =
        status === "SUCCESS" || status === "FAILED";

      if (record) {
        record.status = confirmed ? status : "CONFIRMATION_UNKNOWN";
        record.confirmed = confirmed;
        if (!confirmed) {
          record.confirmationError =
            "Transaction receipt did not contain a definitive result";
        }
      } else {
        transactions.push({
          txid,
          status: confirmed ? status : "CONFIRMATION_UNKNOWN",
          confirmed,
          ...(confirmed ? {} : {
            confirmationError:
              "Transaction receipt did not contain a definitive result"
          })
        });
      }

      if (!confirmed) {
        lastLookupError =
          "Transaction receipt returned without a definitive result";
        continue;
      }

      if (status !== "SUCCESS") {
        throw new Error(
          "Transaction did not confirm successfully: " +
          txid + " (" + status + ")"
        );
      }

      return info;
    }
  }

  const record = transactions.find(
    item => item.txid === txid
  );

  if (record) {
    record.status = "CONFIRMATION_UNKNOWN";
    record.confirmed = false;
    record.confirmationError =
      lastLookupError ||
      "No confirmed transaction receipt returned within polling window";
  }

  throw new Error(
    "Transaction confirmation unresolved: " +
    txid +
    (
      lastLookupError
        ? " (Last lookup error: " + lastLookupError + ")"
        : ""
    )
  );
}

async function send(tron, method, from) {
  let tx;

  try {
    tx = await method.send({
      from,
      feeLimit: 100000000
    });
  } catch (error) {
    transactions.push({
      txid: null,
      status: "CONFIRMATION_UNKNOWN",
      confirmed: false,
      confirmationError:
        "Submission outcome is ambiguous: " +
        String(error?.message || error)
    });

    throw new Error(
      "Transaction submission outcome is unknown; " +
      "automatic cleanup must be skipped pending manual review"
    );
  }

  const txid = getTxId(tx);

  if (!txid) {
    transactions.push({
      txid: null,
      status: "CONFIRMATION_UNKNOWN",
      confirmed: false,
      confirmationError:
        "Transaction submission returned without a recognisable transaction ID"
    });

    throw new Error(
      "Transaction submitted but transaction ID unavailable; " +
      "automatic cleanup must be skipped pending manual review"
    );
  }

  transactions.push({
    txid,
    status: "SUBMITTED",
    confirmed: false
  });

  await confirmTransaction(tron, txid);

  return txid;
}


async function cleanupRegressionState(
  testWeb,
  ownerContract,
  testContract,
  ownerAddress,
  testAddress,
  baseline
) {
  const cleanup = {
    attempted: true,
    passed: false,
    checks: [],
    errors: [],
    finalState: {}
  };

  function record(name, passed, detail) {
    cleanup.checks.push({
      name,
      passed: Boolean(passed),
      detail: String(detail)
    });

    console.log(
      `${passed ? "PASS" : "FAIL"} | CLEANUP: ${name} | ${detail}`
    );
  }

  // Restore only transferable balance above the original baseline.
  try {
    const currentBalance = raw(
      await ownerContract.balanceOf(testAddress).call()
    );

    if (currentBalance > baseline.testBalance) {
      const excess = currentBalance - baseline.testBalance;

      await send(
        testWeb,
        testContract.transfer(
          ownerAddress,
          excess.toString()
        ),
        testAddress
      );
    }

    const restoredBalance = raw(
      await ownerContract.balanceOf(testAddress).call()
    );

    record(
      "Test wallet balance restored",
      restoredBalance === baseline.testBalance,
      format(restoredBalance)
    );
  } catch (error) {
    cleanup.errors.push("Balance restoration: " + error.message);
    record("Test wallet balance restoration", false, error.message);
  }

  // Restore the original allowance without changing token supply.
  try {
    const currentAllowance = raw(
      await ownerContract.allowance(
        testAddress,
        ownerAddress
      ).call()
    );

    if (currentAllowance !== baseline.allowance) {
      await send(
        testWeb,
        testContract.approve(
          ownerAddress,
          baseline.allowance.toString()
        ),
        testAddress
      );
    }

    const restoredAllowance = raw(
      await ownerContract.allowance(
        testAddress,
        ownerAddress
      ).call()
    );

    record(
      "Test wallet allowance restored",
      restoredAllowance === baseline.allowance,
      restoredAllowance.toString()
    );
  } catch (error) {
    cleanup.errors.push("Allowance restoration: " + error.message);
    record("Allowance restoration", false, error.message);
  }

  // Read final on-chain state independently of the restoration attempts.
  try {
    const [
      finalSupply,
      finalOwnerBalance,
      finalTestBalance,
      finalAllowance,
      finalOwner
    ] = await Promise.all([
      ownerContract.totalSupply().call(),
      ownerContract.balanceOf(ownerAddress).call(),
      ownerContract.balanceOf(testAddress).call(),
      ownerContract.allowance(testAddress, ownerAddress).call(),
      ownerContract.owner().call()
    ]);

    cleanup.finalState = {
      totalSupply: format(finalSupply),
      ownerBalance: format(finalOwnerBalance),
      testWalletBalance: format(finalTestBalance),
      allowance: raw(finalAllowance).toString(),
      owner: normalizeAddress(finalOwner, testWeb)
    };

    record(
      "Final supply within cap",
      raw(finalSupply) <= MAX_SUPPLY,
      format(finalSupply)
    );

    record(
      "Final total supply restored",
      raw(finalSupply) === baseline.supply,
      format(finalSupply)
    );

    record(
      "Final owner balance restored",
      raw(finalOwnerBalance) === baseline.ownerBalance,
      format(finalOwnerBalance)
    );

    record(
      "Final test wallet balance",
      raw(finalTestBalance) === baseline.testBalance,
      format(finalTestBalance)
    );

    record(
      "Final allowance",
      raw(finalAllowance) === baseline.allowance,
      raw(finalAllowance).toString()
    );

    record(
      "Ownership unchanged",
      cleanup.finalState.owner === ownerAddress,
      cleanup.finalState.owner
    );

    // Burns are irreversible here. Report the observed supply;
    // never mint replacement tokens during cleanup.
    cleanup.finalState.supplyChangeFromBaseline =
      (raw(finalSupply) - baseline.supply).toString();

  } catch (error) {
    cleanup.errors.push("Final-state verification: " + error.message);
    record("Final-state verification", false, error.message);
  }

  cleanup.passed =
    cleanup.errors.length === 0 &&
    cleanup.checks.length > 0 &&
    cleanup.checks.every(item => item.passed);

  result.cleanup = cleanup;

  return cleanup;
}

async function expectRejected(label, action) {
  try {
    await action();
  } catch (error) {
    const message = String(error?.message || error);

    if (
      message.startsWith(
        "The call has been reverted or has thrown an error."
      )
    ) {
      check(
        label,
        true,
        "TronWeb reported a contract execution revert"
      );
      return;
    }

    check(
      label,
      false,
      "Rejection not verified; call error: " + message
    );
    return;
  }

  check(
    label,
    false,
    "Operation unexpectedly accepted"
  );
}

const REPORT_PATH = require("path").join(
  __dirname,
  "report-" +
  new Date().toISOString().replace(/[:.]/g, "-") +
  "-pid" + process.pid +
  ".json"
);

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
    initialTestBalance,
    initialAllowance
  ] = await Promise.all([
    ownerContract.name().call(),
    ownerContract.symbol().call(),
    ownerContract.decimals().call(),
    ownerContract.owner().call(),
    ownerContract.totalSupply().call(),
    ownerContract.MAX_SUPPLY().call(),
    ownerContract.balanceOf(ownerAddress).call(),
    ownerContract.balanceOf(testAddress).call(),
    ownerContract.allowance(testAddress, ownerAddress).call()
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

  const originalSupplyMatches =
    raw(initialSupply) === INITIAL_SUPPLY;

  checks.push({
    name: "Original deployment supply",
    passed: originalSupplyMatches,
    detail:
      "Expected: " + format(INITIAL_SUPPLY) +
      "; observed: " + format(initialSupply)
  });

  console.log(
    `${originalSupplyMatches ? "PASS" : "FAIL"} | Original deployment supply | ` +
    "Expected: " + format(INITIAL_SUPPLY) +
    "; observed: " + format(initialSupply)
  );

  check(
    "Current balance allocation",
    raw(initialOwnerBalance) === raw(initialSupply) &&
    raw(initialTestBalance) === 0n,
    "Owner: " + format(initialOwnerBalance) +
    "; test wallet: " + format(initialTestBalance)
  );

  const baseline = {
    supply: raw(initialSupply),
    ownerBalance: raw(initialOwnerBalance),
    testBalance: raw(initialTestBalance),
    allowance: raw(initialAllowance)
  };

  check(
    "Initial allowance",
    baseline.allowance === 0n,
    baseline.allowance.toString()
  );

  let testFailure = null;
  let cleanupFailure = null;

  try {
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

    let capRevertVerified = false;
    let capRevertDetail = "";

    try {
      await ownerWeb.transactionBuilder.triggerConstantContract(
        CONTRACT,
        "mint(address,uint256)",
        { callValue: 0 },
        [
          { type: "address", value: testAddress },
          { type: "uint256", value: excess.toString() }
        ],
        ownerAddress
      );
    } catch (error) {
      capRevertDetail = String(error?.message || error);

      if (capRevertDetail === "REVERT opcode executed") {
        capRevertVerified = true;
      } else {
        throw error;
      }
    }

    check(
      "Minting beyond MAX_SUPPLY rejected",
      capRevertVerified,
      capRevertVerified
        ? "Non-broadcasting constant-contract simulation confirmed REVERT"
        : "Cap rejection was not verified"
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

    let unauthorizedRevertVerified = false;

    try {
      await testWeb.transactionBuilder.triggerConstantContract(
        CONTRACT,
        "mint(address,uint256)",
        { callValue: 0 },
        [
          { type: "address", value: testAddress },
          { type: "uint256", value: UNIT.toString() }
        ],
        testAddress
      );
    } catch (error) {
      const message = String(error?.message || error);

      if (message === "REVERT opcode executed") {
        unauthorizedRevertVerified = true;
      } else {
        throw error;
      }
    }

    check(
      "Non-owner mint rejected",
      unauthorizedRevertVerified,
      unauthorizedRevertVerified
        ? "Test-wallet constant-contract simulation confirmed REVERT"
        : "Unauthorized mint rejection was not verified"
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

  } catch (error) {
    testFailure = error;
    console.error("\\nREGRESSION TEST FAILURE:", error.message);
  } finally {
    try {
      const unresolvedTransaction = transactions.some(
        item => item.confirmed === false
      );

      if (unresolvedTransaction) {
        throw new Error(
          "Cleanup skipped: a submitted transaction remains unconfirmed. " +
          "Review its transaction ID and on-chain status before proceeding."
        );
      }

      await cleanupRegressionState(
        testWeb,
        ownerContract,
        testContract,
        ownerAddress,
        testAddress,
        baseline
      );
    } catch (error) {
      cleanupFailure = error;
      console.error("\\nCLEANUP FAILURE:", error.message);

      const cleanupSkipped =
        error.message.startsWith("Cleanup skipped:");

      result.cleanup = {
        attempted: !cleanupSkipped,
        passed: false,
        skipped: cleanupSkipped,
        errors: [error.message]
      };
    }
  }

  if (testFailure) {
    result.error = testFailure.message;
  }

  if (cleanupFailure) {
    result.cleanupError = cleanupFailure.message;
  }

  result.deployer = ownerAddress;
  result.testWallet = testAddress;

  result.token = {
    name,
    symbol,
    decimals: Number(decimals),
    initialSupply: format(INITIAL_SUPPLY),
    maxSupply: format(MAX_SUPPLY),
    finalSupply:
      result.cleanup?.finalState?.totalSupply ?? "UNAVAILABLE"
  };

  result.overall =
    !testFailure &&
    !cleanupFailure &&
    result.cleanup?.passed === true &&
    checks.every(item => item.passed)
      ? "PASS"
      : "CHECK REQUIRED";

  result.completedAt = new Date().toISOString();

  fs.writeFileSync(
    REPORT_PATH,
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
  console.log("Report:", path.basename(REPORT_PATH));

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
      REPORT_PATH,
      JSON.stringify(result, null, 2)
    );
  } catch (_) {}

  process.exitCode = 1;
});
