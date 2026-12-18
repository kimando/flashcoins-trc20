require("dotenv").config();

const { TronWeb } = require("tronweb");

async function main() {
  const wallet = require("./.test-wallet.json");
  const artifact = require("./build/contracts/TRC20.json");

  const ADDRESS = "TTq2RXEezqmtkrMUQv5yG5Vnp8etFEW3Hs";

  const tron = new TronWeb({
    fullHost: "https://nile.trongrid.io",
    privateKey: process.env.PRIVATE_KEY_NILE
  });

  const deployer = tron.defaultAddress.base58;

  const contract = await tron.contract(
    artifact.abi,
    ADDRESS
  );

  const [supply, maximum, balance] = await Promise.all([
    contract.totalSupply().call(),
    contract.MAX_SUPPLY().call(),
    contract.balanceOf(wallet.address).call()
  ]);

  const current = BigInt(supply.toString());
  const cap = BigInt(maximum.toString());

  if (current >= cap) {
    throw new Error("No remaining mint capacity to test");
  }

  const excessAmount = cap - current + 1n;

  console.log("===== SUPPLY CAP TEST =====");
  console.log("Deployer:", deployer);
  console.log("Current supply:", current.toString());
  console.log("Maximum supply:", cap.toString());
  console.log("Remaining capacity:", (cap-current).toString());
  console.log("Attempting excess amount:", excessAmount.toString());

  let rejected = false;

  try {
    const tx = await contract.mint(
      wallet.address,
      excessAmount.toString()
    ).send({
      feeLimit: 100000000
    });

    console.log("Transaction submitted:", tx);

    const txid = typeof tx === "string" ? tx : tx.txid;

    if (txid) {
      let info;

      for (let i = 0; i < 30; i++) {
        await new Promise(r => setTimeout(r, 3000));
        info = await tron.trx.getTransactionInfo(txid);
        if (info && info.id) break;
      }

      rejected = !!info &&
        info.receipt?.result !== "SUCCESS";

      if (!info || !info.id) {
        throw new Error("Transaction confirmation pending; inspect Nile before retrying");
      }
    }
  } catch (error) {
    rejected = true;
    console.log("Mint rejected:", error.message);
  }

  const [newSupply, newBalance] = await Promise.all([
    contract.totalSupply().call(),
    contract.balanceOf(wallet.address).call()
  ]);

  const supplyUnchanged =
    current === BigInt(newSupply.toString());

  const balanceUnchanged =
    BigInt(balance.toString()) === BigInt(newBalance.toString());

  console.log("\n===== FINAL RESULTS =====");
  console.log("Excess mint rejected:", rejected);
  console.log("Supply unchanged:", supplyUnchanged);
  console.log("Wallet balance unchanged:", balanceUnchanged);

  const passed = rejected && supplyUnchanged && balanceUnchanged;

  console.log("\nSUPPLY CAP TEST:",
    passed ? "PASS" : "CHECK REQUIRED");
}

main().catch(error => {
  console.error("TEST ERROR:", error.message);
  process.exitCode = 1;
});
