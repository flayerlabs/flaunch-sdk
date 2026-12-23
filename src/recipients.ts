import {
  encodeAbiParameters,
  keccak256,
  parseEventLogs,
  stringToHex,
  zeroAddress,
  type Address,
  type Hex,
  type Client,
  type TransactionReceipt,
} from "viem";
import { readContract } from "viem/actions";
import { RecipientFactoryAbi } from "./abi/index.js";
import { deployment } from "./addresses.js";

/**
 * A fee recipient strategy and its settings. X accounts resolve to a wallet before reaching here.
 * `OWNER` pays whoever owns the launch NFT, and `NFT` whoever owns the given NFT.
 * Each strategy shares one clone per configuration, so an existing clone can be found and reused.
 */
export type RecipientStrategy =
  | { kind: "ADDRESS"; address: Address }
  | { kind: "BUY_AND_BURN" }
  | { kind: "OWNER" }
  | { kind: "NFT"; collection: Address; tokenId: bigint };

/** A fee recipient and its share of fees in basis points. */
export type RecipientSpec = RecipientStrategy & { percentage: number };

/** A fee recipient clone and its share of fees in basis points, as the launch calls take it. */
export type ResolvedRecipient = { recipient: Address; percentage: number };

const VERSION = 1n;

/**
 * Looks up the clone of every recipient, keeping the order of `specs`.
 * Send each of `missingCalls` and resolve again before launching: `resolved` leaves out the recipients that have no clone yet.
 */
export async function resolveRecipients(client: Client, chainId: number, specs: readonly RecipientSpec[]) {
  const clones = await Promise.all(specs.map((spec) => findRecipient(client, chainId, spec)));
  const resolved: ResolvedRecipient[] = [];
  const missingCalls: ReturnType<typeof buildCreateRecipient>[] = [];
  specs.forEach((spec, i) => {
    const recipient = clones[i];
    if (recipient) resolved.push({ recipient, percentage: spec.percentage });
    else missingCalls.push(buildCreateRecipient(chainId, spec));
  });
  return { resolved, missingCalls };
}

/** The existing clone for this recipient, or `null` when one must be created first. */
export async function findRecipient(client: Client, chainId: number, recipient: RecipientStrategy): Promise<Address | null> {
  const { typeId, version, configuration } = strategyConfig(recipient);
  const clone = await readContract(client, {
    address: deployment(chainId).recipientFactory,
    abi: RecipientFactoryAbi,
    functionName: "reusableRecipients",
    // The factory keys clones by the hash of the validated configuration, which these strategies return unchanged
    args: [typeId, version, keccak256(configuration)],
  });
  return clone === zeroAddress ? null : clone;
}

/** `RecipientFactory.createRecipient`, which returns the existing clone instead when one matches. */
export function buildCreateRecipient(chainId: number, recipient: RecipientStrategy) {
  const { typeId, version, configuration } = strategyConfig(recipient);
  return {
    address: deployment(chainId).recipientFactory,
    abi: RecipientFactoryAbi,
    functionName: "createRecipient",
    args: [typeId, version, configuration],
  } as const;
}

/** Every recipient the factory created or reused in a transaction, in log order. */
export function parseRecipients(receipt: TransactionReceipt, chainId: number) {
  const factory = deployment(chainId).recipientFactory.toLowerCase();
  return parseEventLogs({ abi: RecipientFactoryAbi, logs: receipt.logs, eventName: ["RecipientCreated", "RecipientReused"] })
    .filter((log) => log.address.toLowerCase() === factory)
    .map(({ args }) => ({
      recipient: args.recipient,
      typeId: args.typeId,
      version: args.version,
      configurationHash: args.configurationHash,
    }));
}

function strategyConfig(strategy: RecipientStrategy) {
  return { typeId: stringToHex(strategy.kind, { size: 32 }), version: VERSION, configuration: encodeConfiguration(strategy) };
}

function encodeConfiguration(strategy: RecipientStrategy): Hex {
  switch (strategy.kind) {
    case "ADDRESS":
      return encodeAbiParameters([{ type: "address" }], [strategy.address]);
    case "NFT":
      return encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [strategy.collection, strategy.tokenId]);
    // Buy-and-burn and the launch owner take no settings
    case "BUY_AND_BURN":
    case "OWNER":
      return "0x";
  }
}
