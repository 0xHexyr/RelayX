// SPDX-License-Identifier: MIT
pragma solidity ^0.8.25;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title InheritanceVault
/// @notice Non-custodial, on-chain inheritance vault for a single owner and a fixed
///         asset. Deposits stay in the contract; distribution is calculated on
///         finalize and beneficiaries pull their own share. No third party ever
///         custodies funds.
/// @dev MVP scope: single asset (FXRP or any ERC20-compatible token), native
///      Flare check-in only. FDC cross-chain proof-of-life and FTSO price
///      display are intentionally out of this contract — FTSO is a read-only
///      frontend concern, FDC is roadmap.
contract InheritanceVault is ReentrancyGuard {
    using SafeERC20 for IERC20;

    // ---------------------------------------------------------------------
    // Types
    // ---------------------------------------------------------------------

    enum State {
        Active, // owner checking in normally
        Warning, // inactivity period elapsed, warning window running
        Triggered, // warning window elapsed, grace period running
        Finalized // grace period elapsed, distribution calculated, claims open
    }

    struct Beneficiary {
        address account;
        uint16 bps; // basis points, 10_000 = 100%
    }

    // ---------------------------------------------------------------------
    // Storage
    // ---------------------------------------------------------------------

    address public immutable owner;
    IERC20 public immutable asset;

    uint256 public inactivityPeriod; // seconds of silence before Warning
    uint256 public warningPeriod; // seconds in Warning before Triggered
    uint256 public gracePeriod; // seconds in Triggered before Finalized

    uint256 public lastCheckIn;
    State public state;

    Beneficiary[] private _beneficiaries;
    mapping(address => uint16) public beneficiaryBps;

    // guardians, M-of-N
    mapping(address => bool) public isGuardian;
    uint256 public guardianCount;
    uint256 public guardianThreshold;

    // Cancel votes are scoped to a "round" that increments every time the
    // vault enters Triggered. This is what actually resets each guardian's
    // ability to vote on a fresh trigger cycle — clearing a flat
    // mapping(address => bool) between cycles would require iterating every
    // guardian, which a round counter avoids entirely.
    uint256 public cancelRound;
    mapping(uint256 => mapping(address => bool)) private _cancelVoteInRound;
    uint256 public cancelVotes;
    bool public cancelUsedThisTrigger; // one-shot pause per trigger cycle, per build-order spec

    uint256 public totalDeposited;
    uint256 public totalAtFinalize; // snapshot balance used for share calculation
    mapping(address => bool) public claimed;

    // ---------------------------------------------------------------------
    // Events
    // ---------------------------------------------------------------------

    event Deposited(address indexed from, uint256 amount);
    event BeneficiariesConfigured(Beneficiary[] beneficiaries);
    event PeriodsConfigured(uint256 inactivityPeriod, uint256 warningPeriod, uint256 gracePeriod);
    event CheckedIn(uint256 timestamp);
    event StateChanged(State from, State to);
    event GuardianCancelVoted(address indexed guardian, uint256 votes, uint256 threshold);
    event TriggerCancelled(address indexed byGuardianQuorum);
    event Finalized(uint256 totalAmount);
    event Claimed(address indexed beneficiary, uint256 amount);

    // ---------------------------------------------------------------------
    // Errors
    // ---------------------------------------------------------------------

    error NotOwner();
    error NotGuardian();
    error WrongState(State required, State actual);
    error BadBps();
    error NoBeneficiaries();
    error AlreadyClaimed();
    error NotABeneficiary();
    error NothingToClaim();
    error TooEarly();
    error ZeroAddress();
    error CancelAlreadyUsed();

    // ---------------------------------------------------------------------
    // Modifiers
    // ---------------------------------------------------------------------

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier onlyGuardian() {
        if (!isGuardian[msg.sender]) revert NotGuardian();
        _;
    }

    modifier inState(State required) {
        if (state != required) revert WrongState(required, state);
        _;
    }

    /// @dev Any authenticated owner call is itself a check-in — this is what
    ///      makes proof-of-life invisible instead of a separate ritual.
    modifier touchesVault() {
        _;
        if (msg.sender == owner && state == State.Active) {
            _checkIn();
        }
    }

    // ---------------------------------------------------------------------
    // Constructor
    // ---------------------------------------------------------------------

    constructor(
        address _owner,
        address _asset,
        uint256 _inactivityPeriod,
        uint256 _warningPeriod,
        uint256 _gracePeriod,
        address[] memory _guardians,
        uint256 _guardianThreshold
    ) {
        if (_owner == address(0) || _asset == address(0)) revert ZeroAddress();
        require(_guardianThreshold > 0 && _guardianThreshold <= _guardians.length, "bad threshold");

        owner = _owner;
        asset = IERC20(_asset);
        inactivityPeriod = _inactivityPeriod;
        warningPeriod = _warningPeriod;
        gracePeriod = _gracePeriod;

        for (uint256 i = 0; i < _guardians.length; i++) {
            if (_guardians[i] == address(0)) revert ZeroAddress();
            if (!isGuardian[_guardians[i]]) {
                isGuardian[_guardians[i]] = true;
                guardianCount++;
            }
        }
        guardianThreshold = _guardianThreshold;

        lastCheckIn = block.timestamp;
        state = State.Active;

        emit PeriodsConfigured(_inactivityPeriod, _warningPeriod, _gracePeriod);
    }

    // ---------------------------------------------------------------------
    // Owner: deposits & configuration (Active state only)
    // ---------------------------------------------------------------------

    function deposit(uint256 amount) external onlyOwner inState(State.Active) touchesVault {
        asset.safeTransferFrom(msg.sender, address(this), amount);
        totalDeposited += amount;
        emit Deposited(msg.sender, amount);
    }

    /// @notice Replace the beneficiary list. Only callable while Active —
    ///         config changes are locked out the moment Warning starts.
    function setBeneficiaries(Beneficiary[] calldata newBeneficiaries)
        external
        onlyOwner
        inState(State.Active)
        touchesVault
    {
        if (newBeneficiaries.length == 0) revert NoBeneficiaries();

        // clear old bps mapping
        for (uint256 i = 0; i < _beneficiaries.length; i++) {
            beneficiaryBps[_beneficiaries[i].account] = 0;
        }
        delete _beneficiaries;

        uint256 totalBps;
        for (uint256 i = 0; i < newBeneficiaries.length; i++) {
            Beneficiary calldata b = newBeneficiaries[i];
            if (b.account == address(0)) revert ZeroAddress();
            totalBps += b.bps;
            _beneficiaries.push(b);
            beneficiaryBps[b.account] = b.bps;
        }
        if (totalBps != 10_000) revert BadBps();

        emit BeneficiariesConfigured(newBeneficiaries);
    }

    function setPeriods(uint256 _inactivityPeriod, uint256 _warningPeriod, uint256 _gracePeriod)
        external
        onlyOwner
        inState(State.Active)
        touchesVault
    {
        inactivityPeriod = _inactivityPeriod;
        warningPeriod = _warningPeriod;
        gracePeriod = _gracePeriod;
        emit PeriodsConfigured(_inactivityPeriod, _warningPeriod, _gracePeriod);
    }

    function beneficiaries() external view returns (Beneficiary[] memory) {
        return _beneficiaries;
    }

    // ---------------------------------------------------------------------
    // Owner: proof of life
    // ---------------------------------------------------------------------

    /// @notice Explicit "I'm still here" call. Also callable implicitly by
    ///         touching any owner function above via the touchesVault modifier.
    function checkIn() external onlyOwner {
        // Allowed from Active or Warning — an owner coming back during the
        // warning window should be able to stand the vault back down without
        // needing guardian intervention.
        if (state != State.Active && state != State.Warning) {
            revert WrongState(State.Active, state);
        }
        _checkIn();
    }

    function _checkIn() internal {
        lastCheckIn = block.timestamp;
        if (state == State.Warning) {
            _setState(State.Active);
        }
        emit CheckedIn(block.timestamp);
    }

    // ---------------------------------------------------------------------
    // Public: state advancement (anyone can call — permissionless keepers)
    // ---------------------------------------------------------------------

    /// @notice Moves Active -> Warning once the inactivity period has elapsed.
    ///         Callable by anyone so a keeper bot (or the UI) can drive it —
    ///         the owner's silence is the only thing that matters.
    function markWarning() external inState(State.Active) {
        if (block.timestamp < lastCheckIn + inactivityPeriod) revert TooEarly();
        _setState(State.Warning);
    }

    /// @notice Moves Warning -> Triggered once the warning window has elapsed
    ///         without a check-in.
    function markTriggered() external inState(State.Warning) {
        if (block.timestamp < lastCheckIn + inactivityPeriod + warningPeriod) revert TooEarly();
        _setState(State.Triggered);
        cancelUsedThisTrigger = false;
        cancelVotes = 0;
        cancelRound++; // fresh voting round — every guardian can vote again
    }

    /// @notice Moves Triggered -> Finalized once the grace period has elapsed
    ///         without a guardian cancel. Snapshots the balance so later
    ///         deposits (there shouldn't be any post-trigger, but belt and
    ///         braces) don't get pulled into a stale share calculation.
    function finalize() external inState(State.Triggered) {
        if (block.timestamp < lastCheckIn + inactivityPeriod + warningPeriod + gracePeriod) {
            revert TooEarly();
        }
        if (_beneficiaries.length == 0) revert NoBeneficiaries();

        totalAtFinalize = asset.balanceOf(address(this));
        _setState(State.Finalized);
        emit Finalized(totalAtFinalize);
    }

    // ---------------------------------------------------------------------
    // Guardians: bounded cancel
    // ---------------------------------------------------------------------

    /// @notice A guardian votes to cancel the current trigger. Once threshold
    ///         is reached, the vault resets to Active and check-in resets.
    ///         This can only happen ONCE per trigger cycle — cancelUsedThisTrigger
    ///         prevents a compromised/malicious guardian set from griefing
    ///         beneficiaries by cancelling indefinitely. A second trigger after
    ///         a used cancel runs its full course to Finalized with no further
    ///         guardian override.
    function voteCancel() external onlyGuardian inState(State.Triggered) {
        if (cancelUsedThisTrigger) revert CancelAlreadyUsed();
        if (!_cancelVoteInRound[cancelRound][msg.sender]) {
            _cancelVoteInRound[cancelRound][msg.sender] = true;
            cancelVotes++;
        }
        emit GuardianCancelVoted(msg.sender, cancelVotes, guardianThreshold);

        if (cancelVotes >= guardianThreshold) {
            cancelUsedThisTrigger = true;
            cancelVotes = 0;
            lastCheckIn = block.timestamp;
            _setState(State.Active);
            emit TriggerCancelled(msg.sender);
        }
    }

    /// @notice Whether `account` has already voted to cancel in the current round.
    function hasVotedCancel(address account) external view returns (bool) {
        return _cancelVoteInRound[cancelRound][account];
    }

    // ---------------------------------------------------------------------
    // Beneficiaries: pull-based claim
    // ---------------------------------------------------------------------

    function claim() external nonReentrant inState(State.Finalized) {
        uint16 bps = beneficiaryBps[msg.sender];
        if (bps == 0) revert NotABeneficiary();
        if (claimed[msg.sender]) revert AlreadyClaimed();

        uint256 share = (totalAtFinalize * bps) / 10_000;
        if (share == 0) revert NothingToClaim();

        claimed[msg.sender] = true;
        asset.safeTransfer(msg.sender, share);
        emit Claimed(msg.sender, share);
    }

    /// @notice View helper for the "CLAIM YOUR INHERITANCE" screen —
    ///         lets the frontend show the amount before the beneficiary
    ///         connects a wallet to claim.
    function claimableAmount(address account) external view returns (uint256) {
        if (state != State.Finalized) return 0;
        if (claimed[account]) return 0;
        uint16 bps = beneficiaryBps[account];
        return (totalAtFinalize * bps) / 10_000;
    }

    // ---------------------------------------------------------------------
    // View helpers for the three-state UI
    // ---------------------------------------------------------------------

    function nextDeadline() external view returns (uint256) {
        if (state == State.Active) return lastCheckIn + inactivityPeriod;
        if (state == State.Warning) return lastCheckIn + inactivityPeriod + warningPeriod;
        if (state == State.Triggered) return lastCheckIn + inactivityPeriod + warningPeriod + gracePeriod;
        return 0;
    }

    // ---------------------------------------------------------------------
    // Internal
    // ---------------------------------------------------------------------

    function _setState(State newState) internal {
        State old = state;
        state = newState;
        emit StateChanged(old, newState);
    }
}
