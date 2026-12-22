import { test } from "node:test";
import assert from "node:assert/strict";
import { getAbiItem } from "viem";
import * as sdk from "../dist/index.mjs";

test("the package exports all v3.0.0 ABIs and retains the original SDK names", () => {
  const deployed = [
    "Launchpad", "LaunchpadPoolHook", "LaunchZap", "InternalSwapPool",
    "BaseToken", "PairTokenWhitelist", "FeeCalculator", "FeeEscrow",
    "RecipientFactory", "AddressRecipient", "NFTOwnerRecipient",
    "LaunchpadOwnerRecipient", "BuyAndBurnRecipient", "UniswapHookEvents",
  ] as const;
  for (const name of [...deployed, "AtomicLaunchZap", "StakingRecipient"] as const) {
    assert.ok(sdk[`${name}Abi`].length, name);
  }
  assert.equal(sdk.FlaunchAbi, sdk.LaunchpadAbi);
  assert.equal(sdk.FlaunchPoolHookAbi, sdk.LaunchpadPoolHookAbi);
});

test("the ABIs include the buy-and-burn price guard and reference price read", () => {
  assert.equal(getAbiItem({ abi: sdk.BuyAndBurnRecipientAbi, name: "MAX_TICK_DEVIATION" }).type, "function");
  assert.equal(getAbiItem({ abi: sdk.LaunchpadPoolHookAbi, name: "averageTick" }).type, "function");
});
