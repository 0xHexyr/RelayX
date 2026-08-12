// src/lib/useVault.js
//
// Every hook here that touches a specific vault takes `vaultAddress` as a
// parameter — nothing is a fixed env-config address anymore. The one thing
// that IS fixed is the factory. Components get their vault address from
// useMyVault() (owner) or useMyGuardianVaults() (guardian) and pass it down.

import { useAccount, useReadContract, useWriteContract, useWatchContractEvent } from "wagmi";
import { vaultAbi, priceReaderAddress, priceReaderAbi, factoryAddress, factoryAbi } from "./config";

const STATE_LABELS = ["active", "warning", "triggered", "finalized"];

/// Looks up the connected wallet's own vault via the factory registry.
/// Returns undefined while loading/disconnected, or null if the connected
/// wallet has no vault yet (frontend should route to the setup flow).
export function useMyVault() {
  const { address } = useAccount();
  const { data, isLoading } = useReadContract({
    address: factoryAddress,
    abi: factoryAbi,
    functionName: "vaultsOwnedBy",
    args: [address],
    query: { enabled: Boolean(factoryAddress && address) },
  });
  const vaults = data;
  return {
    vaultAddress: vaults && vaults.length > 0 ? vaults[0] : (isLoading ? undefined : null),
    isLoading,
  };
}

/// Vaults where the connected wallet is a guardian, for the guardian tab.
export function useMyGuardianVaults() {
  const { address } = useAccount();
  const { data, isLoading } = useReadContract({
    address: factoryAddress,
    abi: factoryAbi,
    functionName: "vaultsGuardedBy",
    args: [address],
    query: { enabled: Boolean(factoryAddress && address) },
  });
  return { vaults: data || [], isLoading };
}

export function useCreateVault() {
  const { writeContract, isPending, error, data: hash } = useWriteContract();
  const createVault = ({ asset, inactivityPeriod, warningPeriod, gracePeriod, guardians, guardianThreshold }) =>
    writeContract({
      address: factoryAddress,
      abi: factoryAbi,
      functionName: "createVault",
      args: [asset, inactivityPeriod, warningPeriod, gracePeriod, guardians, guardianThreshold],
    });
  return { createVault, isPending, error, hash };
}

export function useVaultStatus(vaultAddress) {
  const enabled = Boolean(vaultAddress);

  const stateRead = useReadContract({
    address: vaultAddress,
    abi: vaultAbi,
    functionName: "state",
    query: { enabled },
  });
  const deadlineRead = useReadContract({
    address: vaultAddress,
    abi: vaultAbi,
    functionName: "nextDeadline",
    query: { enabled },
  });
  const totalDepositedRead = useReadContract({
    address: vaultAddress,
    abi: vaultAbi,
    functionName: "totalDeposited",
    query: { enabled },
  });

  useWatchContractEvent({
    address: vaultAddress,
    abi: vaultAbi,
    eventName: "StateChanged",
    enabled,
    onLogs: () => {
      stateRead.refetch();
      deadlineRead.refetch();
    },
  });
  useWatchContractEvent({
    address: vaultAddress,
    abi: vaultAbi,
    eventName: "CheckedIn",
    enabled,
    onLogs: () => deadlineRead.refetch(),
  });

  const stateIndex = stateRead.data !== undefined ? Number(stateRead.data) : undefined;

  return {
    phase: stateIndex !== undefined ? STATE_LABELS[stateIndex] : undefined,
    nextDeadline: deadlineRead.data,
    totalDeposited: totalDepositedRead.data,
    isLoading: stateRead.isLoading || deadlineRead.isLoading,
  };
}

export function useCheckIn(vaultAddress) {
  const { writeContract, isPending, error } = useWriteContract();
  const checkIn = () => writeContract({ address: vaultAddress, abi: vaultAbi, functionName: "checkIn" });
  return { checkIn, isPending, error };
}

export function useDeposit(vaultAddress) {
  const { writeContract, isPending, error } = useWriteContract();
  const deposit = (amount) => writeContract({ address: vaultAddress, abi: vaultAbi, functionName: "deposit", args: [amount] });
  return { deposit, isPending, error };
}

export function useApprove() {
  const { writeContract, isPending, error } = useWriteContract();
  // Standard ERC20 approve — spender is the vault, not the factory.
  const erc20Abi = [{ type: "function", name: "approve", stateMutability: "nonpayable", inputs: [{ type: "address" }, { type: "uint256" }], outputs: [{ type: "bool" }] }];
  const approve = (tokenAddress, spender, amount) =>
    writeContract({ address: tokenAddress, abi: erc20Abi, functionName: "approve", args: [spender, amount] });
  return { approve, isPending, error };
}

export function useSetBeneficiaries(vaultAddress) {
  const { writeContract, isPending, error } = useWriteContract();
  const setBeneficiaries = (beneficiaries) =>
    writeContract({ address: vaultAddress, abi: vaultAbi, functionName: "setBeneficiaries", args: [beneficiaries] });
  return { setBeneficiaries, isPending, error };
}

export function useVoteCancel(vaultAddress) {
  const { writeContract, isPending, error } = useWriteContract();
  const voteCancel = () => writeContract({ address: vaultAddress, abi: vaultAbi, functionName: "voteCancel" });
  return { voteCancel, isPending, error };
}

export function useHasVotedCancel(vaultAddress, account) {
  return useReadContract({
    address: vaultAddress,
    abi: vaultAbi,
    functionName: "hasVotedCancel",
    args: [account],
    query: { enabled: Boolean(vaultAddress && account) },
  });
}

export function useClaimableAmount(vaultAddress, account) {
  return useReadContract({
    address: vaultAddress,
    abi: vaultAbi,
    functionName: "claimableAmount",
    args: [account],
    query: { enabled: Boolean(vaultAddress && account) },
  });
}

export function useClaim(vaultAddress) {
  const { writeContract, isPending, error } = useWriteContract();
  const claim = () => writeContract({ address: vaultAddress, abi: vaultAbi, functionName: "claim" });
  return { claim, isPending, error };
}

/// USD-cents estimate for a raw FXRP amount, via the FTSO-backed price reader.
/// Optional — only resolves if VITE_PRICE_READER_ADDRESS is set.
export function useFxrpUsdEstimate(fxrpAmountWei) {
  return useReadContract({
    address: priceReaderAddress,
    abi: priceReaderAbi,
    functionName: "fxrpAmountToUsdCents",
    args: [fxrpAmountWei],
    query: { enabled: Boolean(priceReaderAddress && fxrpAmountWei) },
  });
}
