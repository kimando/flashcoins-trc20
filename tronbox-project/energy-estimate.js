require("dotenv").config();

const { TronWeb } = require("tronweb");

const CONTRACT = "TTq2RXEezqmtkrMUQv5yG5Vnp8etFEW3Hs";
const RPC = "https://nile.trongrid.io";
const UNIT = 10n ** 6n;

async function main() {
  if (!process.env.PRIVATE_KEY_NILE) {
    throw new Error("PRIVATE_KEY_NILE missing from .env");
  }

  const wallet = require("./.test-wallet.json");

  if (!wallet.address || !TronWeb.isAddress(wallet.address)) {
    throw new Error("Invalid test wallet address");
  }

  const tron = new TronWeb({
    fullHost: RPC,
    privateKey: process.env.PRIVATE_KEY_NILE
  });

  const deployer = tron.defaultAddress.base58;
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
    throw new Error("STOP: deployer is not contract owner");
  }

  const supply = BigInt(supplyRaw.toString());
  const cap = BigInt(capRaw.toString());

  if (supply >= cap) {
    throw new Error("No remaining mint capacity");
  }

  const remaining = cap - supply;

  // ABI encode mint(address,uint256).
  const recipientHex = tron.address.toHex(wallet.address)
    .replace(/^41/i, "")
    .toLowerCase()
    .padStart(64, "0");

  const amountHex = remaining.toString(16).padStart(64, "0");
  const parameter = recipientHex + amountHex;

  const request = {
    owner_address: deployer,
    contract_address: CONTRACT,
    function_selector: "mint(address,uint256)",
    parameter,
    visible: true
  };

  async function post(endpoint) {
    const response = await fetch(RPC + endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request)
    });

    if (!response.ok) {
      throw new Error("HTTP " + response.status);
    }

    return response.json();
  }

  console.log("===== EXACT-CAP ENERGY ESTIMATE =====");
  console.log("Contract:", CONTRACT);
  console.log("Deployer:", deployer);
  console.log("Recipient:", wallet.address);
  console.log("Current supply:", supply.toString());
  console.log("Maximum supply:", cap.toString());
  console.log("Remaining tokens:", (remaining / UNIT).toString());

  let result;
  let energy;

  try {
    result = await post("/wallet/estimateenergy");

    if (result.result?.result === true &&
        result.energy_required) {
      energy = BigInt(result.energy_required);
      console.log("Estimation method: estimateenergy");
    }
  } catch (e) {
    console.log("estimateenergy unavailable:", e.message);
  }

  if (energy === undefined) {
    result = await post("/wallet/triggerconstantcontract");

    if (result.result?.result !== true ||
        !result.energy_used ||
        result.transaction?.ret?.[0]?.ret !== "SUCCESS") {
      throw new Error(
        "Simulation failed: " +
        JSON.stringify(result.result || result)
      );
    }

    energy = BigInt(result.energy_used);
    console.log("Estimation method: triggerconstantcontract");
  }

  const [chainParameters, resources] = await Promise.all([
    fetch(RPC + "/wallet/getchainparameters", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}"
    }).then(r => r.json()),

    fetch(RPC + "/wallet/getaccountresource", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        address: deployer,
        visible: true
      })
    }).then(r => r.json())
  ]);

  const energyFee = BigInt(
    chainParameters.chainParameter.find(
      p => p.key === "getEnergyFee"
    ).value
  );

  const available = BigInt(resources.EnergyLimit || 0) -
                    BigInt(resources.EnergyUsed || 0);

  const energyShortfall = energy > available
    ? energy - available
    : 0n;

  const estimatedSun = energyShortfall * energyFee;
  const estimatedTrx = Number(estimatedSun) / 1e6;
  const bufferedTrx = Number(estimatedSun * 120n / 100n) / 1e6;

  console.log("\n===== ESTIMATION RESULTS =====");
  console.log("Estimated Energy:", energy.toString());
  console.log("Available Energy:", available.toString());
  console.log("Energy shortfall:", energyShortfall.toString());
  console.log("Energy price (SUN):", energyFee.toString());
  console.log("Estimated TRX burn:", estimatedTrx.toFixed(6));
  console.log("TRX budget with 20% buffer:", bufferedTrx.toFixed(6));

  console.log("\nNo transaction was signed or broadcast.");
  console.log("No tokens were minted.");
}

main().catch(error => {
  console.error("ESTIMATION ERROR:", error.message);
  process.exitCode = 1;
});
