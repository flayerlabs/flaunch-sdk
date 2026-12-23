import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createPublicClient,
  custom,
  decodeFunctionData,
  encodeFunctionResult,
  keccak256,
  stringToHex,
  zeroAddress,
} from "viem";
import { RecipientFactoryAbi, resolveRecipients } from "../dist/index.mjs";

const FACTORY = "0xF29163Edd664A2CeA5476d7331Bc1663DDF4718D";
const CREATOR = "0x1111111111111111111111111111111111111111";
const COLLECTION = "0x2222222222222222222222222222222222222222";
const CLONE = "0x3333333333333333333333333333333333333333";

const word = (hex) => hex.padStart(64, "0");
const typeId = (kind) => stringToHex(kind, { size: 32 });

const specs = [
  { kind: "ADDRESS", address: CREATOR, percentage: 4_000 },
  { kind: "BUY_AND_BURN", percentage: 3_000 },
  { kind: "OWNER", percentage: 2_000 },
  { kind: "NFT", collection: COLLECTION, tokenId: 5n, percentage: 1_000 },
];
const configurations = {
  ADDRESS: `0x${word(CREATOR.slice(2))}`,
  BUY_AND_BURN: "0x",
  OWNER: "0x",
  NFT: `0x${word(COLLECTION.slice(2))}${word("5")}`,
};

// A factory that has clones for `existing` kinds only
function fakeFactory(existing) {
  const lookups = [];
  const client = createPublicClient({
    transport: custom({
      async request({ method, params }) {
        assert.equal(method, "eth_call");
        const { args } = decodeFunctionData({ abi: RecipientFactoryAbi, data: params[0].data });
        lookups.push([params[0].to, ...args]);
        const found = existing.some((kind) => typeId(kind) === args[0]);
        return encodeFunctionResult({ abi: RecipientFactoryAbi, functionName: "reusableRecipients", result: found ? CLONE : zeroAddress });
      },
    }),
  });
  return { client, lookups };
}

test("recipients resolve to their clones on every chain, looked up by configuration hash", async () => {
  for (const chainId of [1, 8453, 57073, 4663, 84532, 11155111]) {
    const { client, lookups } = fakeFactory(["ADDRESS", "BUY_AND_BURN", "OWNER", "NFT"]);

    const { resolved, missingCalls } = await resolveRecipients(client, chainId, specs);

    assert.deepEqual(resolved, specs.map(({ percentage }) => ({ recipient: CLONE, percentage })));
    assert.deepEqual(missingCalls, []);
    assert.deepEqual(
      lookups.map(([to, ...args]) => [to.toLowerCase(), ...args]),
      specs.map(({ kind }) => [FACTORY.toLowerCase(), typeId(kind), 1n, keccak256(configurations[kind])]),
    );
  }
});

test("a recipient without a clone becomes a createRecipient call and is left out of resolved", async () => {
  const { client } = fakeFactory(["BUY_AND_BURN", "OWNER"]);

  const { resolved, missingCalls } = await resolveRecipients(client, 8453, specs);

  assert.deepEqual(resolved, [
    { recipient: CLONE, percentage: 3_000 },
    { recipient: CLONE, percentage: 2_000 },
  ]);
  assert.deepEqual(
    missingCalls.map(({ address, functionName, args }) => [address, functionName, ...args]),
    ["ADDRESS", "NFT"].map((kind) => [FACTORY, "createRecipient", typeId(kind), 1n, configurations[kind]]),
  );
});
