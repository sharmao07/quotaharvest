# Changelog

All notable changes to **QuotaHarvest** are documented here.

## [1.3.0] - 2026-12-26

### Added
- Exact 0/1 knapsack `plan` command (`planSession`) to pack the highest-value combination of tasks inside usable quota.
- Enforced consecutive-failure circuit breaker (`maxFailures`, default `3`) inside `next` and `plan`.
- `--reserve-pct` CLI override for dynamic reserve tuning.
- Deduplication for `scout --append` so repeated runs do not duplicate tasks in `IDEAS.md`.
- Optional `--clean-untracked` flag and `main` / `master` auto-detection for `discard`.
- Expanded test suite to 15 passing tests covering all core modules and real git sandbox/discard protection.

### Fixed
- Invalid non-numeric quota inputs (e.g. `--remaining-pct abc`) now return `mode: "UNKNOWN"` / `source: "invalid-input"` instead of propagating `NaN`.

## [1.2.0] - 2026-12-26

### Added
- Dual-window quota tracking (`--weekly-pct`, `--five-hour-pct`, `--weekly-reset`, `--five-hour-reset`, plus env/config equivalents). Automatically picks whichever window is tighter.

### Fixed
- Attached clear skip reasons to tasks in `WRAP_UP` and `STOP` modes (eliminated `(undefined)` output).

## [1.1.0] - 2026-12-26

### Added
- Zero-LLM repo scanner (`scout`).
- Preflight environment checker (`doctor`).
- Safe sandbox cleanup (`discard`) that refuses to delete non-`harvest/*` branches.
- Automatic markdown checkbox completion (`record --task-id <file:line>`).
- GitHub Actions CI workflow (Node 18/20/22).

## [1.0.0] - 2026-12-26

### Added
- Initial zero-dependency Node CLI (`init`, `status`, `next`, `sandbox`, `record`, `harvest`).
- Universal `skill/SKILL.md` for AI coding agents.
- Safe-landing reserve (`10%`), `HARVEST` / `SCOUT` / `WRAP_UP` / `STOP` modes, and `HARVEST.md` morning report.
