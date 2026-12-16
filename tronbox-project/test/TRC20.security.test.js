const TRC20 = artifacts.require("TRC20");
const { TronWeb } = require("tronweb");

contract("TRC20 - Security Edge Cases", (accounts) => {
  const owner = accounts[0];

  const alice = TronWeb.address.fromHex(
    "410000000000000000000000000000000000000001"
  );

  const bob = TronWeb.address.fromHex(
    "410000000000000000000000000000000000000002"
  );

  const zeroAddress = TronWeb.address.fromHex(
    "410000000000000000000000000000000000000000"
  );

  const unit = 10n ** 6n;

  async function expectRevert(promise, message) {
    let rejected = false;

    try {
      await promise;
    } catch (error) {
      rejected = true;
    }

    assert.equal(rejected, true, message);
  }

  it("rejects transfers exceeding the sender's balance", async () => {
    const token = await TRC20.deployed();

    await expectRevert(
      token.transfer(
        bob,
        (900_000_000_000n * unit).toString()
      , { from: alice }),
      "Transfer exceeding balance should fail"
    );
  });

  it("rejects transferFrom exceeding the approved allowance", async () => {
    const token = await TRC20.deployed();

    await expectRevert(
      token.transferFrom(
        owner,
        bob,
        "1"
      , { from: alice }),
      "Transfer exceeding allowance should fail"
    );
  });

  it("rejects approval of the zero address on-chain", async () => {
    const token = await TRC20.deployed();

    const zeroAddress = TronWeb.address.fromHex(
        "410000000000000000000000000000000000000000"
    );

    const tx = await token.approve(
        zeroAddress,
        "1",
        { from: owner }
    );

    const txID = typeof tx === "string" ? tx : tx.txid;

    assert(txID, "Transaction ID missing");

    let info = {};

for (let i = 0; i < 30; i++) {
    const response = await fetch(
        "https://nile.trongrid.io/wallet/gettransactioninfobyid",
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({ value: txID })
        }
    );

    info = await response.json();

    if (info.receipt && info.receipt.result) {
        break;
    }

    await new Promise(resolve =>
        setTimeout(resolve, 1000)
    );
}

console.log("ZERO ADDRESS RECEIPT:", info.receipt);
console.log("ZERO ADDRESS RESULT:", info.result);

assert.equal(
    info.receipt && info.receipt.result,
    "REVERT",
    "Approval to zero address must revert on-chain"
);

assert.equal(
    info.result,
    "FAILED",
    "Zero-address approval transaction must fail"
   );
});

  it("allows zero-value transfers without changing balances", async () => {
    const token = await TRC20.deployed();

    const before = await token.balanceOf(owner);

    await token.transfer(alice, "0", { from: owner });

    const after = await token.balanceOf(owner);

    assert.equal(after.toString(), before.toString());
  });

  it("preserves balances during self-transfers", async () => {
    const token = await TRC20.deployed();

    const before = await token.balanceOf(owner);

    await token.transfer(owner, "100", { from: owner });

    const after = await token.balanceOf(owner);

    assert.equal(after.toString(), before.toString());
  });

  it("allows zero-value burns without changing supply", async () => {
    const token = await TRC20.deployed();

    const before = await token.totalSupply();

    await token.burn("0", { from: owner });

    const after = await token.totalSupply();

    assert.equal(after.toString(), before.toString());
  });

  it("keeps total supply equal to the sum of tested account balances", async () => {
    const token = await TRC20.deployed();

    const ownerBalance = BigInt(
      (await token.balanceOf(owner)).toString()
    );

    const aliceBalance = BigInt(
      (await token.balanceOf(alice)).toString()
    );

    const bobBalance = BigInt(
      (await token.balanceOf(bob)).toString()
    );

    const supply = BigInt(
      (await token.totalSupply()).toString()
    );

    assert.equal(
      (ownerBalance + aliceBalance + bobBalance).toString(),
      supply.toString(),
      "Account balances should equal total supply"
    );
  });

  it("enforces zero-reset allowance updates", async () => {
  const token = await TRC20.deployed();

  const first = 10n * unit;
  const replacement = 5n * unit;

  // Set the initial allowance.
  await token.approve(
    bob,
    first.toString(),
    { from: owner }
  );

  assert.equal(
    (await token.allowance(owner, bob)).toString(),
    first.toString()
  );

  // Direct non-zero replacement must fail on-chain.
const replacementTx = await token.approve(
  bob,
  replacement.toString(),
  { from: owner }
);

const replacementTxID =
  typeof replacementTx === "string"
    ? replacementTx
    : replacementTx.txid;

assert(replacementTxID, "Replacement transaction ID missing");

let replacementInfo = {};

for (let i = 0; i < 30; i++) {
  const response = await fetch(
    "https://nile.trongrid.io/wallet/gettransactioninfobyid",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        value: replacementTxID
      })
    }
  );

  replacementInfo = await response.json();

  if (replacementInfo.receipt?.result) break;

  await new Promise(resolve => setTimeout(resolve, 1000));
}

assert.equal(
  replacementInfo.receipt?.result,
  "REVERT",
  "Non-zero allowance replacement must revert on-chain"
);

assert.equal(
  replacementInfo.result,
  "FAILED",
  "Replacement transaction must fail"
);

  // Reset allowance and wait for confirmation.
await token.approve(bob, "0", { from: owner });

let resetAllowance = "";

for (let i = 0; i < 30; i++) {
    resetAllowance = (
        await token.allowance(owner, bob)
    ).toString();

    if (resetAllowance === "0") break;

    await new Promise(resolve =>
        setTimeout(resolve, 1000)
    );
}

assert.equal(
    resetAllowance,
    "0",
    "Allowance must reset to zero before replacement"
);


// Approve the replacement amount.
const replacementApproval = await token.approve(
    bob,
    replacement.toString(),
    { from: owner }
);

const replacementApprovalTxID =
    typeof replacementApproval === "string"
        ? replacementApproval
        : replacementApproval.txid;

assert(
    replacementApprovalTxID,
    "Replacement approval transaction ID missing"
);

// Wait for blockchain confirmation.
let approvalInfo = {};

for (let i = 0; i < 60; i++) {
    const response = await fetch(
        "https://nile.trongrid.io/wallet/gettransactioninfobyid",
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                value: replacementApprovalTxID
            })
        }
    );

    approvalInfo = await response.json();

    if (approvalInfo.receipt?.result) break;

    await new Promise(resolve =>
        setTimeout(resolve, 1000)
    );
}

assert.equal(
    approvalInfo.receipt?.result,
    "SUCCESS",
    "Replacement approval must succeed on-chain"
);

// Verify the final allowance.
const finalAllowance = (
    await token.allowance(owner, bob)
).toString();

assert.equal(
    finalAllowance,
    replacement.toString(),
    "Replacement allowance must be recorded"
);
});

});
