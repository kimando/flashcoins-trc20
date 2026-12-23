require("dotenv").config();

const fs = require("fs");
const { TronWeb } = require("tronweb");

const CONTRACT = require("./test/contract-address");
const deployment = require("./deployment.json");
const testWallet = JSON.parse(
  fs.readFileSync("./.test-wallet.json", "utf8")
).address;

const ZERO_ADDRESS = "410000000000000000000000000000000000000000";

const tron = new TronWeb({
  fullHost: "https://nile.trongrid.io",
  privateKey: process.env.PRIVATE_KEY_NILE
});

const owner = tron.defaultAddress.base58;


const ownerHex = tron.address.toHex(owner);
const testHex = tron.address.toHex(testWallet);

let passed = 0;
let failed = 0;
let inconclusive = 0;

async function simulate(label, callerHex, method, parameters, expected) {
  try {
    const response =
      await tron.transactionBuilder.triggerConstantContract(
        CONTRACT,
        method,
        { callValue: 0 },
        parameters,
        callerHex
      );

    const accepted = response?.result?.result === true;

    if (accepted === expected) {
      console.log(`[PASS] ${label} — ${accepted ? "accepted" : "rejected"}`);
      passed++;
    } else {
      console.log(`[FAIL] ${label} — unexpected simulation result`);
      console.log("Result:", JSON.stringify(response.result));
      failed++;
    }
  } catch (error) {
    const message = String(error?.message || error);

    if (/REVERT opcode executed/i.test(message) && expected === false) {
      console.log(`[PASS] ${label} — TVM revert confirmed`);
      passed++;
    } else {
      console.log(`[INCONCLUSIVE] ${label} — simulation/API exception`);
      console.log("Reason:", message);
      inconclusive++;
    }
  }
}

async function readState() {
  const contract = await tron.contract().at(CONTRACT);

  const [
    supply,
    cap,
    currentOwner,
    ownerBalance,
    testBalance,
    allowance
  ] = await Promise.all([
    contract.totalSupply().call(),
    contract.MAX_SUPPLY().call(),
    contract.owner().call(),
    contract.balanceOf(owner).call(),
    contract.balanceOf(testWallet).call(),
    contract.allowance(owner, testWallet).call()
  ]);

  return {
    supply: String(supply),
    cap: String(cap),
    owner: String(currentOwner),
    ownerBalance: String(ownerBalance),
    testBalance: String(testBalance),
    allowance: String(allowance)
  };
}

async function verifyNileRpc() {
  const response = await fetch(
    "https://nile.trongrid.io/jsonrpc",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        method: "eth_chainId",
        params: [],
        id: 1
      })
    }
  );

  if (!response.ok) {
    throw new Error("Nile RPC HTTP check failed: " + response.status);
  }

  const result = await response.json();

  if (result?.result !== "0xcd8690dc") {
    throw new Error("Nile RPC chain ID verification failed");
  }

  console.log("Nile RPC chain ID: PASS");
}

async function main() {
  if (!process.env.PRIVATE_KEY_NILE) {
    throw new Error("Owner key is not configured");
  }

  if (deployment.network !== "nile" ||
      deployment.network_id !== "3") {
    throw new Error("Nile network guard failed");
  }

  if (CONTRACT !== deployment.contract_address) {
    throw new Error("Deployment address mismatch");
  }

  if (!TronWeb.isAddress(CONTRACT) ||
      !TronWeb.isAddress(owner) ||
      !TronWeb.isAddress(testWallet)) {
    throw new Error("Address validation failed");
  }

  await verifyNileRpc();

  console.log("===== FLASHCOINS NEGATIVE SECURITY TESTS =====");
  console.log("Network: Nile");
  console.log("Contract:", CONTRACT);
  console.log("Execution mode: CONSTANT SIMULATION ONLY");
  console.log("Transaction broadcast: DISABLED");

  const before = await readState();

  const rawOnChainOwner = before.owner;

  let onChainOwnerHex;

  if (
    typeof rawOnChainOwner === "string" &&
    rawOnChainOwner.startsWith("T") &&
    TronWeb.isAddress(rawOnChainOwner)
  ) {
    onChainOwnerHex = tron.address.toHex(rawOnChainOwner);
  } else if (
    typeof rawOnChainOwner === "string" &&
    /^41[0-9a-fA-F]{40}$/.test(rawOnChainOwner)
  ) {
    onChainOwnerHex = rawOnChainOwner;
  } else {
    throw new Error("Invalid on-chain owner address");
  }

  if (onChainOwnerHex.toLowerCase() !== ownerHex.toLowerCase()) {
    throw new Error("Signing address does not match on-chain owner");
  }

  console.log("Signing address / on-chain owner: PASS");

  console.log("\n===== INITIAL STATE =====");
  console.log(JSON.stringify(before, null, 2));

  const supply = BigInt(before.supply);
  const cap = BigInt(before.cap);
  const aboveCap = (cap - supply) + 1n;

  console.log("\n===== NEGATIVE TESTS =====");

  await simulate(
    "Approve zero address",
    ownerHex,
    "approve(address,uint256)",
    [
      { type: "address", value: ZERO_ADDRESS },
      { type: "uint256", value: "1" }
    ],
    false
  );

  await simulate(
    "Transfer to zero address",
    ownerHex,
    "transfer(address,uint256)",
    [
      { type: "address", value: ZERO_ADDRESS },
      { type: "uint256", value: "0" }
    ],
    false
  );

  await simulate(
    "Transfer with insufficient test-wallet balance",
    testHex,
    "transfer(address,uint256)",
    [
      { type: "address", value: owner },
      { type: "uint256", value: "1" }
    ],
    false
  );

  await simulate(
    "TransferFrom with insufficient allowance",
    testHex,
    "transferFrom(address,address,uint256)",
    [
      { type: "address", value: owner },
      { type: "address", value: testWallet },
      { type: "uint256", value: "1" }
    ],
    false
  );

  await simulate(
    "Unauthorized mint by test wallet",
    testHex,
    "mint(address,uint256)",
    [
      { type: "address", value: testWallet },
      { type: "uint256", value: "1" }
    ],
    false
  );

  await simulate(
    "Owner mint with zero amount",
    ownerHex,
    "mint(address,uint256)",
    [
      { type: "address", value: testWallet },
      { type: "uint256", value: "0" }
    ],
    false
  );

  await simulate(
    "Owner mint to zero address",
    ownerHex,
    "mint(address,uint256)",
    [
      { type: "address", value: ZERO_ADDRESS },
      { type: "uint256", value: "1" }
    ],
    false
  );

  await simulate(
    "Owner mint above remaining supply cap",
    ownerHex,
    "mint(address,uint256)",
    [
      { type: "address", value: testWallet },
      { type: "uint256", value: aboveCap.toString() }
    ],
    false
  );

  await simulate(
    "Unauthorized ownership transfer",
    testHex,
    "transferOwnership(address)",
    [
      { type: "address", value: testWallet }
    ],
    false
  );

  await simulate(
    "Ownership transfer to zero address",
    ownerHex,
    "transferOwnership(address)",
    [
      { type: "address", value: ZERO_ADDRESS }
    ],
    false
  );

  await simulate(
    "Burn with insufficient test-wallet balance",
    testHex,
    "burn(uint256)",
    [
      { type: "uint256", value: "1" }
    ],
    false
  );

  await simulate(
    "BurnFrom zero address",
    ownerHex,
    "burnFrom(address,uint256)",
    [
      { type: "address", value: ZERO_ADDRESS },
      { type: "uint256", value: "1" }
    ],
    false
  );

  await simulate(
    "BurnFrom without sufficient allowance",
    testHex,
    "burnFrom(address,uint256)",
    [
      { type: "address", value: owner },
      { type: "uint256", value: "1" }
    ],
    false
  );

  console.log("\n===== STATE INTEGRITY CHECK =====");

  const after = await readState();

  const unchanged =
    JSON.stringify(before) === JSON.stringify(after);

  console.log("Before:", JSON.stringify(before));
  console.log("After: ", JSON.stringify(after));

  if (unchanged) {
    console.log("[PASS] All monitored state remained unchanged");
    passed++;
  } else {
    console.log("[FAIL] Monitored state changed");
    failed++;
  }

  console.log("\n===== FINAL RESULTS =====");
  console.log("Passed:", passed);
  console.log("Failed:", failed);
  console.log("Inconclusive:", inconclusive);
  console.log("Total:", passed + failed + inconclusive);
  console.log("Transaction broadcast: NO");

  if (failed > 0 || inconclusive > 0) {
    console.log("OVERALL: REVIEW REQUIRED");
    process.exitCode = 1;
  } else {
    console.log("OVERALL: PASS");
  }
}

main().catch(error => {
  console.error("SECURITY RUNNER ERROR:", error.message);
  process.exitCode = 1;
});
