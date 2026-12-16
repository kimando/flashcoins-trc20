// SPDX-License-Identifier: MIT
pragma solidity 0.8.31;

contract TRC20 {
    string public constant name = "TRC-20";
    string public constant symbol = "TRC-20";
    uint8 public constant decimals = 6;

    uint256 public constant MAX_SUPPLY =
        1_800_000_000_000 * 10**6;

    uint256 private _totalSupply;

    address public owner;

    mapping(address => uint256) private _balances;
    mapping(address => mapping(address => uint256))
        private _allowances;

    event Transfer(
        address indexed from,
        address indexed to,
        uint256 value
    );

    event Approval(
        address indexed owner,
        address indexed spender,
        uint256 value
    );

    event OwnershipTransferred(
        address indexed previousOwner,
        address indexed newOwner
    );

    modifier onlyOwner() {
        require(msg.sender == owner, "Not authorized");
        _;
    }

    constructor(address recipient) {
        require(
            recipient != address(0),
            "Invalid recipient"
        );

        uint256 supply = 900_000_000_000 * 10**6;

        require(
            supply <= MAX_SUPPLY,
            "Initial supply exceeds cap"
        );

        owner = msg.sender;
        _totalSupply = supply;
        _balances[recipient] = supply;

        emit OwnershipTransferred(address(0), owner);
        emit Transfer(address(0), recipient, supply);
    }

    function totalSupply()
        external
        view
        returns (uint256)
    {
        return _totalSupply;
    }

    function balanceOf(address account)
        external
        view
        returns (uint256)
    {
        return _balances[account];
    }

    function allowance(
        address account,
        address spender
    )
        external
        view
        returns (uint256)
    {
        return _allowances[account][spender];
    }

    function transfer(
        address to,
        uint256 amount
    )
        external
        returns (bool)
    {
        _transfer(msg.sender, to, amount);
        return true;
    }

    function transferFrom(
        address from,
        address to,
        uint256 amount
    )
        external
        returns (bool)
    {
        uint256 permitted =
            _allowances[from][msg.sender];

        require(
            permitted >= amount,
            "Insufficient allowance"
        );

        _allowances[from][msg.sender] =
            permitted - amount;

        emit Approval(
            from,
            msg.sender,
            _allowances[from][msg.sender]
        );

        _transfer(from, to, amount);

        return true;
    }

    function approve(
        address spender,
        uint256 amount
    )
        external
        returns (bool)
    {
        require(
            spender != address(0),
            "Invalid spender"
        );

        require(
            amount == 0 ||
            _allowances[msg.sender][spender] == 0,
            "Approve non-zero allowance"
        );

        _allowances[msg.sender][spender] = amount;

        emit Approval(msg.sender, spender, amount);

        return true;
    }

    function burn(uint256 amount) external {
        require(
            _balances[msg.sender] >= amount,
            "Insufficient balance"
        );

        _balances[msg.sender] -= amount;
        _totalSupply -= amount;

        emit Transfer(
            msg.sender,
            address(0),
            amount
        );
    }

    function burnFrom(
        address account,
        uint256 amount
    ) external {
        require(
            account != address(0),
            "Invalid account"
        );

        uint256 permitted =
            _allowances[account][msg.sender];

        require(
            permitted >= amount,
            "Insufficient allowance"
        );

        require(
            _balances[account] >= amount,
            "Insufficient balance"
        );

        _allowances[account][msg.sender] =
            permitted - amount;

        emit Approval(
            account,
            msg.sender,
            _allowances[account][msg.sender]
        );

        _balances[account] -= amount;
        _totalSupply -= amount;

        emit Transfer(
            account,
            address(0),
            amount
        );
    }

    // Owner-controlled minting with a permanent supply cap.
    function mint(
        address to,
        uint256 amount
    ) external onlyOwner {
        require(
            to != address(0),
            "Invalid recipient"
        );

        require(
            amount > 0,
            "Amount must be positive"
        );

        require(
            amount <= MAX_SUPPLY - _totalSupply,
            "Maximum supply exceeded"
        );

        _totalSupply += amount;
        _balances[to] += amount;

        emit Transfer(
            address(0),
            to,
            amount
        );
    }

    // Ownership can be transferred, but not renounced.
    function transferOwnership(
        address newOwner
    ) external onlyOwner {
        require(
            newOwner != address(0),
            "Invalid new owner"
        );

        address previousOwner = owner;
        owner = newOwner;

        emit OwnershipTransferred(
            previousOwner,
            newOwner
        );
    }

    function _transfer(
        address from,
        address to,
        uint256 amount
    ) internal {
        require(
            from != address(0),
            "Invalid sender"
        );

        require(
            to != address(0),
            "Invalid recipient"
        );

        require(
            _balances[from] >= amount,
            "Insufficient balance"
        );

        _balances[from] -= amount;
        _balances[to] += amount;

        emit Transfer(from, to, amount);
    }
}
