FlashCoins TRC-20

Capped mintable TRC-20 token contract deployed and tested on the TRON Nile testnet.

Token configuration

Property| Value
Name| TRC-20
Symbol| TRC-20
Decimals| 6
Initial supply| 900,000,000,000
Maximum supply| 1,800,000,000,000
Network| TRON Nile Testnet

Requirements

- Node.js
- npm
- TronBox
- A Nile testnet wallet for authorized deployment operations
- Nile testnet TRX for transaction fees

Installation

From the repository root:

npm install

Environment configuration

Create a local ".env" file in "tronbox-project/".

Set the Nile deployment key:

PRIVATE_KEY_NILE=YOUR_NILE_PRIVATE_KEY

Never commit ".env" or ".test-wallet.json".

The regression test runner reads its test wallet locally from ".test-wallet.json". Never publish its private key.

Compile

From the repository root:

cd tronbox-project
npx tronbox compile

Compilation regenerates the ignored build artifacts.

Deployment

The existing verified deployment is the target of the regression suite. Do not deploy another contract merely to run tests.

Any future deployment must be explicitly authorized and use the Nile testnet only.

Regression testing

From the repository root:

npm test

The unified test runner uses the deployed address recorded in the compiled TRC20 artifact and reads the test wallet locally.

The build artifact must therefore be available and contain the correct Nile deployment address before testing.

Security

- Never commit private keys, seed phrases or wallet files.
- Keep ".env" and ".test-wallet.json" local.
- Verify the target network and contract address before sending transactions.
- Review generated reports before publishing them.
- Test only against authorized Nile testnet accounts and contracts.

Deployment evidence

The project includes a regression report documenting the executed checks and transaction results. A successful regression suite is not a substitute for an independent smart-contract security audit.
