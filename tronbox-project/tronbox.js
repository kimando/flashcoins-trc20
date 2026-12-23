require("dotenv").config();

const NILE_HOST = "https://nile.trongrid.io";
const NILE_NETWORK_ID = "3";

const privateKey = process.env.PRIVATE_KEY_NILE;

if (
    typeof privateKey !== "string" ||
    !/^[0-9a-fA-F]{64}$/.test(privateKey)
) {
    throw new Error(
        "Configuration blocked: PRIVATE_KEY_NILE is missing or invalid."
    );
}

module.exports = {
    networks: {
        nile: {
            privateKey,
            userFeePercentage: 100,
            feeLimit: 1000 * 1e6,
            fullHost: NILE_HOST,
            network_id: NILE_NETWORK_ID
        }
    },
    compilers: {
        solc: {
            version: "0.8.31",
            settings: {
                optimizer: {
                    enabled: true,
                    runs: 200
                }
            }
        }
    }
};
