# vet402 attestation template image for EigenCompute.
# The same file exists at ./Dockerfile and ./attestation/Dockerfile (a test keeps them
# byte-identical). The build context is always the repository root.
#   Local build:            docker build --platform linux/amd64 --build-arg GIT_COMMIT="$(git rev-parse HEAD)" .
#   ecloud --dockerfile:    use ./Dockerfile (ecloud uses the Dockerfile's directory as context)
#   ecloud --verifiable:    defaults --build-dockerfile Dockerfile --build-context . match ./Dockerfile
#
# node:24.23.0-slim is pinned by full version tag (not :latest, not a floating major).
FROM --platform=linux/amd64 node:24.23.0-slim

ARG GIT_COMMIT=unknown
LABEL org.opencontainers.image.revision=$GIT_COMMIT \
      org.opencontainers.image.source="https://github.com/vet402/vet402-attestation-template" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.title="vet402-attestation-template"

ENV NODE_ENV=production \
    PORT=8080 \
    GIT_COMMIT=$GIT_COMMIT

WORKDIR /app

# Runtime dependencies come from package-lock.json (tsx and viem only).
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

COPY tsconfig.json ./
COPY attestation/src attestation/src
COPY vendor vendor
COPY fixtures fixtures

# Non-root runtime user from the base image. The EigenCompute layered image switches
# to root for its KMS setup and then drops back to this user (__ECLOUD_ORIGINAL_USER).
USER node

EXPOSE 8080
CMD ["node", "--import", "tsx", "attestation/src/index.ts"]
