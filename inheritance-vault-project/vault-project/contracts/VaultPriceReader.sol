// SPDX-License-Identifier: MIT
pragma solidity ^0.8.25;

import {ContractRegistry} from "@flarenetwork/flare-periphery-contracts/coston2/ContractRegistry.sol";
import {FtsoV2Interface} from "@flarenetwork/flare-periphery-contracts/coston2/FtsoV2Interface.sol";

/// @title VaultPriceReader
/// @notice Read-only helper that turns a vault's token balance into an
///         estimated USD figure using Flare's FTSOv2 block-latency feeds.
///         Deliberately kept separate from InheritanceVault — pricing is a
///         display concern, not something the vault's fund-safety logic
///         should depend on. If this contract or FTSO itself is ever wrong
///         or unavailable, the vault's deposits, check-ins, and distribution
///         must keep working exactly as before.
/// @dev Feed IDs are Flare's structured 21-byte encoding: 1 category byte
///      (0x01 = Crypto) + feed name ASCII, zero-padded. FLR/USD and XRP/USD
///      shown below are the standard IDs documented at dev.flare.network —
///      confirm against the live feed list before a demo, since Flare does
///      periodically add/retire feeds.
contract VaultPriceReader {
    FtsoV2Interface internal ftsoV2;

    bytes21 public constant FLR_USD_FEED = 0x01464c522f55534400000000000000000000000000;
    bytes21 public constant XRP_USD_FEED = 0x015852502f55534400000000000000000000000000; // FXRP priced via XRP/USD

    constructor() {
        ftsoV2 = ContractRegistry.getFtsoV2();
    }

    /// @notice Raw FLR/USD feed read: value, decimals, timestamp.
    /// @dev Not `view` — FtsoV2Interface.getFeedById is payable at the type
    ///      level even though the current fee is 0, so Solidity won't let it
    ///      be called from a view function. Off-chain callers (ethers/wagmi)
    ///      can still read this for free via eth_call without sending a real
    ///      transaction — eth_call doesn't require the function to be view.
    function getFlrUsd() public returns (uint256 value, int8 decimals, uint64 timestamp) {
        return ftsoV2.getFeedById(FLR_USD_FEED);
    }

    /// @notice Raw XRP/USD feed read — used as the FXRP price proxy.
    function getXrpUsd() public returns (uint256 value, int8 decimals, uint64 timestamp) {
        return ftsoV2.getFeedById(XRP_USD_FEED);
    }

    /// @notice Convert a raw FXRP token amount (18 decimals, matching the
    ///         vault's ERC20 balance units) into a USD estimate scaled to
    ///         2 decimal places (i.e. cents), for direct display.
    /// @dev If Flare turns on non-zero fees for getFeedById later, this needs
    ///      FeeCalculator and a payable path — don't assume free forever.
    function fxrpAmountToUsdCents(uint256 fxrpAmount) external returns (uint256 usdCents) {
        (uint256 price, int8 decimals, ) = getXrpUsd();
        // price is scaled by 10**decimals; fxrpAmount is 18-decimal token units
        uint256 numerator = fxrpAmount * price * 100;
        uint256 denominator = 10 ** (18 + uint8(decimals));
        return numerator / denominator;
    }
}
