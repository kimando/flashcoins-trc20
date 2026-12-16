const TRC20 = artifacts.require("TRC20");

module.exports = async function (deployer, network, accounts) {

    let deployerAddress;

    if (Array.isArray(accounts)) {
        deployerAddress = accounts[0];
    } else if (typeof accounts === "string") {
        deployerAddress = accounts;
    } else if (accounts && accounts[0]) {
        deployerAddress = accounts[0];
    }

    console.log("Network:", network);
    console.log("Accounts type:", typeof accounts);
    console.log("Accounts array:", Array.isArray(accounts));
    console.log("Resolved deployer:", deployerAddress);

    if (
        typeof deployerAddress !== "string" ||
        !/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(deployerAddress)
    ) {
        throw new Error(
            "Invalid deployer address. Deployment aborted."
        );
    }

    console.log("Deployer address validated.");

    await deployer.deploy(
        TRC20,
        deployerAddress,
        { from: deployerAddress }
    );

    console.log("TRC20 deployment completed.");
};
