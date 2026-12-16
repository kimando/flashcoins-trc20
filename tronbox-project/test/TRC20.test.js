const TRC20 = artifacts.require("TRC20");
const { TronWeb } = require("tronweb");

contract("TRC20", (accounts) => {
const owner = accounts[0];
const alice = TronWeb.address.fromHex(
  "410000000000000000000000000000000000000001"
);
const bob = TronWeb.address.fromHex(
  "410000000000000000000000000000000000000002"
);

  console.log("TEST ACCOUNTS:", accounts);
  const unit = 10n ** 6n;
  const initialSupply = 900_000_000_000n * unit;

  it("has the correct name, symbol and decimals", async () => {
    const token = await TRC20.deployed();

    assert.equal(await token.name(), "TRC-20");
    assert.equal(await token.symbol(), "TRC-20");
    assert.equal((await token.decimals()).toString(), "6");
  });

  it("assigns the full initial supply to the deployer", async () => {
    const token = await TRC20.deployed();

    assert.equal(
      (await token.totalSupply()).toString(),
      initialSupply.toString()
    );

    assert.equal(
      (await token.balanceOf(owner)).toString(),
      initialSupply.toString()
    );
  });

  it("transfers tokens between accounts", async () => {
    const token = await TRC20.deployed();
    const amount = 100n * unit;

    await token.transfer(alice, amount.toString(), { from: owner });

    assert.equal(
      (await token.balanceOf(alice)).toString(),
      amount.toString()
    );
  });

  it("supports approvals and transferFrom", async () => {
    const token = await TRC20.deployed();
    const amount = 25n * unit;

    const ownerBefore = BigInt(
        (await token.balanceOf(owner)).toString()
    );

    const bobBefore = BigInt(
        (await token.balanceOf(bob)).toString()
    );

    await token.approve(owner, amount.toString(), {
        from: owner
    });

    const allowanceBefore = await token.allowance(
        owner,
        owner
    );

    assert.equal(
        allowanceBefore.toString(),
        amount.toString()
    );

    console.log("\n===== TRANSFER DIAGNOSTICS =====");

console.log("Contract:", token.address);
console.log("Owner:", owner);
console.log("Bob:", bob);

console.log(
    "Allowance before:",
    (await token.allowance(owner, owner)).toString()
);

console.log(
    "Owner balance before:",
    (await token.balanceOf(owner)).toString()
);

console.log(
    "Bob balance before:",
    (await token.balanceOf(bob)).toString()
);

const transferReceipt = await token.transferFrom(
    owner,
    bob,
    amount.toString(),
    { from: owner }
);

console.log("BOB BASE58:", bob);

console.log(
    "BOB HEX:",
    TronWeb.address.toHex(bob)
);

console.log(
    "TRANSFER RECEIPT:",
    transferReceipt
);

const txId = typeof transferReceipt === "string"
    ? transferReceipt
    : transferReceipt.txid;

const response = await fetch(
    "https://nile.trongrid.io/wallet/gettransactioninfobyid",
    {
        method: "POST",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            value: txId
        })
    }
);

const txInfo = await response.json();

console.log(
    "ON-CHAIN TRANSACTION INFO:",
    JSON.stringify(txInfo, null, 2)
);

console.log("Transfer receipt:", transferReceipt);

console.log(
    "Allowance after:",
    (await token.allowance(owner, owner)).toString()
);

console.log(
    "Owner balance after:",
    (await token.balanceOf(owner)).toString()
);

console.log(
    "Bob balance after:",
    (await token.balanceOf(bob)).toString()
);

console.log("===== END DIAGNOSTICS =====\n");

    const ownerAfter = BigInt(
        (await token.balanceOf(owner)).toString()
    );

    const bobAfter = BigInt(
        (await token.balanceOf(bob)).toString()
    );

    const allowanceAfter = await token.allowance(
        owner,
        owner
    );

    assert.equal(
        (bobAfter - bobBefore).toString(),
        amount.toString(),
        "Bob must receive exactly 25 tokens"
    );

    assert.equal(
        (ownerBefore - ownerAfter).toString(),
        amount.toString(),
        "Owner must lose exactly 25 tokens"
    );

    assert.equal(
        allowanceAfter.toString(),
        "0",
        "Allowance must be consumed"
    );
  });

  it("allows holders to burn their own tokens", async () => {
    const token = await TRC20.deployed();
    const amount = 10n * unit;
    const before = BigInt((await token.totalSupply()).toString());

    await token.burn(amount.toString(), { from: owner });

    assert.equal(
      (await token.totalSupply()).toString(),
      (before - amount).toString()
    );
  });

  it("allows approved spending through burnFrom", async () => {
    const token = await TRC20.deployed();
    const amount = 5n * unit;

    await token.approve(owner, "0", { from: owner });
    await token.approve(owner, amount.toString(), { from: owner });
    await token.burnFrom(owner, amount.toString(), { from: owner });

    assert.equal(
      (await token.allowance(owner, owner)).toString(),
      "0"
    );
  });

  it("rejects transfers to the zero address", async () => {
    const token = await TRC20.deployed();
    const zeroAddress = TronWeb.address.fromHex(
      "410000000000000000000000000000000000000000"
    );

    let rejected = false;
    try {
      await token.transfer(zeroAddress, "1").call({ from: owner });
    } catch (error) {
      rejected = true;
    }

    assert.equal(rejected, true, "Transfer to zero address should be rejected");
  });
});
