// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title EscrowPay
/// @notice Non-custodial tUSD8 escrow for freelance / service payments on
///         QDay Aevum Testnet (chain ID 44005).
///
/// Flow:
///   1. Payer creates an escrow; the tUSD8 amount is pulled into this
///      contract via transferFrom. State = Funded.
///   2. Payee marks the work delivered. State = Delivered.
///   3. Payer releases; funds go to the payee. State = Released.
///
/// Safety exits (funds can ONLY ever return to the payer, or go to the
/// payee on release — never anywhere else):
///   - cancel: payer, while Funded and at/before the deadline (work not
///     delivered yet) -> funds back to payer. State = Cancelled.
///   - refund: payer, while Funded and after the deadline passed without
///     delivery -> funds back to payer. State = Refunded.
///
/// There is no owner, no admin, and no arbitrary withdrawal function.
/// The contract holds only escrowed funds belonging to open escrows.

interface IERC20 {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
}

contract EscrowPay {
    enum State {
        Funded,
        Delivered,
        Released,
        Refunded,
        Cancelled
    }

    struct Escrow {
        address payer;
        address payee;
        uint256 amount;
        uint64 deadline;
        State state;
    }

    /// @notice The escrowed token (tUSD8 on QDay Aevum Testnet, 6 decimals).
    IERC20 public immutable token;

    Escrow[] private _escrows;

    // --- minimal inline reentrancy guard (no external imports) ---
    uint256 private _locked = 1;
    modifier nonReentrant() {
        require(_locked == 1, "EscrowPay: reentrant call");
        _locked = 2;
        _;
        _locked = 1;
    }

    event EscrowCreated(uint256 indexed id, address indexed payer, address indexed payee, uint256 amount, uint64 deadline);
    event Delivered(uint256 indexed id);
    event Released(uint256 indexed id, address indexed payee, uint256 amount);
    event Refunded(uint256 indexed id, address indexed payer, uint256 amount);
    event Cancelled(uint256 indexed id);

    constructor(address token_) {
        require(token_ != address(0), "EscrowPay: token is zero address");
        token = IERC20(token_);
    }

    /// @notice Create an escrow and pull `amount` of tUSD8 from the payer.
    /// @dev Payer must have approved this contract for at least `amount`.
    function createEscrow(address payee, uint256 amount, uint64 deadline) external nonReentrant returns (uint256 id) {
        require(payee != address(0), "EscrowPay: payee is zero address");
        require(payee != msg.sender, "EscrowPay: payee is payer");
        require(amount > 0, "EscrowPay: amount is zero");
        require(deadline > block.timestamp, "EscrowPay: deadline not in future");

        id = _escrows.length;
        _escrows.push(
            Escrow({payer: msg.sender, payee: payee, amount: amount, deadline: deadline, state: State.Funded})
        );

        // Interaction last: pull the funds in.
        require(token.transferFrom(msg.sender, address(this), amount), "EscrowPay: transferFrom failed");

        emit EscrowCreated(id, msg.sender, payee, amount, deadline);
    }

    /// @notice Payee signals the work is delivered. Funded -> Delivered.
    function markDelivered(uint256 id) external {
        Escrow storage e = _getEscrow(id);
        require(msg.sender == e.payee, "EscrowPay: not the payee");
        require(e.state == State.Funded, "EscrowPay: not funded");

        e.state = State.Delivered;
        emit Delivered(id);
    }

    /// @notice Payer releases the escrowed funds to the payee.
    ///         Delivered -> Released.
    function release(uint256 id) external nonReentrant {
        Escrow storage e = _getEscrow(id);
        require(msg.sender == e.payer, "EscrowPay: not the payer");
        require(e.state == State.Delivered, "EscrowPay: not delivered");

        uint256 amount = e.amount;
        address payee = e.payee;
        e.state = State.Released;

        require(token.transfer(payee, amount), "EscrowPay: transfer failed");
        emit Released(id, payee, amount);
    }

    /// @notice Payer reclaims funds after the deadline passed with no
    ///         delivery. Funded -> Refunded.
    function refund(uint256 id) external nonReentrant {
        Escrow storage e = _getEscrow(id);
        require(msg.sender == e.payer, "EscrowPay: not the payer");
        require(e.state == State.Funded, "EscrowPay: not funded");
        require(block.timestamp > e.deadline, "EscrowPay: deadline not passed");

        uint256 amount = e.amount;
        address payer = e.payer;
        e.state = State.Refunded;

        require(token.transfer(payer, amount), "EscrowPay: transfer failed");
        emit Refunded(id, payer, amount);
    }

    /// @notice Payer cancels an undelivered escrow at/before its deadline.
    ///         Funded -> Cancelled. (After the deadline, use refund().)
    function cancel(uint256 id) external nonReentrant {
        Escrow storage e = _getEscrow(id);
        require(msg.sender == e.payer, "EscrowPay: not the payer");
        require(e.state == State.Funded, "EscrowPay: not funded");
        require(block.timestamp <= e.deadline, "EscrowPay: deadline passed, use refund");

        uint256 amount = e.amount;
        address payer = e.payer;
        e.state = State.Cancelled;

        require(token.transfer(payer, amount), "EscrowPay: transfer failed");
        emit Cancelled(id);
    }

    /// @notice Read one escrow by id.
    function getEscrow(uint256 id)
        external
        view
        returns (address payer, address payee, uint256 amount, uint64 deadline, State state)
    {
        Escrow storage e = _getEscrow(id);
        return (e.payer, e.payee, e.amount, e.deadline, e.state);
    }

    /// @notice Total number of escrows ever created.
    function escrowCount() external view returns (uint256) {
        return _escrows.length;
    }

    function _getEscrow(uint256 id) internal view returns (Escrow storage) {
        require(id < _escrows.length, "EscrowPay: no such escrow");
        return _escrows[id];
    }
}
