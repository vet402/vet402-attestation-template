// vet402 attestation template (EigenCompute TEE).
//
// The client sends only a fixture id. The server reads the frozen facts bundled in
// the image, checks them against MANIFEST.json, recomputes the decision with vet402's
// rules (vendored, unmodified), hashes the canonical decision JSON and signs a fixed
// message with the app wallet derived from MNEMONIC (injected by EigenCompute KMS).
// No database, no RPC, no call to vet402.com.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mnemonicToAccount } from "viem/accounts";
import { decisionFromInput } from "../../vendor/vet402/scripts/decide-cli";

export const MESSAGE_PREFIX = "vet402-attestation/v1";
export const UNKNOWN = "unknown";
const MAX_BODY_BYTES = 4096;
const FACTS_REF_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
const SHA256_HEX = /^[0-9a-f]{64}$/;

export const DEFAULT_FIXTURES_DIR = fileURLToPath(new URL("../../fixtures", import.meta.url));

export type Signer = {
  address: `0x${string}`;
  signMessage: (args: { message: string }) => Promise<`0x${string}`>;
};

export type AttestationConfig = {
  signer: Signer;
  fixturesDir?: string;
  dockerImageDigest?: string | undefined;
  eigenDeployId?: string | undefined;
};

export type Decision = ReturnType<typeof decisionFromInput>;

type ManifestEntry = { path: string; sha256: string };
type Manifest = { version: number; facts: Record<string, ManifestEntry> };

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

/** JSON with object keys sorted at every depth, no whitespace. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    const text = JSON.stringify(value);
    if (text === undefined) throw new Error("canonicalJson: unsupported value");
    return text;
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.keys(value as Record<string, unknown>)
    .filter((key) => (value as Record<string, unknown>)[key] !== undefined)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`);
  return `{${entries.join(",")}}`;
}

export function sha256Hex(data: string | Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

/** Values go into a `|`-separated message, so they must not contain separators. */
function messageField(name: string, raw: string | undefined): { value: string; known: boolean } {
  const value = raw?.trim();
  if (!value) return { value: UNKNOWN, known: false };
  if (!/^[A-Za-z0-9:._@/-]{1,200}$/.test(value)) {
    throw new Error(`${name} has characters outside [A-Za-z0-9:._@/-]`);
  }
  return { value, known: value !== UNKNOWN };
}

export function buildMessage(fields: {
  rulesVersion: string;
  decisionSha256: string;
  dockerImageDigest: string;
  eigenDeployId: string;
}): string {
  return [
    MESSAGE_PREFIX,
    `rulesVersion=${fields.rulesVersion}`,
    `decisionSha256=${fields.decisionSha256}`,
    `dockerImageDigest=${fields.dockerImageDigest}`,
    `eigenDeployId=${fields.eigenDeployId}`,
  ].join("|");
}

async function loadManifest(fixturesDir: string): Promise<Manifest> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(path.join(fixturesDir, "MANIFEST.json"), "utf8"));
  } catch {
    throw new HttpError(500, "manifest_unreadable");
  }
  const manifest = parsed as Manifest;
  if (!manifest || typeof manifest !== "object" || !manifest.facts || typeof manifest.facts !== "object") {
    throw new HttpError(500, "manifest_invalid");
  }
  return manifest;
}

/** Reads the frozen facts for `factsRef` only after the bytes match MANIFEST.json. */
export async function loadVerifiedFacts(
  fixturesDir: string,
  factsRef: string,
): Promise<{ input: Record<string, unknown>; factsSha256: string }> {
  const manifest = await loadManifest(fixturesDir);
  if (!Object.prototype.hasOwnProperty.call(manifest.facts, factsRef)) {
    throw new HttpError(404, "unknown_facts_ref");
  }
  const entry = manifest.facts[factsRef]!;
  if (typeof entry.path !== "string" || typeof entry.sha256 !== "string" || !SHA256_HEX.test(entry.sha256)) {
    throw new HttpError(500, "manifest_invalid");
  }
  const root = path.resolve(fixturesDir);
  const filePath = path.resolve(root, entry.path);
  if (!filePath.startsWith(root + path.sep)) throw new HttpError(500, "manifest_invalid");

  let bytes: Buffer;
  try {
    bytes = await readFile(filePath);
  } catch {
    throw new HttpError(500, "facts_unreadable");
  }
  const factsSha256 = sha256Hex(bytes);
  if (factsSha256 !== entry.sha256) throw new HttpError(500, "facts_integrity_failed");

  let input: unknown;
  try {
    input = JSON.parse(bytes.toString("utf8").replace(/^\uFEFF/, ""));
  } catch {
    throw new HttpError(500, "facts_invalid");
  }
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new HttpError(500, "facts_invalid");
  return { input: input as Record<string, unknown>, factsSha256 };
}

export async function attest(config: AttestationConfig, factsRef: string) {
  const fixturesDir = config.fixturesDir ?? DEFAULT_FIXTURES_DIR;
  const { input, factsSha256 } = await loadVerifiedFacts(fixturesDir, factsRef);

  let decision: Decision;
  try {
    decision = decisionFromInput(input);
  } catch {
    throw new HttpError(500, "decision_failed");
  }

  const decisionSha256 = sha256Hex(canonicalJson(decision));
  const digest = messageField("DOCKER_IMAGE_DIGEST", config.dockerImageDigest);
  const deploy = messageField("EIGEN_DEPLOY_ID", config.eigenDeployId);
  const message = buildMessage({
    rulesVersion: decision.rulesVersion,
    decisionSha256,
    dockerImageDigest: digest.value,
    eigenDeployId: deploy.value,
  });
  const signature = await config.signer.signMessage({ message });

  return {
    message,
    signature,
    signerAddress: config.signer.address,
    decision,
    decisionSha256,
    factsRef,
    factsSha256,
    rulesVersion: decision.rulesVersion,
    dockerImageDigest: digest.value,
    eigenDeployId: deploy.value,
    ...(digest.known && deploy.known ? {} : { unverified: true as const }),
  };
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = Buffer.from(chunk as Buffer);
    size += buf.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, "body_too_large");
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** Accepts exactly `{"factsRef":"<id>"}`. Anything else (extra keys, decision text) is 400. */
export function parseAttestRequest(text: string): string {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new HttpError(400, "invalid_json");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new HttpError(400, "expected_object");
  const keys = Object.keys(body);
  if (keys.length !== 1 || keys[0] !== "factsRef") throw new HttpError(400, "only_factsRef_allowed");
  const factsRef = (body as { factsRef: unknown }).factsRef;
  if (typeof factsRef !== "string" || !FACTS_REF_PATTERN.test(factsRef)) {
    throw new HttpError(400, "invalid_factsRef");
  }
  return factsRef;
}

function send(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(body);
}

export function createAttestationServer(config: AttestationConfig): Server {
  return createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? "/", "http://localhost");
      try {
        if (url.pathname === "/health") {
          if (req.method !== "GET") throw new HttpError(405, "method_not_allowed");
          send(res, 200, { ok: true });
          return;
        }
        if (url.pathname === "/attest/resource") {
          if (req.method !== "POST") throw new HttpError(405, "method_not_allowed");
          const factsRef = parseAttestRequest(await readBody(req));
          send(res, 200, await attest(config, factsRef));
          return;
        }
        throw new HttpError(404, "not_found");
      } catch (error) {
        if (error instanceof HttpError) {
          send(res, error.status, { error: error.code });
        } else {
          console.error("attestation server error:", error instanceof Error ? error.message : String(error));
          send(res, 500, { error: "internal_error" });
        }
      }
    })();
  });
}

function main(): void {
  const mnemonic = process.env.MNEMONIC;
  if (!mnemonic) {
    console.error("MNEMONIC is not set (EigenCompute injects it inside the TEE; set a throwaway test phrase for local runs)");
    process.exit(1);
  }
  const account = mnemonicToAccount(mnemonic);
  const config: AttestationConfig = {
    signer: account,
    fixturesDir: process.env.FIXTURES_DIR || DEFAULT_FIXTURES_DIR,
    dockerImageDigest: process.env.DOCKER_IMAGE_DIGEST,
    eigenDeployId: process.env.EIGEN_DEPLOY_ID,
  };
  // Fail at startup, not per request, if the message fields are malformed.
  messageField("DOCKER_IMAGE_DIGEST", config.dockerImageDigest);
  messageField("EIGEN_DEPLOY_ID", config.eigenDeployId);

  const port = Number(process.env.PORT ?? 8080);
  const server = createAttestationServer(config);
  server.listen(port, "0.0.0.0", () => {
    console.log(`vet402 attestation listening on :${port} signer=${account.address}`);
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main();
}
