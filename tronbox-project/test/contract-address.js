const path = require("path");
const { TronWeb } = require("tronweb");

const deploymentPath = path.join(
  __dirname,
  "../deployment.json"
);

const deployment = require(deploymentPath);

if (deployment.network !== "nile" || deployment.network_id !== "3") {
  throw new Error("Only the configured Nile deployment is permitted");
}

const CONTRACT = deployment.contract_address;

if (!TronWeb.isAddress(CONTRACT)) {
  throw new Error("Invalid Nile contract address in deployment.json");
}

module.exports = CONTRACT;
