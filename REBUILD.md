# Rebuild and compare the image

This rebuilds the image on EigenCloud from a pinned commit of this repository and compares the result with a signed attestation. It needs the `ecloud` CLI (`npm install -g @layr-labs/ecloud-cli`) and an EigenCompute account. Deploying starts a billed instance. Stop it with `RUNBOOK.md` step 4 when done.

## 1. Pin the commit

```bash
git clone https://github.com/vet402/vet402-attestation-template
cd vet402-attestation-template
export DEPLOY_COMMIT="$(git rev-parse HEAD)"   # 40-character SHA, required by --commit
cp attestation/.env.example attestation/.env.ecloud
```

## 2. Verifiable build from git source

```bash
ecloud compute app deploy --help | tee ecloud-deploy-help.txt   # pick the instance type string from here

ecloud compute app deploy \
  --verifiable \
  --repo "https://github.com/vet402/vet402-attestation-template" \
  --commit "$DEPLOY_COMMIT" \
  --build-dockerfile Dockerfile \
  --build-context . \
  --instance-type "<instance type from the help output>" \
  --env-file attestation/.env.ecloud \
  --name my-vet402-attestation-rebuild 2>&1 | tee rebuild-deploy.log
```

`--build-dockerfile Dockerfile` and `--build-context .` are the ecloud CLI defaults. They are written out here so the build inputs are visible in the log.

## 3. Read the image digest and build provenance

```bash
ecloud compute app info my-vet402-attestation-rebuild | tee rebuild-app-info.txt
ecloud compute build verify "$DEPLOY_COMMIT" | tee rebuild-build-verify.txt
```

## 4. Compare

For an attestation response saved as `attestation.json`:

```bash
node scripts/verify-sample.mjs attestation.json      # prints true
grep -o 'dockerImageDigest=[^|]*' attestation.json   # compare with the digest in rebuild-app-info.txt
grep -o 'rulesVersion=[^|]*' attestation.json        # compare with vendor/SOURCE.md
```

Expected:

- `verify-sample.mjs` prints `true`.
- The `dockerImageDigest` in the signed message equals the image digest in `rebuild-app-info.txt`, and `rebuild-build-verify.txt` ties that digest to `$DEPLOY_COMMIT`.
- Recomputing locally gives the same `decisionSha256`:

```bash
npm ci
node_modules/.bin/tsx vendor/vet402/scripts/decide-cli.ts < fixtures/facts/payer-allow.json
```

A digest from a build at a different commit, or from a non-verifiable first deploy, can differ from a rebuild. Compare digests only between builds of the same commit.

## 5. Stop

```bash
ecloud compute app stop my-vet402-attestation-rebuild
```
