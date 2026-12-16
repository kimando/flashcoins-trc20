require("dotenv").config();

const { TronWeb } = require("tronweb");

async function main() {
  const fs = require("fs");

  const ARTIFACT = require("./build/contracts/TRC20.json");
  const CONTRACT = "TTq2RXEezqmtkrMUQv5yG5Vnp8etFEW3Hs";

  if (!process.env.PRIVATE_KEY_NILE) {
    throw new Error("PRIVATE_KEY_NILE missing");
  }

  const wallet = require("./.test-wallet.json");

  if (!wallet.address || !TronWeb.isAddress(wallet.address)) {
    throw new Error("Invalid test wallet address");
  }

  const tron = new TronWeb({
    fullHost: "https://nile.trongrid.io",
    privateKey: process.env.PRIVATE_KEY_NILE
  });

  const deployer = tron.defaultAddress.base58;
  const contract = await tron.contract(ARTIFACT.abi, CONTRACT);

  const owner = await contract.owner().call();
  const ownerAddress = owner.startsWith("41")
    ? TronWeb.address.fromHex(owner)
    : owner;

  if (ownerAddress !== deployer) {
    throw new Error("Deployer is not contract owner");
  }

  const amount = 100n * 10n ** 6n;

  const [supply, maximum, oldBalance] = await Promise.all([
    contract.totalSupply().call(),
    contract.MAX_SUPPLY().call(),
    contract.balanceOf(wallet.address).call()
  ]);

  if (BigInt(supply.toString()) + amount >
      BigInt(maximum.toString())) {
    throw new Error("Maximum supply would be exceeded");
  }

  console.log("===== PRE-MINT CHECK =====");
  console.log("Contract:", CONTRACT);
  console.log("Deployer:", deployer);
  console.log("Recipient:", wallet.address);
  console.log("Current supply:", supply.toString());
  console.log("Current test balance:", oldBalance.toString());
  console.log("Mint amount: 100 TRC-20");

  console.log("\nSubmitting mint transaction...");

  const tx = await contract.mint(
    wallet.address,
    amount.toString()
  ).send({
    feeLimit: 100000000
  });

  const txid = typeof tx === "string" ? tx : tx.txid || tx.transaction?.txID;

  console.log("Transaction:", txid);

  if (!txid) {
    throw new Error("Transaction ID unavailable; verify on Nile explorer");
  }

  let info;
  for (let i = 0; i < 20; i++) {
    await new Promise(resolve => setTimeout(resolve, 3000));
    info = await tron.trx.getTransactionInfo(txid);
    if (info && info.id) break;
  }

  if (!info || !info.id ||
      info.receipt?.result !== "SUCCESS") {
    throw new Error(
      "Mint transaction not confirmed successfully. Check transaction on Nile."
    );
  }

  const [newSupply, newBalance] = await Promise.all([
    contract.totalSupply().call(),
    contract.balanceOf(wallet.address).call()
  ]);

  console.log("\n===== POST-MINT VERIFICATION =====");
  console.log("New total supply:", newSupply.toString());
  console.log("New test wallet balance:", newBalance.toString());
  console.log("Mint transaction:", txid);
  console.log("Result: SUCCESS");
}

main().catch(error => {
  console.error("MINT ERROR:", error.message);
  process.exitCode = 1;
});
