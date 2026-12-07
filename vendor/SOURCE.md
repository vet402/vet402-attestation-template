# Vendored source

Files under `vendor/vet402/` are byte-for-byte copies from the public repository
[vet402/vet402](https://github.com/vet402/vet402) (MIT) at a pinned commit. They are not modified.

- Repository: https://github.com/vet402/vet402
- Commit: `3d8a2d3843319a2ed169b5da54058e130804f8ca`
- Fetched with: `gh api "repos/vet402/vet402/contents/<path>?ref=<commit>" -H "Accept: application/vnd.github.raw"`
- Fetched on: 2026-12-07 (UTC+9)
- Check: the git blob SHA of every local copy (`git hash-object`) equals the blob SHA GitHub reports for the same path at the commit.

| Path in this repo | Upstream path | sha256 |
|---|---|---|
| `vendor/vet402/Dockerfile.rules` | `Dockerfile.rules` | `0afcdaf53cc5b5653bbda41cc16452dd057ddf666036ac27c7cb9973cd2655e5` |
| `vendor/vet402/src/lib/decision/rules.ts` | `src/lib/decision/rules.ts` | `4640a5567b8f7a1580163b115009441bf21b9b2f7c6760f606e93ee020569035` |
| `vendor/vet402/src/lib/decision/rules-version.ts` | `src/lib/decision/rules-version.ts` | `a4cd9e5e0a6619ae60ddda63fa42c0d1738917c7d4cc2c038a31fd8621f76c72` |
| `vendor/vet402/src/lib/decision/types.ts` | `src/lib/decision/types.ts` | `35435717caa0f3803145d128e4a076c8d290ea2e72deba434512a16e331eded2` |
| `vendor/vet402/scripts/decide-cli.ts` | `scripts/decide-cli.ts` | `e558e7fb9319da7fa1b196434e240f89013e3870043421cbd36432a69256cce6` |
| `vendor/vet402/fixtures/decide/payee-allow.json` | `fixtures/decide/payee-allow.json` | `eb2f047b3222e2288b1d72c7b48286c73236807f72013b046c0fa67a44e73130` |
| `vendor/vet402/fixtures/decide/payee-block.json` | `fixtures/decide/payee-block.json` | `dbfb3d808d78f21c227436b3af05abc8971290f7f5172759d6f5c71f36094d30` |
| `vendor/vet402/fixtures/decide/payee-warn.json` | `fixtures/decide/payee-warn.json` | `5c4a78fe3247eddf175a68ead58d4a2e87f67bf021e7aa77a1455e5caea8cafc` |
| `vendor/vet402/fixtures/decide/payer-allow.json` | `fixtures/decide/payer-allow.json` | `4fca54c722de6fd9d3da8adad11cf0efd41647b43764a62a6394a55c172a8f16` |
| `vendor/vet402/fixtures/decide/payer-block.json` | `fixtures/decide/payer-block.json` | `34758fa85d19d8f88ea2229127b9b5763a39876c9a768676abc0a2ae38d1f878` |
| `vendor/vet402/fixtures/decide/payer-warn.json` | `fixtures/decide/payer-warn.json` | `4e9d67dbe7f76cd45391ee681d93221b534e8cff83e447a5e9440e9125394400` |

`fixtures/facts/*.json` (the frozen facts the server reads) are byte-identical copies of the six
`fixtures/decide/*.json` files above; `fixtures/MANIFEST.json` carries the same sha256 values.

## Authored in this repository (not vendored)

| Path | Why | sha256 |
|---|---|---|
| `vendor/vet402/src/lib/decision/payto-change.d.ts` | `rules.ts` has a type-only import from `./payto-change`. tsx erases it at runtime (that is why `Dockerfile.rules` copies only `rules.ts`, `rules-version.ts` and `types.ts`). This declaration repeats the `PaytoChangeSignals` type shape from upstream `src/lib/decision/payto-change.ts` so `tsc --noEmit` can check `rules.ts`. It has no runtime code. | `4b3eb01dade583770ada7856d8666339627e2f68fa81018c5b7a339ed3f9ea00` |

## Rules version

`rulesVersionAt()` in `rules-version.ts` at this commit returns `2026-11-30.1` for every fixture
(`now` = `2026-09-02T00:00:00Z`; `INTEGRITY_1_3_RELEASE` is `null`). The signed message uses the
`rulesVersion` that `decide-cli.ts` returns.

## Updating

Pick a new upstream commit, re-fetch the same paths with the command above, recompute sha256
(`shasum -a 256`), update this table and `fixtures/MANIFEST.json`, then run `npm test`.
