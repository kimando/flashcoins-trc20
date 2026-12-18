require("dotenv").config();

const { TronWeb } = require("tronweb");

const RPC = "https://nile.trongrid.io";
const CONTRACT = "TTq2RXEezqmtkrMUQv5yG5Vnp8etFEW3Hs";

async function main() {
  if (!process.env.PRIVATE_KEY_NILE) {
    throw new Error("PRIVATE_KEY_NILE missing");
  }

  const tron = new TronWeb({
    fullHost: RPC,
    privateKey: process.env.PRIVATE_KEY_NILE
  });

  const deployer = tron.defaultAddress.base58;
  const wallet = require("./.test-wallet.json");

  if (!wallet.address || !TronWeb.isAddress(wallet.address)) {
    throw new Error("Invalid test wallet address");
  }

  const contract = await tron.contract().at(CONTRACT);

  const [ownerRaw, supplyRaw, capRaw] = await Promise.all([
    contract.owner().call(),
    contract.totalSupply().call(),
    contract.MAX_SUPPLY().call()
  ]);

  const owner = String(ownerRaw).startsWith("41")
    ? tron.address.fromHex(String(ownerRaw))
    : String(ownerRaw);

  if (owner !== deployer) {
    throw new Error("Owner mismatch. Simulation stopped.");
  }

  const supply = BigInt(supplyRaw.toString());
  const cap = BigInt(capRaw.toString());

  if (supply >= cap) {
    throw new Error("No remaining mint capacity");
  }

  const remaining = cap - supply;

  const recipientHex = tron.address.toHex(wallet.address)
    .replace(/^41/i, "")
    .toLowerCase()
    .padStart(64, "0");

  const amountHex = remaining.toString(16).padStart(64, "0");

  const request = {
    owner_address: deployer,
    contract_address: CONTRACT,
    function_selector: "mint(address,uint256)",
    parameter: recipientHex + amountHex,
    visible: true
  };

  console.log("Running independent constant-contract simulation...");
  console.log("Current supply:", supply.toString());
  console.log("Maximum supply:", cap.toString());
  console.log("Exact mint amount:", remaining.toString());
  console.log("Recipient:", wallet.address);

  const response = await fetch(
    RPC + "/wallet/triggerconstantcontract",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(90000)
    }
  );

  if (!response.ok) {
    throw new Error("Nile HTTP error: " + response.status);
  }

  const result = await response.json();

  console.log("\n===== INDEPENDENT SIMULATION =====");
  console.log("Contract result:", JSON.stringify(result.result));

  if (
    result.result?.result !== true ||
    result.energy_used === undefined
  ) {
    console.log("Full response:", JSON.stringify(result, null, 2));
    throw new Error("Simulation did not confirm successful execution");
  }

  console.log("Energy used:", result.energy_used);
  console.log("Simulation: SUCCESS");
  console.log("Transaction broadcast: NO");
  console.log("Tokens minted: NO");

  console.log("\n===== COMPARISON =====");
  console.log("Previous estimate: 19517 Energy");
  console.log("Independent result:", result.energy_used);
  console.log(
    "Match:",
    BigInt(result.energy_used) === 19517n
  );
}

main().catch(error => {
  console.error("CHECK FAILED:", error.message);
  process.exitCode = 1;
});
