# Contributing to QuotaHarvest

Thanks for helping improve **QuotaHarvest**! Keeping this tool tiny, fast, and zero-dependency is the top priority.

## Development Setup

Requirements: **Node.js >= 18** and **Git** (no `npm install` needed — zero dependencies).

```bash
git clone https://github.com/sharmao07/quotaharvest.git
cd quotaharvest
npm test
```

## Making Changes

1. Create a feature branch (`git checkout -b feat/short-name`).
2. Keep changes focused and preserve zero runtime dependencies unless there is a compelling reason.
3. Follow the existing module layout:
   - `bin/quotaharvest.js` — CLI parsing & command dispatch
   - `lib/config.js` — config and ledger load/save
   - `lib/quota.js` — quota detection adapters & dual-window logic
   - `lib/scheduler.js` — task parsing, circuit breaker, `next` & `plan` knapsack solver
   - `lib/scout.js` — zero-LLM repo scanner & deduplication
   - `lib/sandbox.js` — isolated `harvest/*` branch management
   - `lib/report.js` — `HARVEST.md` report rendering
4. Never weaken safety defaults (`allowPush: false`, `allowDeploy: false`, `allowSpend: false`, sandbox-only `discard`).
5. Add or update unit tests in `test/quotaharvest.test.js` for any behavior change.

## Adding a New Quota Adapter

1. Add a clean, non-throwing reader helper in `lib/quota.js` (return `null` if unavailable).
2. Wire it into `detectQuota()` with an explicit `source` string (e.g. `"my-tool"`).
3. Never fabricate or estimate percentages without real source data.
4. Add unit tests covering both available and unavailable states.

## Pull Request Checklist

- [ ] `npm test` passes locally with zero failures
- [ ] Zero new runtime dependencies (or justified in the PR description)
- [ ] Safety guardrails remain intact
- [ ] Docs (`README.md` / `skill/SKILL.md` / `CHANGELOG.md`) updated if CLI behavior changed
