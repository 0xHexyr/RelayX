// SPDX-License-Identifier: MIT
pragma solidity ^0.8.25;

import "./InheritanceVault.sol";

/// @title VaultFactory
/// @notice Deploys a fresh InheritanceVault per caller and keeps a registry
///         so the frontend can list "vaults I own" and "vaults where I'm a
///         guardian or beneficiary" without needing an off-chain indexer for
///         the MVP demo.
/// @dev Plain `new` deployment per vault, not a minimal-proxy clone. Clones
///      would be cheaper per-deployment but add proxy-pattern complexity and
///      a second contract to audit — not worth it for a handful of demo
///      vaults in a 4-day window. Worth revisiting if this becomes a real
///      product with many users.
contract VaultFactory {
    address[] public allVaults;
    mapping(address => address[]) public vaultsByOwner;
    mapping(address => address[]) public vaultsByGuardian;

    event VaultCreated(address indexed vault, address indexed owner, address indexed asset);

    function createVault(
        address asset,
        uint256 inactivityPeriod,
        uint256 warningPeriod,
        uint256 gracePeriod,
        address[] calldata guardians,
        uint256 guardianThreshold
    ) external returns (address vaultAddress) {
        InheritanceVault vault = new InheritanceVault(
            msg.sender,
            asset,
            inactivityPeriod,
            warningPeriod,
            gracePeriod,
            guardians,
            guardianThreshold
        );
        vaultAddress = address(vault);

        allVaults.push(vaultAddress);
        vaultsByOwner[msg.sender].push(vaultAddress);
        for (uint256 i = 0; i < guardians.length; i++) {
            vaultsByGuardian[guardians[i]].push(vaultAddress);
        }

        emit VaultCreated(vaultAddress, msg.sender, asset);
    }

    function allVaultsCount() external view returns (uint256) {
        return allVaults.length;
    }

    function vaultsOwnedBy(address account) external view returns (address[] memory) {
        return vaultsByOwner[account];
    }

    function vaultsGuardedBy(address account) external view returns (address[] memory) {
        return vaultsByGuardian[account];
    }
}
