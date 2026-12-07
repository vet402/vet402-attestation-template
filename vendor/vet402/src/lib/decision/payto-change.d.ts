// Type-only shim authored in this repository (not vendored).
// rules.ts has `import type { PaytoChangeSignals } from "./payto-change"`.
// At runtime tsx erases that import, which is why vet402's Dockerfile.rules copies
// only rules.ts, rules-version.ts and types.ts. This declaration copies the type
// shape from vet402 src/lib/decision/payto-change.ts at the commit in vendor/SOURCE.md
// so `tsc --noEmit` can check rules.ts without pulling in vet402's database helpers.
export type PaytoChangeSignals = {
  unverified: boolean;
  declared: boolean;
  previousPayTo: string | null;
  currentPayTo: string | null;
  network: string | null;
};
