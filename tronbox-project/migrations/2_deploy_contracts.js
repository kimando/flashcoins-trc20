const fs = require("fs");
const path = require("path");
const TRC20 = artifacts.require("TRC20");

module.exports = async function (deployer, network, accounts) {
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
                "Deployment blocked: an existing deployment record was found."
            );
        }

        let existing;

        try {
            existing = JSON.parse(
                fs.readFileSync(deploymentFile, "utf8")
            );
        } catch {
            throw new Error(
                "Deployment blocked: existing deployment record is unreadable."
            );
        }

        if (
            existing.network !== "nile" ||
            String(existing.network_id) !== "3" ||
            typeof existing.contract_address !== "string" ||
            !/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(
                existing.contract_address
            )
        ) {
            throw new Error(
                "Deployment blocked: existing deployment record is invalid."
            );
        }
    }

    let deployerAddress;

    if (Array.isArray(accounts)) {
        deployerAddress = accounts[0];
    } else if (typeof accounts === "string") {
        deployerAddress = accounts;
    } else if (accounts && accounts[0]) {
        deployerAddress = accounts[0];
    }

    if (
        typeof deployerAddress !== "string" ||
        !/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(deployerAddress)
    ) {
        throw new Error(
            "Deployment blocked: invalid deployer address."
        );
    }

    console.log("Nile deployment authorization checks: PASS");
    console.log("Deployer address validated.");

    await deployer.deploy(
        TRC20,
        deployerAddress,
        { from: deployerAddress }
    );

    console.log("TRC20 deployment completed.");
};
