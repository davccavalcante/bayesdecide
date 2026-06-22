# Security Policy

`@takk/bayesdecide` is a stable (1.0.0) library for continuous prompt
experimentation with Bayesian multi-armed bandits. We take security reports
seriously and aim to acknowledge each one within two business days.

## Supported versions

Each published version follows strict SemVer (see [`SPEC.md`](./SPEC.md) and
[`.github/RELEASING.md`](./.github/RELEASING.md)). Only the latest minor of the
current major receives security patches; an older major receives critical-CVE
fixes for 6 months after the next major lands.

| Package | Supported |
|---|---|
| `@takk/bayesdecide` | `1.0.x` (current `latest` dist-tag) |

## Reporting a vulnerability

**Please do not file public GitHub issues for security problems.** Send reports
to **davcavalcante@proton.me** (preferred) or **say@takk.ag** (Takk relay),
with the subject line beginning `[SECURITY]`.

Include, at minimum:

- Affected version (`npm ls @takk/bayesdecide`).
- Reproduction steps or a minimal proof-of-concept.
- Impact assessment (what an attacker can achieve).
- Any suggested mitigation.

If your report involves a vulnerability in a third-party peer dependency, please
also link the upstream advisory (CVE, GHSA, etc.) so we can coordinate the
disclosure.

PGP / signed reports are welcome but not required. If you need an out-of-band
channel, ask in the first message and we will propose one.

## Response process

1. Acknowledgement within **2 business days**.
2. Triage and severity assignment within **7 days**.
3. Fix targeted for the next release; critical issues ship as an out-of-band
   patch on the affected minor.
4. Coordinated disclosure: the reporter is credited in the changelog and
   advisory unless they request anonymity.

## Threat model in scope

Findings in any of the following are in scope:

- **Audit integrity.** Any way to make `AuditLog.verify` return `true` for a log
  that was altered after sealing, any hash-chain construction that lets a forged
  entry pass, or any way to defeat the SHA-256 chaining. The seal is an integrity
  seal, not a signature: it proves a log was not altered after sealing, not who
  produced it, and that boundary is documented, not a vulnerability.
- **State persistence.** Path traversal in the file store write path, or any way
  to make BayesDecide write outside the configured store file. The store
  persists arm identifiers, cohort context labels, reward counts, posterior
  shape parameters, and timestamps only. Any path that causes the file store to
  write outside its configured path, or to corrupt the on-disk snapshot of
  another file, is in scope.
- **Snapshot deserialization.** Any malicious store snapshot that bypasses the
  `load` validation and yields an invalid Beta or Normal posterior, a non-finite
  shape parameter, or prototype pollution, so that a later decision runs on
  corrupted state.
- **Decision integrity.** Any way to drive a numerically invalid posterior (NaN
  or Infinity shape parameters) past the conjugate update, or any edge case in
  the Thompson sampling step, the best-arm identification, the stopping rule, the
  anytime-valid stopping mode, the promotion engine, or the time-decay step that
  makes the router route to a non-existent arm, promote a loser, or produce a
  credible interval outside the valid range.
- **Supply chain.** Tarball contamination, compromised npm scope, or a published
  artifact whose provenance attestation does not match the source commit.

## Out of scope

- The security or honesty of the prompts and model providers you experiment over;
  BayesDecide routes traffic based on the rewards you report, it does not execute
  prompts and does not call any model.
- The correctness of the rewards you feed it. Garbage evidence produces a
  garbage posterior; that is a usage concern, not a vulnerability.
- Statistical mis-modeling when the assumptions are violated (non-independent or
  non-stationary rewards). The library documents these limits and ships
  time-decay, per-cohort context conditioning, and the stopping rule as
  mitigations; a wide or shifting interval under violated assumptions is expected
  behavior, not a defect.
- Premature or unwanted promotion caused by a misconfiguration that disables the
  stopping rule and the advisory promotion engine. Those guards are on or
  available by design; turning them off is a usage decision.
- Theoretical attacks against the cryptographic primitive used for the audit
  chain (SHA-256) and the Web Crypto implementation of the host runtime; report
  those upstream.

## Supply-chain assurances

- **Zero required runtime dependencies.** The attack surface from transitive
  dependencies is eliminated. Every `@takk` sibling is an optional peer
  dependency you install explicitly.
- **Node-free core.** The core, including the audit seal, uses the Web Crypto
  API (`globalThis.crypto.subtle`) rather than `node:crypto`. Only the optional
  `@takk/bayesdecide/node` file store touches the Node standard library, and it
  writes through an atomic temp-plus-rename path.
- **Provenance.** Every release is published with `npm publish --provenance`
  (SLSA attestation by GitHub Actions). Verify with
  `npm view @takk/bayesdecide@<version> --json | jq .dist.attestations`.
- **Lockfile committed.** `pnpm-lock.yaml` is tracked in git for reproducible
  installs.
