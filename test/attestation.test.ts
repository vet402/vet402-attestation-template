import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { verifyMessage } from "viem";
import { mnemonicToAccount } from "viem/accounts";
import {
  DEFAULT_FIXTURES_DIR,
  canonicalJson,
  createAttestationServer,
  sha256Hex,
  type AttestationConfig,
} from "../attestation/src/index";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const TSX = path.join(ROOT, "node_modules", ".bin", "tsx");
const DECIDE_CLI = path.join(ROOT, "vendor", "vet402", "scripts", "decide-cli.ts");
const VENDOR_FIXTURES = path.join(ROOT, "vendor", "vet402", "fixtures", "decide");
// Well-known public test phrase. Local test key only.
const TEST_MNEMONIC = "test test test test test test test test test test test junk";
const account = mnemonicToAccount(TEST_MNEMONIC);
const execFileP = promisify(execFile);

type Running = { base: string; close: () => Promise<void> };

async function start(overrides: Partial<AttestationConfig> = {}): Promise<Running> {
  const server = createAttestationServer({ signer: account, ...overrides });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    base: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))),
  };
}

async function post(base: string, body: string): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await fetch(`${base}/attest/resource`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

/** Same as vet402 Dockerfile.rules: `tsx scripts/decide-cli.ts < fixtures/decide/<id>.json`. */
function decideCli(fixturePath: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const child = spawn(TSX, [DECIDE_CLI], { stdio: ["pipe", "pipe", "pipe"], env: { PATH: process.env.PATH ?? "" } });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) return reject(new Error(`decide-cli exit ${code}: ${err}`));
      try {
        resolve(JSON.parse(out));
      } catch (e) {
        reject(e);
      }
    });
    void readFile(fixturePath).then((buf) => child.stdin.end(buf), reject);
  });
}

async function manifestIds(): Promise<string[]> {
  const manifest = JSON.parse(await readFile(path.join(DEFAULT_FIXTURES_DIR, "MANIFEST.json"), "utf8")) as {
    facts: Record<string, unknown>;
  };
  return Object.keys(manifest.facts).sort();
}

describe("vet402 attestation server", () => {
  let srv: Running;
  before(async () => {
    srv = await start();
  });
  after(async () => {
    await srv.close();
  });

  test("(e) GET /health returns 200", async () => {
    const res = await fetch(`${srv.base}/health`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
  });

  test("(a) all 6 fixtures match vet402 decide-cli (Dockerfile.rules) output", async () => {
    const ids = await manifestIds();
    assert.equal(ids.length, 6);
    let matched = 0;
    for (const id of ids) {
      const vendorFixture = path.join(VENDOR_FIXTURES, `${id}.json`);
      const expected = await decideCli(vendorFixture);
      const { status, json } = await post(srv.base, JSON.stringify({ factsRef: id }));
      assert.equal(status, 200, `${id}: ${JSON.stringify(json)}`);
      assert.deepEqual(json.decision, expected, `${id}: decision differs from decide-cli`);
      assert.equal(json.factsSha256, sha256Hex(await readFile(vendorFixture)), `${id}: bundled facts differ from vendored fixture`);
      assert.equal(json.decisionSha256, sha256Hex(canonicalJson(expected)));
      matched += 1;
    }
    console.log(`decide-cli parity: ${matched}/${ids.length} fixtures matched`);
    assert.equal(matched, 6);
  });

  test("(b) keys other than factsRef, or decision text, are rejected with 400 and no signature", async () => {
    const bodies = [
      JSON.stringify({ factsRef: "payer-allow", decision: { recommendation: "ALLOW" } }),
      JSON.stringify({ decision: { recommendation: "ALLOW", reason_codes: [], rulesVersion: "2026-11-30.1" } }),
      JSON.stringify({ factsRef: "payer-allow", message: "vet402-attestation/v1|decisionSha256=00" }),
      JSON.stringify({ factsRef: "payer-allow", facts: {} }),
      JSON.stringify({}),
      JSON.stringify(["payer-allow"]),
      JSON.stringify("payer-allow"),
      JSON.stringify({ factsRef: "../MANIFEST" }),
      JSON.stringify({ factsRef: 1 }),
      "not json",
    ];
    for (const body of bodies) {
      const { status, json } = await post(srv.base, body);
      assert.equal(status, 400, `expected 400 for ${body}`);
      assert.equal(json.signature, undefined);
    }
  });

  test("unknown factsRef is 404 and not signed", async () => {
    const { status, json } = await post(srv.base, JSON.stringify({ factsRef: "no-such-fixture" }));
    assert.equal(status, 404);
    assert.equal(json.signature, undefined);
  });

  test("(d) signature verifies with viem verifyMessage against the local test key", async () => {
    const { status, json } = await post(srv.base, JSON.stringify({ factsRef: "payee-warn" }));
    assert.equal(status, 200);
    assert.equal(json.signerAddress, account.address);
    const message = json.message as string;
    const signature = json.signature as `0x${string}`;
    assert.equal(
      message,
      `vet402-attestation/v1|rulesVersion=${(json.decision as { rulesVersion: string }).rulesVersion}|decisionSha256=${json.decisionSha256}|dockerImageDigest=unknown|eigenDeployId=unknown`,
    );
    assert.equal(await verifyMessage({ address: account.address, message, signature }), true);
    assert.equal(await verifyMessage({ address: account.address, message: `${message}x`, signature }), false);
    assert.equal(json.unverified, true);
  });
});

describe("integrity and environment", () => {
  test("(c) facts that do not match MANIFEST sha256 return 500 and are not signed", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "vet402-attest-"));
    try {
      await cp(DEFAULT_FIXTURES_DIR, dir, { recursive: true });
      const target = path.join(dir, "facts", "payer-allow.json");
      const original = await readFile(target, "utf8");
      await writeFile(target, original.replace('"settlement_30d_real": ', '"settlement_30d_real": 9'));
      assert.notEqual(await readFile(target, "utf8"), original);
      let signCalls = 0;
      const srv = await start({
        fixturesDir: dir,
        signer: {
          address: account.address,
          signMessage: async (args) => {
            signCalls += 1;
            return account.signMessage(args);
          },
        },
      });
      try {
        const bad = await post(srv.base, JSON.stringify({ factsRef: "payer-allow" }));
        assert.equal(bad.status, 500);
        assert.equal(bad.json.error, "facts_integrity_failed");
        assert.equal(bad.json.signature, undefined);
        assert.equal(signCalls, 0);
        const good = await post(srv.base, JSON.stringify({ factsRef: "payer-block" }));
        assert.equal(good.status, 200);
        assert.equal(signCalls, 1);
      } finally {
        await srv.close();
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("digest and deploy id from config are signed and clear unverified", async () => {
    const digest = `sha256:${"a".repeat(64)}`;
    const srv = await start({ dockerImageDigest: digest, eigenDeployId: "0x1234abcd" });
    try {
      const { status, json } = await post(srv.base, JSON.stringify({ factsRef: "payer-allow" }));
      assert.equal(status, 200);
      assert.match(json.message as string, new RegExp(`\\|dockerImageDigest=${digest}\\|eigenDeployId=0x1234abcd$`));
      assert.equal(json.unverified, undefined);
    } finally {
      await srv.close();
    }
  });

  test("canonicalJson sorts keys at every depth", () => {
    assert.equal(canonicalJson({ b: 1, a: { d: [2, { z: 1, y: 2 }], c: null } }), '{"a":{"c":null,"d":[2,{"y":2,"z":1}]},"b":1}');
  });

  test("scripts/verify-sample.mjs prints true for the bundled sample and false when tampered", async () => {
    const script = path.join(ROOT, "scripts", "verify-sample.mjs");
    const ok = await execFileP(process.execPath, [script]);
    assert.equal(ok.stdout.trim(), "true");

    const sample = JSON.parse(await readFile(path.join(DEFAULT_FIXTURES_DIR, "sample-attestation.json"), "utf8"));
    assert.equal(sample.note, "local test key, not an EigenCompute attestation");
    const dir = await mkdtemp(path.join(tmpdir(), "vet402-sample-"));
    try {
      const tampered = path.join(dir, "tampered.json");
      await writeFile(tampered, JSON.stringify({ ...sample, message: sample.message.replace("ALLOW", "BLOCK") + "|x" }));
      await assert.rejects(execFileP(process.execPath, [script, tampered]), (e: { code?: number; stdout?: string }) => {
        assert.equal(e.code, 1);
        assert.equal(e.stdout?.trim(), "false");
        return true;
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
