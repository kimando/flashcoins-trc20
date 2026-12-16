require("dotenv").config({
  path: __dirname + "/.env"
});

const fs = require("fs");
const path = require("path");
const { TronWeb } = require("tronweb");

const ARTIFACT = require(
  "./build/contracts/TRC20.json"
);

const TRANSFER_TX =
  "28664074de1fbc834646ee6e0d1185b5b8bf6592384268177f71b9a855a6ea3f";

const checks = [];

const result = {
  network: "Nile testnet",
  timestamp: new Date().toISOString(),
  checks
};

function check(name, passed, detail) {
  checks.push({ name, passed, detail });
  console.log(
    `${passed ? "PASS" : "FAIL"} | ${name} | ${detail}`
  );
}

function format(value) {
  const n = BigInt(value.toString());

  return `${n / 1000000n}.${(n % 1000000n)
    .toString()
    .padStart(6, "0")}`;
}

async function main() {
  if (!process.env.PRIVATE_KEY_NILE) {
    throw new Error("PRIVATE_KEY_NILE missing from .env");
  }

  let rawAddress = ARTIFACT.networks?.["3"]?.address;

  if (!rawAddress) {
    const report = JSON.parse(
      fs.readFileSync(path.join(__dirname, "report.json"), "utf8")
    );

    if (report.network !== "Nile testnet" || !report.contract) {
      throw new Error("Valid Nile deployment report not found");
    }

    rawAddress = report.contract;
    console.log("Using existing Nile deployment report.");
  }

  const CONTRACT = TronWeb.isAddress(rawAddress)
    ? rawAddress
    : TronWeb.address.fromHex(rawAddress);

  if (!TronWeb.isAddress(CONTRACT)) {
    throw new Error("Invalid Nile contract address");
  }

  console.log("Contract:", CONTRACT);

  const wallet = require("./.test-wallet.json");

  const tron = new TronWeb({
    fullHost: "https://nile.trongrid.io",
    privateKey: process.env.PRIVATE_KEY_NILE
  });

  const DEPLOYER = tron.defaultAddress.base58;

  if (!DEPLOYER) {
    throw new Error("Nile deployer wallet unavailable");
  }

  check(
    "Contract address",
    TronWeb.isAddress(CONTRACT),
    CONTRACT
  );

  check(
    "Deployer address",
    TronWeb.isAddress(DEPLOYER),
    "Nile wallet loaded dynamically"
  );

  check(
    "Test wallet address",
    TronWeb.isAddress(wallet.address),
    wallet.address
  );

  const contract = await tron.contract().at(CONTRACT);

  const [
    name,
    symbol,
    decimals,
    supply,
    deployerBalance,
    testBalance,
    allowance,
    deployerTRX,
    testTRX
  ] = await Promise.all([
    contract.name().call(),
    contract.symbol().call(),
    contract.decimals().call(),
    contract.totalSupply().call(),
    contract.balanceOf(DEPLOYER).call(),
    contract.balanceOf(wallet.address).call(),
    contract.allowance(wallet.address, DEPLOYER).call(),
    tron.trx.getBalance(DEPLOYER),
    tron.trx.getBalance(wallet.address)
  ]);

  check("Token name", name === "TRC-20", String(name));
  check("Token symbol", symbol === "TRC-20", String(symbol));
  check("Decimals", Number(decimals) === 6, String(decimals));

  check(
    "Total supply readable",
    BigInt(supply.toString()) > 0n,
    format(supply)
  );

  check(
    "Deployer balance readable",
    BigInt(deployerBalance.toString()) >= 0n,
    format(deployerBalance)
  );

  check(
    "Test wallet balance readable",
    BigInt(testBalance.toString()) >= 0n,
    format(testBalance)
  );

  check(
    "Allowance cleared",
    BigInt(allowance.toString()) === 0n,
    format(allowance)
  );

  const info = await tron.trx.getTransactionInfo(TRANSFER_TX);

  check(
    "Second-wallet transfer receipt",
    !!info && info.receipt?.result === "SUCCESS",
    info?.receipt?.result || "Transaction not found"
  );

  result.contract = CONTRACT;
  result.deployer = DEPLOYER;
  result.testWallet = wallet.address;

  result.token = {
    name,
    symbol,
    decimals: Number(decimals)
  };

  result.balances = {
    totalSupply: format(supply),
    deployer: format(deployerBalance),
    testWallet: format(testBalance),
    allowance: format(allowance)
  };

  result.trxBalances = {
    deployer: (deployerTRX / 1e6).toFixed(6),
    testWallet: (testTRX / 1e6).toFixed(6)
  };

  result.overall = checks.every(c => c.passed)
    ? "PASS"
    : "CHECK REQUIRED";

  fs.writeFileSync(
    path.join(__dirname, "report.json"),
    JSON.stringify(result, null, 2)
  );

  console.log("\nOVERALL:", result.overall);
  console.log("Report saved to report.json");

  if (result.overall !== "PASS") {
    process.exitCode = 1;
  }
}

main().catch(error => {
  console.error("RUNNER ERROR:", error.message);
  process.exitCode = 1;
});
