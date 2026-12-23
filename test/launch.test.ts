import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createPublicClient,
  custom,
  decodeFunctionData,
  encodeAbiParameters,
  encodeEventTopics,
  encodeFunctionData,
  getAddress,
  keccak256,
  numberToHex,
  zeroAddress,
} from "viem";
import { baseSepolia } from "viem/chains";
import {
  buildDevBuyLaunch,
  buildDirectLaunch,
  LaunchpadAbi,
  LaunchZapAbi,
  parseLaunch,
  predictTokenAddress,
  quoteDevBuy,
} from "../dist/index.mjs";

const CHAINS = [1, 8453, 57073, 4663, 84532, 11155111];
const LAUNCHPAD = "0xB5f6652cfa3F7c518A772Cd6017C22D43C15fb53";
const LAUNCH_ZAP = "0x70cdF76a106D9890Ed2476AF111C7732C6D5C8F3";
const TOKEN_IMPLEMENTATION = "0xFf8E9eba54BF955130F62aC9694AE570BBb6dBC9";
const CREATOR = "0x1111111111111111111111111111111111111111";
const LAUNCHER = "0x2222222222222222222222222222222222222222";
const RECIPIENT = "0x3333333333333333333333333333333333333333";
// Halfway through the address space, so about half of all launched tokens sort on each side of it
const PAIR = "0x8000000000000000000000000000000000000000";

const NO_NFT_LINK = {
  collection: zeroAddress,
  tokenId: 0n,
  signer: zeroAddress,
  owner: zeroAddress,
  signature: "0x",
  timestamp: 0n,
};

const base = {
  chainId: 84532,
  name: "Test Coin",
  symbol: "TEST",
  contractURI: "ipfs://bafytest",
  baseFeeBps: 100,
  startingMarketCapEth: "4",
  owner: CREATOR,
  recipients: [{ recipient: RECIPIENT, percentage: 10_000 }],
};
const direct = {
  ...base,
  launcher: LAUNCHER,
  nonce: 0n,
  pairs: [
    { token: zeroAddress, allocationBps: 5_000 },
    { token: PAIR, allocationBps: 5_000, decimals: 6, ethPerToken: "0.0004" },
  ],
};
const devBuy = {
  ...base,
  pairs: [{ token: zeroAddress, allocationBps: 10_000 }],
  devBuy: { amount: 10n ** 17n, minOutput: 123n },
  deadline: 1_900_000_000n,
};

// CREATE2 of an ERC-1167 clone from raw words, independent of the ABI and address helpers the SDK uses
const word = (value) => BigInt(value).toString(16).padStart(64, "0");
function cloneAddress(deployer, implementation, saltWords) {
  const salt = keccak256(`0x${saltWords.map(word).join("")}`);
  const initcode = `0x3d602d80600a3d3981f3363d3d373d3d3d363d73${implementation.slice(2)}5af43d82803e903d91602b57fd5bf3`;
  const hash = keccak256(`0xff${deployer.slice(2)}${salt.slice(2)}${keccak256(initcode).slice(2)}`);
  return getAddress(`0x${hash.slice(-40)}`);
}

test("the independent clone math reproduces a token launched on Base Sepolia", () => {
  // The first launch of an earlier deployment, whose salt had no launcher
  assert.equal(
    cloneAddress("0x251156629AE9c766497E7cA83b89040Ba6D7999F", "0x5fDd35F39f71de3b28fe1DD67dE31AFB90A64823", [84532, 0]),
    "0x103C75830bf8c64A24C99D44c425347F1996Feb0",
  );
});

test("a predicted token is the CREATE2 clone salted with the chain, launcher and nonce", () => {
  const predicted = new Set();
  for (const chainId of CHAINS) {
    for (const launcher of [LAUNCHER, CREATOR]) {
      for (const nonce of [0n, 1n, 2n ** 200n]) {
        const token = predictTokenAddress({ chainId, launcher, nonce });
        assert.equal(token, cloneAddress(LAUNCHPAD, TOKEN_IMPLEMENTATION, [chainId, launcher, nonce]));
        predicted.add(token);
      }
    }
  }
  assert.equal(predicted.size, CHAINS.length * 2 * 3);
});

test("a direct launch encodes launchWithExpectedNonce on every chain", () => {
  for (const chainId of CHAINS) {
    const call = buildDirectLaunch({ ...direct, chainId, nonce: 7n });
    const { functionName, args } = decodeFunctionData({ abi: LaunchpadAbi, data: encodeFunctionData(call) });

    assert.equal(call.address, LAUNCHPAD);
    assert.equal(functionName, "launchWithExpectedNonce");
    const [nonce, name, symbol, baseFee, contractURI, pairedTokens, nftLink, recipients, owner] = args;
    assert.deepEqual([nonce, name, symbol, baseFee, contractURI], [7n, "Test Coin", "TEST", 100n, "ipfs://bafytest"]);
    assert.deepEqual(
      pairedTokens.map((pair) => [pair.token, pair.amount]),
      [
        [zeroAddress, 5_000],
        [PAIR, 5_000],
      ],
    );
    assert.deepEqual(nftLink, NO_NFT_LINK);
    assert.deepEqual(recipients, [{ recipient: RECIPIENT, percentage: 10_000 }]);
    assert.equal(owner, CREATOR);
  }
});

test("starting prices value the full 1B supply and follow the predicted token's side of the pool", () => {
  const nonces = Array.from({ length: 64 }, (_, i) => BigInt(i));
  const sortsBelowPair = (nonce) => BigInt(cloneAddress(LAUNCHPAD, TOKEN_IMPLEMENTATION, [84532, LAUNCHER, nonce])) < BigInt(PAIR);
  const prices = (nonce) => buildDirectLaunch({ ...direct, nonce }).args[5].map((pair) => pair.sqrtPriceX96);

  // 4 ETH for 1B tokens is 250M tokens per ETH: floor(sqrt(250 * 10^6) * 2^96), with ETH always currency0
  const eth = 1252707241875239655932069007848031n;
  // One token is worth 10 raw units of the 6-decimal pair token, so the raw ratio is 10^17 one way and 10^-17 the other
  assert.deepEqual(prices(nonces.find((nonce) => !sortsBelowPair(nonce))), [eth, 25054144837504793118641380156960632308n]);
  assert.deepEqual(prices(nonces.find(sortsBelowPair)), [eth, 250541448375047931186n]);
});

test("invalid launch input throws before encoding", () => {
  const withShares = (...shares) => ({ ...direct, recipients: shares.map((percentage) => ({ recipient: RECIPIENT, percentage })) });

  assert.throws(() => buildDirectLaunch({ ...direct, recipients: [] }), /recipients must total 10,000 bp/);
  assert.throws(() => buildDirectLaunch(withShares(7_499, 2_500)), /recipients must total 10,000 bp/);
  assert.throws(() => buildDirectLaunch(withShares(9_950, 50)), /at least 100 bp/);
  assert.throws(() => buildDirectLaunch(withShares(...Array(10).fill(900), 1_000)), /at most 10 recipients/);
  assert.throws(() => buildDirectLaunch({ ...direct, baseFeeBps: 99 }), /baseFeeBps must be between 100 and 1,000/);
  assert.throws(() => buildDirectLaunch({ ...direct, baseFeeBps: 1_001 }), /baseFeeBps must be between 100 and 1,000/);
  assert.throws(() => buildDirectLaunch({ ...direct, pairs: direct.pairs.slice(0, 1) }), /pair allocations must total 10,000 bp/);
  assert.throws(() => buildDirectLaunch({ ...direct, chainId: 10 }), /not deployed on chain 10/);
});

test("a dev buy pays its ETH budget on every chain and rejects any non-ETH pair", () => {
  for (const chainId of CHAINS) {
    const call = buildDevBuyLaunch({ ...devBuy, chainId });
    const { functionName, args } = decodeFunctionData({ abi: LaunchZapAbi, data: encodeFunctionData(call) });

    assert.equal(call.address, LAUNCH_ZAP);
    assert.equal(call.value, 10n ** 17n);
    assert.equal(functionName, "launch");
    const [params, prebuys, deadline] = args;
    assert.deepEqual(params.recipients, [{ recipient: RECIPIENT, percentage: 10_000 }]);
    assert.equal(params.recipient, CREATOR);
    assert.deepEqual(prebuys, [{ pairedTokenIndex: 0n, budget: 10n ** 17n, minOutput: 123n, sqrtPriceLimitX96: 0n }]);
    assert.equal(deadline, 1_900_000_000n);
  }

  assert.throws(() => buildDevBuyLaunch({ ...devBuy, pairs: direct.pairs }), /dev buy requires ETH-only pairs/);
});

test("a dev-buy quote funds the account with the dev buy, so an unfunded wallet can preview it", async () => {
  const simulations = [];
  const client = createPublicClient({
    chain: baseSepolia,
    transport: custom({
      async request({ method, params }) {
        if (method === "eth_chainId") return numberToHex(baseSepolia.id);
        simulations.push(params[0]);
        const success = { status: "0x1", returnData: "0x", gasUsed: "0x1", logs: [] };
        // viem appends a call of its own after the launch
        return [{ number: "0x1", calls: [success, success] }];
      },
    }),
  });

  await quoteDevBuy(client, devBuy, CREATOR);

  assert.deepEqual(simulations[0].blockStateCalls[0].stateOverrides, { [CREATOR]: { balance: numberToHex(10n ** 17n) } });
});

test("a launch is read from the launchpad's own Launch event", () => {
  const launchLog = (address, tokenId) => ({
    address,
    topics: encodeEventTopics({ abi: LaunchpadAbi, eventName: "Launch", args: { token: PAIR, tokenId, launcher: LAUNCHER } }),
    data: encodeAbiParameters([{ type: "address" }], [CREATOR]),
  });
  const receipt = { status: "success", transactionHash: "0x", logs: [launchLog(RECIPIENT, 1n), launchLog(LAUNCHPAD.toLowerCase(), 2n)] };

  for (const chainId of CHAINS) assert.deepEqual(parseLaunch(receipt, chainId), { token: PAIR, tokenId: 2n });
  assert.throws(() => parseLaunch({ ...receipt, logs: receipt.logs.slice(0, 1) }, 1), /No launch in transaction/);
  assert.throws(() => parseLaunch({ ...receipt, status: "reverted" }, 1), /No launch in transaction/);
});
