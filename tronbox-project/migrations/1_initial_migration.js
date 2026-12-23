const fs = require("fs");
const path = require("path");
const Migrations = artifacts.require("Migrations.sol");

module.exports = async function (deployer, network) {
    if (network !== "nile") {
        throw new Error("Deployment blocked: Nile testnet only.");
    }

    if (process.env.ALLOW_NILE_DEPLOYMENT !== "true") {
        throw new Error(
            "Deployment blocked: ALLOW_NILE_DEPLOYMENT=true is required."
        );
    }

    const deploymentFile = path.join(__dirname, "..", "deployment.json");

    if (fs.existsSync(deploymentFile)) {
        if (process.env.ALLOW_NILE_REDEPLOYMENT !== "true") {
            throw new Error(
                "Deployment blocked: deployment.json exists. " +
                "Explicit redeployment authorization is required."
            );
        }

        const deployment = JSON.parse(
            fs.readFileSync(deploymentFile, "utf8")
        );

        if (
            deployment.network !== "nile" ||
            String(deployment.network_id) !== "3" ||
            typeof deployment.contract_address !== "string" ||
            !/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(
                deployment.contract_address
            )
        ) {
            throw new Error(
                "Deployment blocked: existing deployment record is invalid."
            );
        }
    }

    console.log("Nile deployment authorization checks: PASS");

    await deployer.deploy(Migrations);

    console.log("Migrations helper deployment completed.");
};
