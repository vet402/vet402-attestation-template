#!/usr/bin/env node
// Verifies the EIP-191 signature in an attestation JSON. Only dependency: viem.
// Usage: node scripts/verify-sample.mjs [path/to/attestation.json]
// Prints `true` or `false`; exit code 0 for true, 1 for false or unreadable input.
import { readFileSync } from "node:fs";
import { verifyMessage } from "viem";

const file = process.argv[2] ?? new URL("../fixtures/sample-attestation.json", import.meta.url);

let sample;
try {
  sample = JSON.parse(readFileSync(file, "utf8"));
} catch (error) {
  console.error(`cannot read ${file}: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}

const { message, signature, signerAddress } = sample;
if (typeof message !== "string" || typeof signature !== "string" || typeof signerAddress !== "string") {
  console.error("expected string fields: message, signature, signerAddress");
  process.exit(1);
}

let ok = false;
try {
  ok = await verifyMessage({ address: signerAddress, message, signature });
} catch {
  ok = false;
}
if (sample.note) console.error(`note: ${sample.note}`);
console.log(ok ? "true" : "false");
process.exit(ok ? 0 : 1);
