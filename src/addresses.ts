import type { Address } from "viem";

export type Deployment = {
  launchpad: Address;
  launchpadPoolHook: Address;
  internalSwapPool: Address;
  baseTokenImplementation: Address;
  pairTokenWhitelist: Address;
  feeCalculator: Address;
  feeEscrow: Address;
  launchZap: Address;
  recipientFactory: Address;
  addressRecipient: Address;
  nftOwnerRecipient: Address;
  launchpadOwnerRecipient: Address;
  buyAndBurnRecipient: Address;
  uniswapHookEvents: Address;
  poolManager: Address;
  universalRouter: Address;
  v4Quoter: Address;
  permit2: Address;
};

// Flaunch v3.0.0 deploys through CREATE3, so its contracts share one address on every chain. Permit2 does too.
const shared = {
  launchpad: "0xB5f6652cfa3F7c518A772Cd6017C22D43C15fb53",
  launchpadPoolHook: "0x563693631b3d6858f845820756A7E971791AE5D4",
  internalSwapPool: "0x63176B18BD9EC7A607C2b54dcA9E20e2F0Bf97d1",
  baseTokenImplementation: "0xFf8E9eba54BF955130F62aC9694AE570BBb6dBC9",
  pairTokenWhitelist: "0x3A98e9273f281C28C4668b9eb8748c9Df59b4026",
  feeCalculator: "0x2154B3885561602BEFCEAe7CD1407e2616818BCD",
  feeEscrow: "0xBaf53E54947A61A0fFB5aCAF1049d6fA012585fa",
  launchZap: "0x70cdF76a106D9890Ed2476AF111C7732C6D5C8F3",
  recipientFactory: "0xF29163Edd664A2CeA5476d7331Bc1663DDF4718D",
  addressRecipient: "0xd39a5545A80F83Ac71b49e0e9D404Cf1341208a3",
  nftOwnerRecipient: "0x77Dfa15fa5d13847aC9A6e02c70de0d53fb0D65f",
  launchpadOwnerRecipient: "0x71701bC54e378ECDbCfDD5dC30A16583094d7648",
  buyAndBurnRecipient: "0x5d584CCFA46F046889dFbbC7E249CA7e541b8adD",
  uniswapHookEvents: "0xA2963f68868A39b8749cd87D52BA743d25bB0D11",
  permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3",
} as const;

// Uniswap V4 periphery per chain, with Universal Router 2.1.2
const deployments: Record<number, Deployment> = {
  // Ethereum
  1: {
    ...shared,
    poolManager: "0x000000000004444c5dc75cB358380D2e3dE08A90",
    universalRouter: "0x23617e59A5925b2A4Bf75d73ff6711cD0b29De85",
    v4Quoter: "0x99bd42B2B22e531f283b7F8a86dFf631EB16A9D1",
  },
  // Base
  8453: {
    ...shared,
    poolManager: "0x498581fF718922c3f8e6A244956aF099B2652b2b",
    universalRouter: "0xd6145b2D3F379919E8CdEda7B97e37c4b2Ca9c40",
    v4Quoter: "0xE1A6C5803e3c44368b171BD680c7D32dfc92CA47",
  },
  // Ink
  57073: {
    ...shared,
    poolManager: "0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32",
    universalRouter: "0x661E93cca42AfacB172121EF892830cA3b70F08d",
    v4Quoter: "0x8928074CA1b241D8Ec02815881c1Af11E8bC5219",
  },
  // Robinhood
  4663: {
    ...shared,
    poolManager: "0x8366a39CC670B4001A1121B8F6A443A643e40951",
    universalRouter: "0x204FAca1764B154221e35c0d20aBb3c525710498",
    v4Quoter: "0x8Dc178eFB8111BB0973Dd9d722ebeFF267c98F94",
  },
  // Base Sepolia
  84532: {
    ...shared,
    poolManager: "0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408",
    universalRouter: "0x8702463e73f74d0b6765aBceb314Ef07aCb92650",
    v4Quoter: "0x5e6B8B8AFA7e5CEF6C09dd2A67aBA9FB12C75623",
  },
  // Sepolia
  11155111: {
    ...shared,
    poolManager: "0xE03A1074c86CFeDd5C142C4F04F1a1536e203543",
    universalRouter: "0x7E4f6c5e954Da5c61B3423D81E2277431Ac043f3",
    v4Quoter: "0x68aFa8b853cAa7a2D40B0F6AEE5C4DbC147C8244",
  },
};

export function deployment(chainId: number): Deployment {
  const found = deployments[chainId];
  if (!found) throw new Error(`Flaunch V3 is not deployed on chain ${chainId}`);
  return found;
}
