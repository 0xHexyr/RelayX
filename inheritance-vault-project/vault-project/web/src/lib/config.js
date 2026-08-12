// src/lib/config.js
//
// Single source of truth for "what contract am I talking to, and on which
// chain." Every component imports vaultAddress / vaultAbi / priceReaderAddress
// from here — never hardcode an address in a component.

import { createConfig, http } from "wagmi";
import { defineChain } from "viem";
import vaultArtifact from "../abi/InheritanceVault.json";
import priceReaderArtifact from "../abi/VaultPriceReader.json";
import factoryArtifact from "../abi/VaultFactory.json";

export const coston2 = defineChain({
  id: 114,
  name: "Flare Testnet Coston2",
  nativeCurrency: { name: "Coston2 Flare", symbol: "C2FLR", decimals: 18 },
  rpcUrls: {
    default: { http: [import.meta.env.VITE_RPC_URL || "https://coston2-api.flare.network/ext/C/rpc"] },
  },
  blockExplorers: {
    default: { name: "Coston2 Explorer", url: "https://coston2-explorer.flare.network" },
  },
  testnet: true,
});

export const wagmiConfig = createConfig({
  chains: [coston2],
  transports: {
    [coston2.id]: http(),
  },
});

// The factory is the one fixed address the frontend needs — deployed once,
// shared by everyone. Individual vault addresses are NOT env config anymore;
// they're looked up per connected wallet via factory.vaultsOwnedBy(address).
// See useMyVault() in useVault.js.
export const factoryAddress = import.meta.env.VITE_FACTORY_ADDRESS;
export const factoryAbi = factoryArtifact.abi;

export const priceReaderAddress = import.meta.env.VITE_PRICE_READER_ADDRESS;

export const vaultAbi = vaultArtifact.abi;
export const priceReaderAbi = priceReaderArtifact.abi;
export const fxrpAddress = import.meta.env.VITE_FXRP_ADDRESS;

if (!factoryAddress) {
  console.warn(
    "VITE_FACTORY_ADDRESS is not set. Copy web/.env.local.example to web/.env.local " +
    "and fill it in with the address deploy-factory.js prints after you run it."
  );
}

