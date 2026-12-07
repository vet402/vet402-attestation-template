# Runbook: deploy, sign once, stop

One cycle on EigenCompute. Commands are in the order to run them. Keep every log under `artifacts/` (ignored by git).

```bash
mkdir -p artifacts
```

## 0. Preflight

```bash
ecloud --version | tee artifacts/ecloud_preflight.log
ecloud compute app deploy --help | tee artifacts/ecloud_deploy_help.txt
cp attestation/.env.example attestation/.env.ecloud
```

Pick the instance type string from `ecloud_deploy_help.txt`. Deploying starts a billed instance.

## 1. Deploy

Verifiable build from a public commit (preferred):

```bash
date -u +"start %Y-%m-%dT%H:%M:%SZ" | tee artifacts/ecloud_cycle.log
ecloud compute app deploy \
  --verifiable \
  --repo "https://github.com/vet402/vet402-attestation-template" \
  --commit "$(git rev-parse HEAD)" \
  --build-dockerfile Dockerfile \
  --build-context . \
  --instance-type "<instance type>" \
  --env-file attestation/.env.ecloud \
  --name vet402-attestation 2>&1 | tee artifacts/ecloud_deploy.log
```

Local Dockerfile build (when the repository is not public yet):

```bash
ecloud compute app deploy \
  --dockerfile Dockerfile \
  --instance-type "<instance type>" \
  --env-file attestation/.env.ecloud \
  --name vet402-attestation 2>&1 | tee artifacts/ecloud_deploy.log
```

Then record the app id, image digest and signer address:

```bash
ecloud compute app info vet402-attestation | tee artifacts/ecloud_app_info.txt
```

## 2. Put the digest and app id into the signed message

Copy the image digest and app id from `ecloud_app_info.txt` into `attestation/.env.ecloud`:

```bash
DOCKER_IMAGE_DIGEST=sha256:<digest from app info>
EIGEN_DEPLOY_ID=<app id from app info>
```

```bash
ecloud compute app upgrade vet402-attestation --env-file attestation/.env.ecloud 2>&1 | tee artifacts/ecloud_upgrade.log
ecloud compute app info vet402-attestation | tee -a artifacts/ecloud_app_info.txt
```

Until this step, responses carry `"unverified": true` and the message says `unknown` for both fields.

## 3. Sign once

```bash
export APP_URL="http://<app ip from app info>:8080"
curl -sS "$APP_URL/health"
curl -sS -X POST "$APP_URL/attest/resource" \
  -H 'content-type: application/json' \
  -d '{"factsRef":"payer-allow"}' | tee artifacts/ecloud_sign.json
node scripts/verify-sample.mjs artifacts/ecloud_sign.json
```

Expected: `/health` returns `{"ok":true}`, `verify-sample.mjs` prints `true`, and `signerAddress` matches the app wallet address in `ecloud_app_info.txt`.

## 4. Stop

```bash
ecloud compute app stop vet402-attestation 2>&1 | tee -a artifacts/ecloud_cycle.log
date -u +"stop %Y-%m-%dT%H:%M:%SZ" | tee -a artifacts/ecloud_cycle.log
ecloud compute app info vet402-attestation | tee -a artifacts/ecloud_cycle.log
```

The cycle is complete when `artifacts/ecloud_cycle.log` has both the start and stop times and the app status shows stopped.
