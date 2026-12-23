# Flaunch SDK

[![npm version](https://img.shields.io/npm/v/@flaunch/sdk.svg)](https://npmjs.com/package/@flaunch/sdk)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

TypeScript functions for launching, trading, claiming and staking on Flaunch V3. The SDK depends only on [viem](https://viem.sh).

Each write builder returns `{ address, abi, functionName, args, value? }`, which you can pass straight to viem's `simulateContract`, `writeContract` or `encodeFunctionData`. Reads and multi-step flows take viem clients.

```bash
pnpm add @flaunch/sdk@next viem
```

## Networks

| Chain | ID | Status |
| --- | --- | --- |
| Ethereum | 1 | v3.0.0 |
| Base | 8453 | v3.0.0 |
| Ink | 57073 | v3.0.0 |
| Robinhood | 4663 | v3.0.0 |
| Base Sepolia | 84532 | v3.0.0 |
| Sepolia | 11155111 | v3.0.0 |

`deployment(chainId)` returns the addresses. The Flaunch contracts have the same
address on every chain; the Uniswap V4 periphery differs. The ABIs are exported
by contract name, such as `LaunchpadAbi` and `LaunchpadPoolHookAbi`.
`FlaunchAbi` and `FlaunchPoolHookAbi` are aliases of those two.
`AtomicLaunchZapAbi` and `StakingRecipientAbi` are for contracts outside the
v3.0.0 deployment. The package is ESM only.

## Launch

A launch splits the supply across pairs and sends swap fees to recipients. Both splits are in basis points and must each total 10,000. The base fee runs from 100 to 1,000 bp. Every pool starts at the price that makes the whole supply worth `startingMarketCapEth`. An ERC20 pair also needs its `decimals` and its value in ETH (`ethPerToken`).

### Direct

`launcher` sends `Launchpad.launchWithExpectedNonce`, and the launch NFT goes to `owner`. The fee recipients must exist as clones first, so create the ones that are missing.

```ts
import { buildDirectLaunch, deployment, LaunchpadAbi, parseLaunch, resolveRecipients } from "@flaunch/sdk";
import { zeroAddress } from "viem";

const chainId = 8453;
const launcher = walletClient.account.address;
const specs = [
  { kind: "ADDRESS", address: creator, percentage: 7_500 },
  { kind: "BUY_AND_BURN", percentage: 2_500 },
] as const;

let { resolved, missingCalls } = await resolveRecipients(publicClient, chainId, specs);
if (missingCalls.length) {
  for (const missing of missingCalls) {
    await publicClient.waitForTransactionReceipt({ hash: await walletClient.writeContract(missing) });
  }
  ({ resolved } = await resolveRecipients(publicClient, chainId, specs));
}

const nonce = await publicClient.readContract({
  address: deployment(chainId).launchpad,
  abi: LaunchpadAbi,
  functionName: "tokenNonce",
  args: [launcher],
});
const call = buildDirectLaunch({
  chainId,
  launcher,
  nonce,
  name: "My Coin",
  symbol: "MINE",
  contractURI: "ipfs://<metadata cid>",
  baseFeeBps: 100,
  startingMarketCapEth: "4",
  pairs: [
    { token: zeroAddress, allocationBps: 5_000 },
    { token: usdc, allocationBps: 5_000, decimals: 6, ethPerToken: "0.0004" },
  ],
  recipients: resolved,
  owner: creator,
});
const hash = await walletClient.writeContract(call);
const { token, tokenId } = parseLaunch(await publicClient.waitForTransactionReceipt({ hash }), chainId);
```

Each launcher has its own nonce. The token address depends on the launcher and its nonce (`predictTokenAddress({ chainId, launcher, nonce })`), and an ERC20 pool's price depends on how that address sorts against the pair token. So `launcher` must be the account that sends the call. If it launches something else first, the launch reverts; read the nonce again and rebuild the call.

### Dev buy

The creator signs `LaunchZap.launch` and buys with ETH in the same transaction. A dev buy needs ETH-only pairs. Its recipients must already exist as clones, as for a direct launch.

```ts
import { buildDevBuyLaunch, quoteDevBuy } from "@flaunch/sdk";

const input = {
  chainId,
  name: "My Coin",
  symbol: "MINE",
  contractURI: "ipfs://<metadata cid>",
  baseFeeBps: 100,
  startingMarketCapEth: "4",
  pairs: [{ token: zeroAddress, allocationBps: 10_000 }],
  recipients: resolved,
  owner: creator,
  devBuy: { amount: parseEther("0.1"), minOutput: 0n },
  deadline,
};
const expected = await quoteDevBuy(publicClient, input, creator);
await walletClient.writeContract(buildDevBuyLaunch({ ...input, devBuy: { ...input.devBuy, minOutput: (expected * 99n) / 100n } }));
```

### Recipients

A recipient is an `ADDRESS`, `BUY_AND_BURN`, `OWNER` (the launch NFT's owner) or `NFT` (the owner of another NFT, by `collection` and `tokenId`).

- `resolveRecipients(client, chainId, specs)` looks up every clone. `resolved` lists the ones that exist with their percentages, and `missingCalls` has a `createRecipient` call for each of the others.
- `findRecipient(client, chainId, recipient)` returns one existing clone, or `null`. It takes the strategy without a percentage.
- `buildCreateRecipient(chainId, recipient)` creates one.
- `parseRecipients(receipt, chainId)` lists the clones that a transaction created or reused.

Recipient addresses are always looked up or read from receipts, never predicted.

## Swap

The currency you pay with picks the pool. ERC20 input goes through Permit2, so approve Permit2 on the token once, then sign a permit for the router.

```ts
import { quoteSwap, buildSwap, readPermit2Allowance, permitTypedData } from "@flaunch/sdk";

// Buy with ETH
const amountOut = await quoteSwap(publicClient, { chainId: 84532, tokenIn: zeroAddress, tokenOut: coin, amountIn, account });
await walletClient.writeContract(
  buildSwap({ chainId: 84532, tokenIn: zeroAddress, tokenOut: coin, amountIn, amountOutMinimum: (amountOut * 99n) / 100n, account, deadline }),
);

// Sell for ETH through Permit2
const { nonce } = await readPermit2Allowance(publicClient, 84532, account, coin);
const typedData = permitTypedData(84532, { token: coin, amount: amountIn, expiration: Number(deadline), nonce }, deadline);
const signature = await walletClient.signTypedData(typedData);
await walletClient.writeContract(
  buildSwap({ chainId: 84532, tokenIn: coin, tokenOut: zeroAddress, amountIn, amountOutMinimum, account, deadline, permit: { permit: typedData.message, signature } }),
);
```

`hookData`, when given, is passed to the Flaunch hook untouched. Pass the swapper as `account` to `quoteSwap` so the quote runs with the same sender as the swap; a fee calculator that checks the buyer in `hookData` rejects a quote without it.

## Fees and staking

- `buildDistribute(chainId, tokenId)` pushes a coin's accrued fees to its recipients. Anyone may call it.
- `buildBurnRoyaltyPermission(chainId, tokenId)` lets the launch NFT owner lock the fee route for good.
- `claimFees({ publicClient, walletClient }, chainId, beneficiary, currencies)` claims escrowed fees in one `claimBatch`. If the batch would revert, it claims each currency that has credit separately and returns the ones that revert in `failed`. A rejected wallet prompt or an RPC error throws.
- `buildStake(staking, amount)` and `buildWithdraw(staking, amount)` stake and unstake the coin. Approve the staking recipient on the coin before you stake.
- `claimStakingRewards(clients, staking, beneficiary, currencies)` moves staking rewards into the escrow and repeats while rewards have more intervals to process. Claim them afterwards with `claimFees`.

## Uploads

```ts
import { uploadImage, uploadMetadata } from "@flaunch/sdk";

const imageCid = await uploadImage(web2ApiUrl, file);
const metadataCid = await uploadMetadata(web2ApiUrl, { name: "My Coin", image: `ipfs://${imageCid}` });
// contractURI: `ipfs://${metadataCid}`
```

## Development

```bash
pnpm install
pnpm test           # builds, then runs test/*.test.ts against dist
pnpm test:package   # packs the tarball and type-checks a consumer against it
COIN=0x... RPC_URL=https://sepolia.base.org pnpm smoke   # quotes and simulates a buy and a Permit2 sell of a v3.0.0 Base Sepolia coin
```

With `PRIVATE_KEY` set, `pnpm smoke` sends the buy and the sell from that wallet and checks the receipts. It needs an RPC that serves `eth_simulateV1`.

To regenerate the ABIs after a contract change, build `flaunch-v3-protocol` next to this repo and run the generator:

```bash
(cd ../flaunch-v3-protocol && git submodule update --init --recursive && forge build)
pnpm generate:abis
pnpm generate:abis --check
```

## Releasing

The `Release` workflow publishes with the `NPM_TOKEN` secret:

- Every push to `master` publishes `<version>-next.<run>` on the `next` tag.
- A `v*` tag that matches `package.json` publishes that version on `latest`. Run `pnpm version <version>` and then `git push --follow-tags`. The version must not be a prerelease.
- After a release, bump `package.json` to the next version, for example `pnpm version patch --no-git-tag-version`. Otherwise every later `next` build publishes a prerelease of the released version, which sorts below `latest`.

## License

MIT
