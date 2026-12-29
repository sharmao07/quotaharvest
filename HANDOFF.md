# QuotaHarvest — Handoff

Summary of changes shipped after the dev.to post (`How I Stopped My Coding Agent From Leaving Broken Files on Main When Quota Runs Out`).

## Changes Shipped

### 1. Narrowed Pitch, npm Readiness & Dogfood Run (`da08ab3`)
- Added npm metadata (`author: "sharmao07"`, `repository`, `homepage`, `bugs`) to `package.json` and confirmed `quotaharvest` is available on npm (`npm pack --dry-run`: 18.4 kB / 11 files).
- Narrowed `README.md` primary path to **Claude Code + `ccusage`** (other agents documented as manual `--remaining-pct` mode).
- Replaced "optimal packing" overclaims with "best-effort packing from your size/value estimates".
- Added `--actual-cost N` and `--size S|M|L` flags to `quotaharvest record` and rendered est vs actual quota in `HARVEST.md`.
- Ran a real dogfood pass on a `harvest/tighten-claims-and-actual-cost` branch (`62a7bb3`), generated `HARVEST.md`, and merged with `--no-ff` into `main` (`da08ab3`).

### 2. Community Feedback Implementation (this commit)
Implemented every feature requested across the dev.to comments:

- **Cost calibration from past runs** (`@debashish_ghosal`): `calibrateCostEstimates()` in `lib/config.js` averages `actualCostPct` per size (`S`/`M`/`L`) from `ledger.json` and feeds learned estimates into `next`, `plan`, and `harvest`.
- **Exact `Next command` block in `HARVEST.md`** (`@syedfahads`): `renderHarvestReport()` ends with a copy-pasteable bash command (`quotaharvest sandbox --slug "..."`, `quotaharvest scout --limit 5 --append`, or `quotaharvest next`).
- **End-of-session recovery validation** (`@bellatrix`): `validateRepoHealth()` in `lib/sandbox.js` reports branch, clean/dirty state, and protected-branch safety under `## Recovery Check` in `HARVEST.md`.
- **Deferred / skipped tasks section** (`@bellatrix`): `HARVEST.md` lists skipped tasks and why under `## Deferred / Skipped Tasks`.
- **Test-duration reserve scaling** (`@metrabrief`): added `--test-minutes N` (and `testMinutes` in `config.json`) in `lib/quota.js` to scale the safe-landing reserve (`baseReserve + testMinutes * 0.5`, capped at 50%; explicit `--reserve-pct` still overrides).
- **Stricter priority rules & minimum value floor** (`@harlan_vibepier`): `loadBacklogTasks()` assigns `priorityTier` so `TODO.md` strictly outranks `IDEAS.md`, and `--min-value N` (`minValue` in `config.json`) skips low-value filler tasks.
- **Optional git worktree isolation** (`@dot_phil`, `@fubbgithub`): `quotaharvest sandbox --slug NAME --worktree` creates an isolated worktree under `.quotaharvest/worktrees/<slug>` without switching the main working tree.

### 3. Self-Updating Clone Count Badge (`5c9a9c2`, `abe93bd`)
- Added `.github/clones.json` (seeded at 123 clones) and daily `.github/workflows/clones.yml` using `secrets.TRAFFIC_TOKEN`.
- Styled and centered the badge in `README.md` (`style=for-the-badge`).

### 4. README FAQ & CLI Reference Sync (`8f086bd`)
- Updated all outdated FAQ answers (cost calibration, `--test-minutes` reserve scaling, `HARVEST.md` `## Next Command` block, `--worktree` isolation, and `TODO.md` priority tier + `--min-value` floor).
- Updated `sandbox` and `harvest` rows in the CLI Reference table.

### 5. Published to npm (`78ae328` — `quotaharvest@1.3.1`)
- Fixed missing `#!/usr/bin/env node` shebang in `bin/quotaharvest.js` and normalized `"bin": { "quotaharvest": "bin/quotaharvest.js" }` in `package.json` after `1.3.0` stripped the bin entry.
- Published **`quotaharvest@1.3.1`** cleanly to npm (`latest` tag) with zero warnings: https://www.npmjs.com/package/quotaharvest.

## Verification

- `node --test`: **20/20 passed** (including 5 new tests covering calibration, test-duration reserve, `TODO` priority + `minValue` floor, `HARVEST.md` recovery/deferred/next-command sections, and `--worktree` + `validateRepoHealth`).
- `./bin/quotaharvest.js --help` and `npm pack --dry-run`: clean (19.9 kB / 11 files).
- Live install path: `npx quotaharvest init --skill-dir ~/.claude/skills`.
