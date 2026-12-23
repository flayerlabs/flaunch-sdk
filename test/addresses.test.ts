import { test } from "node:test";
import assert from "node:assert/strict";
import { isAddress } from "viem";
import { deployment } from "../dist/index.mjs";

const CHAINS = [1, 8453, 57073, 4663, 84532, 11155111];
const PER_CHAIN = ["poolManager", "universalRouter", "v4Quoter"];

test("every chain shares the v3.0.0 addresses and has its own Uniswap periphery", () => {
  for (const chainId of CHAINS) {
    const book = deployment(chainId);
    for (const [name, address] of Object.entries(book)) {
      // viem rejects a mixed-case address with a wrong checksum when it encodes one
      assert.ok(isAddress(address), `${chainId} ${name}`);
      if (!PER_CHAIN.includes(name)) assert.equal(address, deployment(1)[name], `${chainId} ${name}`);
    }
  }
  for (const name of PER_CHAIN) assert.equal(new Set(CHAINS.map((chainId) => deployment(chainId)[name])).size, CHAINS.length, name);
});

test("a chain without a deployment throws", () => {
  assert.throws(() => deployment(10), /not deployed on chain 10/);
});
