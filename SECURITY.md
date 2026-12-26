# Security Policy

## Supported Versions

| Version | Supported |
| --- | --- |
| `1.3.x` | ✅ |
| `< 1.3.0` | ❌ (please upgrade to latest `main`) |

## Built-In Safety Model

QuotaHarvest is designed to run alongside autonomous AI coding agents with conservative defaults:

- **No network calls:** QuotaHarvest itself performs zero outbound network requests or telemetry.
- **No remote mutations:** `allowPush`, `allowDeploy`, and `allowSpend` all default to `false` in `.quotaharvest/config.json`.
- **Branch isolation:** `discard` refuses to delete any branch that does not start with `harvest/` (default `branchPrefix`).
- **Safe-landing reserve:** Defaults to `10%` (`reservePct`), switching agents to `WRAP_UP` mode before quota runs dry.
- **Circuit breaker:** Stops scheduling new work after `maxFailures` (`3`) consecutive `discarded` attempts.

## Reporting a Vulnerability

Please do **not** open a public GitHub issue for security vulnerabilities (for example: command injection, unintended branch deletion, path traversal in `--task-id` or `--output`).

Instead, report privately via **GitHub Security Advisories**:
- https://github.com/sharmao07/quotaharvest/security/advisories/new

Include:
1. A short description of the issue and impact.
2. Minimal reproduction steps (CLI flags, sample files, Node version, OS).
3. Any suggested fix if you have one.

We aim to acknowledge reports within **72 hours** and ship a fix as soon as verified.
