// SPDX-License-Identifier: MIT
pragma solidity ^0.8.25;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice Stand-in for FXRP in local testing.
contract MockToken is ERC20 {
    constructor() ERC20("Mock FXRP", "mFXRP") {
        _mint(msg.sender, 1_000_000 ether);
    }
}
