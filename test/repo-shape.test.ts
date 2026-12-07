import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const read = (p: string) => readFile(path.join(ROOT, p), "utf8");

test("Dockerfile and attestation/Dockerfile are identical", async () => {
  assert.equal(await read("Dockerfile"), await read("attestation/Dockerfile"));
});

test("Dockerfile pins node slim by full version, targets linux/amd64, labels the revision, runs non-root", async () => {
  const d = await read("Dockerfile");
  assert.match(d, /^FROM --platform=linux\/amd64 node:24\.\d+\.\d+-slim$/m);
  assert.match(d, /^ARG GIT_COMMIT/m);
  assert.match(d, /org\.opencontainers\.image\.revision=\$GIT_COMMIT/);
  assert.match(d, /^USER node$/m);
});

test(".env.example has no MNEMONIC assignment", async () => {
  assert.doesNotMatch(await read("attestation/.env.example"), /^\s*MNEMONIC\s*=/m);
});

test("server source makes no outbound calls", async () => {
  const code = (await read("attestation/src/index.ts"))
    .split("\n")
    .filter((line) => !line.trim().startsWith("//"))
    .join("\n");
  assert.doesNotMatch(code, /\bfetch\(|https?:\/\/(?!localhost)|node:https|createPublicClient|vet402\.com/);
});
