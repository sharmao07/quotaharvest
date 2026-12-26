---
name: quotaharvest
description: Use remaining expiring AI coding quota safely by picking only tasks that fit inside the remaining budget, building in isolated harvest/* git branches, scouting real improvements when idle, wrapping up cleanly at the reserve threshold, and writing HARVEST.md.
---

# QuotaHarvest Skill

Turn leftover, about-to-expire AI coding quota into **clean, tested morning deliverables** — never half-broken code.

## Core Rules (Non-Negotiable)
1. **Never push, deploy, or spend money** (`allowPush: false`, `allowDeploy: false`, `allowSpend: false`).
2. **Never modify `main`/`master` directly.** Run every task inside an isolated `harvest/<slug>` branch.
3. **Never start a task that exceeds your usable quota.** Always preserve `reservePct` (default `10%`) for safe wrap-up, tests, and reporting.
4. **Stop after `maxFailures` consecutive failures** (default `3`) and write `HARVEST.md`.

## Loop Procedure

### Step 0: Preflight Check (once at start)
```bash
quotaharvest doctor --json
```

### Step 1: Check Remaining Quota & Mode
```bash
quotaharvest status --json
```
(If `source` is `manual-required`, ask the user once for `--remaining-pct` or read the harness meter if available.)

### Step 2: Plan the Session & Pick the Highest-Value Task That Fits
```bash
quotaharvest plan --json
quotaharvest next --json
```
Act based on `mode`:
- **`HARVEST`**: Build `chosen`! Create an isolated branch first:
  ```bash
  quotaharvest sandbox --slug "<task-slug>"
  ```
- **`SCOUT`**: Backlog is empty and quota remains. Run the local repo scanner to find real small tasks (TODO/FIXME, missing tests, oversized modules):
  ```bash
  quotaharvest scout --limit 5 --append
  ```
  Then re-run `quotaharvest next --json`, create an isolated branch, and build it.
- **`WRAP_UP`**: Remaining quota is inside the safe-landing reserve (`<= 10%`) or all remaining tasks are too large. **Do NOT start new features.** Finish cleanup, run tests, record status, and generate `HARVEST.md`.
- **`STOP`**: Exit immediately and report clean state.

### Step 3: Verify & Record
After completing a task:
1. Run the project's tests/build/lint.
2. If **green**: commit locally on the `harvest/*` branch and record (passing `--task-id` ticks the checkbox in `TODO.md`/`IDEAS.md` automatically):
   ```bash
   quotaharvest record --title "<task>" --status kept --cost <estCostPct> --task-id "<file:line>" --note "<test result>"
   ```
3. If **red / stuck**: discard cleanly back to `main` and record:
   ```bash
   quotaharvest discard --to main
   quotaharvest record --title "<task>" --status discarded --cost <estCostPct> --note "<why>"
   ```

### Step 4: Loop or Land Cleanly
Update remaining quota and repeat Step 1. When entering `WRAP_UP` or finishing, always run:
```bash
quotaharvest harvest --out HARVEST.md
```
Present the concise morning summary to the user so they can review each `harvest/*` branch and merge what they like.
