# vet402 attestation template

A small HTTP service for [EigenCompute](https://github.com/Layr-Labs/ecloud). It recomputes a vet402 payment decision from frozen facts inside a TEE and signs the result with the enclave's app wallet.

Repository: https://github.com/vet402/vet402-attestation-template

## What it proves

1. **Same rules, same facts, same decision.** The image bundles vet402's decision rules (`vendor/vet402/`, byte-identical to [vet402/vet402](https://github.com/vet402/vet402) at the commit in [`vendor/SOURCE.md`](vendor/SOURCE.md)) and six frozen facts files (`fixtures/facts/`). Anyone can run the same rules on the same facts and get the same decision JSON and the same `decisionSha256`.
2. **The facts are the bundled ones.** Before reading a facts file, the server checks its sha256 against `fixtures/MANIFEST.json`. The client sends only `{"factsRef":"<id>"}`. The server never accepts facts or decision text from the request.
3. **The signing key is the enclave's app wallet.** The signature comes from the account derived from `MNEMONIC`, which EigenCompute KMS generates per app and releases to that app's TEE at runtime. The signed message names the rules version, the decision hash, the Docker image digest and the EigenCompute app id.

## Scope

1. **vet402's production decisions** are computed by vet402's own service at vet402.com. This template recomputes decisions for frozen facts. It checks the rules and runs separately from the production path.
2. **Fact collection** (database reads, RPC calls) happens outside this TEE, before the facts are frozen into `fixtures/`.
3. **vet402's EIP-191 decision receipts** are signed with vet402's own receipt key, outside this TEE. The app wallet here signs only attestation messages from this template.

## API

`GET /health` returns `200 {"ok":true}`.

`POST /attest/resource` with body exactly `{"factsRef":"payer-allow"}`.

| Status | When |
|---|---|
| 200 | facts match MANIFEST, decision recomputed and signed |
| 400 | body is not a JSON object with the single key `factsRef` (any other key, decision text or facts is rejected), or `factsRef` is not a lowercase id matching `^[a-z0-9][a-z0-9-]{0,63}$` |
| 404 | `factsRef` is a valid id but is not in MANIFEST |
| 500 | facts bytes do not match MANIFEST sha256 (nothing is signed) |

Response:

```json
{
  "message": "vet402-attestation/v1|rulesVersion=2026-11-30.1|decisionSha256=<hex>|dockerImageDigest=<sha256:...>|eigenDeployId=<app id>",
  "signature": "0x...",
  "signerAddress": "0x...",
  "decision": { "recommendation": "ALLOW", "reason_codes": ["l0_pass", "l1_delivered", "l2_undeclared"], "rulesVersion": "2026-11-30.1" },
  "decisionSha256": "<sha256 of canonical decision JSON>",
  "factsRef": "payer-allow",
  "factsSha256": "<sha256 of the facts file bytes>",
  "rulesVersion": "2026-11-30.1",
  "dockerImageDigest": "sha256:...",
  "eigenDeployId": "0x..."
}
```

- `decisionSha256` is the sha256 (lowercase hex) of the decision JSON with keys sorted at every depth and no whitespace.
- `dockerImageDigest` and `eigenDeployId` come from the `DOCKER_IMAGE_DIGEST` and `EIGEN_DEPLOY_ID` environment variables. When either is unset, the server signs the literal `unknown` for it and adds `"unverified": true`.
- The signature is EIP-191 (`personal_sign`) over `message`, made with viem `signMessage`.

## Verify a signature

```bash
npm ci
node scripts/verify-sample.mjs                       # checks fixtures/sample-attestation.json
node scripts/verify-sample.mjs path/to/response.json # any saved /attest/resource response
```

It prints `true` or `false`. The only dependency is `viem`.

`fixtures/sample-attestation.json` is signed with the well-known public test phrase `test test ... junk`. It is a **local test signature** that no enclave produced. After a real deploy, save the `/attest/resource` response and verify that file instead.

## Recompute a decision yourself

```bash
node_modules/.bin/tsx vendor/vet402/scripts/decide-cli.ts < fixtures/facts/payer-allow.json
```

This is the same entrypoint as vet402's `Dockerfile.rules`. The test suite runs it for all six fixtures and compares the output with the server's `decision`.

## Develop

```bash
npm ci
npm run typecheck
npm test
MNEMONIC="test test test test test test test test test test test junk" npm start   # local only
```

## Deploy on EigenCompute

The image is defined by `Dockerfile` at the repository root, with the repository root as build context. `attestation/Dockerfile` is the same file (a test keeps them identical). It targets `linux/amd64` and pins `node:24.23.0-slim`.

Verifiable build from this repository (git source mode):

```bash
ecloud compute app deploy \
  --verifiable \
  --repo "https://github.com/vet402/vet402-attestation-template" \
  --commit "$(git rev-parse HEAD)" \
  --build-dockerfile Dockerfile \
  --build-context . \
  --env-file attestation/.env.ecloud
```

Full steps: [`REBUILD.md`](REBUILD.md) (rebuild and compare the image) and [`RUNBOOK.md`](RUNBOOK.md) (deploy, sign once, stop).

## Layout

| Path | Contents |
|---|---|
| `attestation/src/index.ts` | HTTP server, MANIFEST check, canonical hash, signing |
| `Dockerfile`, `attestation/Dockerfile` | Image for EigenCompute (identical files) |
| `attestation/.env.example` | Environment template for `--env-file` |
| `vendor/vet402/` | vet402 rules, rules version, types, `decide-cli.ts`, upstream fixtures (unmodified) |
| `vendor/SOURCE.md` | Upstream commit and sha256 of each vendored file |
| `fixtures/MANIFEST.json`, `fixtures/facts/` | Frozen facts and their sha256 |
| `fixtures/sample-attestation.json` | Local test signature for `verify-sample.mjs` |
| `scripts/verify-sample.mjs` | Signature check |
| `test/` | node:test suite |

Based on [Layr-Labs/eigenx-templates](https://github.com/Layr-Labs/eigenx-templates) `templates/attested-api/typescript`.

## License

MIT
