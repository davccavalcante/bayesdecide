# Privacy Notice, BayesDecide

This notice describes what data `@takk/bayesdecide` processes when you install
and run it. BayesDecide is an npm library and CLI that runs entirely inside
your own process and infrastructure. The author (David C Cavalcante) hosts no
service, sees no traffic, and collects no telemetry.

Last updated: **2026-06-21**.

---

## 1. What BayesDecide is, and isn't

BayesDecide is a library you install and run in your own environment. There is
**no BayesDecide cloud**, no account, no sign-up. The author does not host any
endpoint that your installation talks to. BayesDecide makes **no outbound network
calls of its own**: it records the rewards you report about your own prompt
variants and computes a posterior from them. The prompt-router adapter routes
traffic only across the variants you give it; it does not execute prompts and
does not call any model. The dispatch of the underlying calls, and any network
traffic they produce, belongs entirely to your application.

---

## 2. Data BayesDecide processes (in your process)

### 2.1 Reward evidence (in memory)

You report rewards with `bandit.observe(context, reward)`, or the router records
them for you. For each arm (a prompt-variant identifier, an optional per-cohort
categorical context, and a reward value that **you** supply), BayesDecide holds
in process memory the Beta-Bernoulli or Gaussian/Normal posterior shape
parameters, the observed success and failure or sufficient statistics, and the
timestamp of the last observation. The variant identifiers are strings you
supply; BayesDecide does not interpret them.

### 2.2 In-memory store (default)

By default this state lives only in process memory and is discarded on exit. It
can be exported as a portable JSON snapshot with `snapshot()` and restored with
`load()`, entirely under your control.

### 2.3 Persisted store (only if you use the file store)

If you use the file store from `@takk/bayesdecide/node`, BayesDecide writes the
store to a JSON file at the path you specify, through an atomic temp-plus-rename
write.

**No secrets on disk.** The persisted record for each arm contains only the
variant identifier you chose, the cohort context label, the reward counts or
sufficient statistics, the posterior shape parameters, and the last-observation
timestamp. No API keys, no prompt text, no model responses are involved at any
point, because BayesDecide never sees them.

The store file is therefore not a credential, but it does reveal operational
metadata (which prompt variants you run and how each has performed). If your
variant identifiers themselves encode anything sensitive, that is your choice
and your responsibility. Treat the file according to your own threat model; a
typical project simply adds it to `.gitignore`.

### 2.4 Audit log (only if you enable it)

If you record decisions in an `AuditLog` from `@takk/bayesdecide/audit`, each
routing or promotion decision is appended to a tamper-evident, hash-chained log.
The event carries the arm, cohort, decision, probability, expected value, reason,
and timestamp you pass it. Do not place secrets or personal data in the arm
field or in any value you log. The log can be sealed and verified locally; it is
never transmitted anywhere.

---

## 3. Data BayesDecide does NOT collect

- **No telemetry to the author.** BayesDecide makes zero outbound network calls to
  the author's infrastructure. Nothing leaves your process.
- **No analytics.** No usage statistics, no error reporting, no fingerprinting.
- **No third-party SDK that phones home.** BayesDecide has zero required runtime
  dependencies. Every `@takk` sibling is an optional peer you install explicitly.

---

## 4. GDPR and LGPD posture

BayesDecide processes prompt-variant identifiers and operational counters, not
end-user personal data. The rewards you feed it are **your** data under
**your** control, and the library never persists prompt or response content
because it never receives any.

For operators in scope of **GDPR** or **LGPD**:

- **Minimisation**: BayesDecide persists only variant identifiers, cohort context
  labels, posterior parameters, and operational counters, and only when you use
  the file store.
- **Right to erasure**: delete the store file to remove all persisted state.
- **Portability**: the store snapshot is plain JSON and portable by construction.

If you choose variant identifiers that contain personal data, that flow is
governed by your own privacy program, not by BayesDecide.

---

## 5. Security disclosure

See [`SECURITY.md`](./SECURITY.md) for vulnerability reports and the threat
model. The author can be reached at **davcavalcante@proton.me** (preferred) or
**say@takk.ag** (Takk relay) with the `[SECURITY]` prefix.

---

## 6. Children

BayesDecide is developer infrastructure with no user-facing surface and no
features directed at children. It is not intended for direct use by children
under 13.

---

## 7. Changes to this notice

This file is versioned in git alongside the code. Material changes are announced
in [`CHANGELOG.md`](./CHANGELOG.md) and in the next release notes on GitHub.

---

## 8. Contact

- General (author): **davcavalcante@proton.me**
- Takk relay: **say@takk.ag**
- LinkedIn: <https://linkedin.com/in/hellodav>
- Security: **davcavalcante@proton.me** (or **say@takk.ag**) with the
  `[SECURITY]` prefix (see [`SECURITY.md`](./SECURITY.md)).
