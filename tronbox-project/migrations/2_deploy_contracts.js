
const TRC20 = artifacts.require("TRC20");

module.exports = async function (deployer, network, accounts) {
    if (!accounts || !accounts[0]) {
        throw new Error("Deployment account not detected");
    }

    const deployerAddress = accounts[0];

    console.log("Network:", network);
    console.log("Deployer:", deployerAddress);
    console.log("Token recipient:", deployerAddress);

    await deployer.deploy(
        TRC20,
        deployerAddress,
        { from: deployerAddress }
    );

    console.log("TRC20 deployment completed.");
    console.log("Initial supply assigned to:", deployerAddress);
};

