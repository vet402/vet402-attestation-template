// Writes fixtures/sample-attestation.json with a well-known public test mnemonic.
// The result is a local test key signature, not an EigenCompute attestation.
import { writeFile } from "node:fs/promises";
import { mnemonicToAccount } from "viem/accounts";
import { attest } from "../attestation/src/index";

export const LOCAL_TEST_MNEMONIC = "test test test test test test test test test test test junk";
const NOTE = "local test key, not an EigenCompute attestation";

const factsRef = process.argv[2] ?? "payer-allow";
const result = await attest({ signer: mnemonicToAccount(LOCAL_TEST_MNEMONIC) }, factsRef);
const sample = {
  note: NOTE,
  signerKind: "local-test-mnemonic",
  message: result.message,
  signature: result.signature,
  signerAddress: result.signerAddress,
  decision: result.decision,
  decisionSha256: result.decisionSha256,
  factsRef: result.factsRef,
  factsSha256: result.factsSha256,
  dockerImageDigest: result.dockerImageDigest,
  eigenDeployId: result.eigenDeployId,
  gitCommit: "unknown",
  verifyUrl: null,
  unverified: true,
};
const out = new URL("../fixtures/sample-attestation.json", import.meta.url);
await writeFile(out, `${JSON.stringify(sample, null, 2)}\n`);
console.log(`wrote ${out.pathname} (${NOTE})`);
