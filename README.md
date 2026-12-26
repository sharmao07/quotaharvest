# QuotaHarvest

> **Turn expiring AI coding quota into clean, tested morning deliverables — never half-broken code.**

[![CI](https://github.com/sharmao07/quotaharvest/actions/workflows/ci.yml/badge.svg)](https://github.com/sharmao07/quotaharvest/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-lime.svg)](./LICENSE)

Every developer paying $20–$200/mo hates watching 40% of their weekly quota vanish on reset night. **QuotaHarvest** is a zero-dependency Node CLI + universal agent `SKILL.md` that makes AI coding agents spend leftover quota *intelligently*.

## Why QuotaHarvest vs. Everything Else

| Tool | Sees Quota | Picks Tasks That Fit | Auto-Scouts Repo | Safe Reserve | Isolated Branches | Auto-Discard | Morning Report | Any Agent |
|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| `ccusage` | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | Claude/Codex |
| `ralph.sh` | ❌ | ❌ | ❌ | ❌ | Optional | ❌ | ❌ | Any |
| `work-until-limit` | Partial | ❌ | ❌ | Partial | ❌ | ❌ | ❌ | Claude Code |
| **QuotaHarvest** | ✅ | **✅** | **✅** | **✅** | **✅** | **✅** | **✅** | **✅** |

## What Makes It Different
1. **Quota-Fit Task Picker:** Refuses to start a huge rewrite at 12% quota left. Ranks tasks by `value / cost` and picks the highest-leverage task that actually **finishes cleanly** inside your usable budget.
2. **Safe-Landing Reserve (`10%` default):** Stops starting new features inside the reserve window so your agent runs tests, cleans up, and lands green.
3. **Isolated `harvest/*` Sandbox + Auto-Discard:** Your `main` branch stays spotless. Passing work stays ready to review; failed attempts can be wiped safely with `quotaharvest discard`.
4. **Zero-LLM `scout` Mode:** When `TODO.md` is empty and quota is expiring, `quotaharvest scout` scans your repo for real `TODO`/`FIXME` items, missing unit tests, and oversized modules — and appends ready-to-run tasks to `IDEAS.md`.
5. **Strict Safety Guardrails:** `allowPush: false`, `allowDeploy: false`, `allowSpend: false` by default.

## Quick Start (Zero Dependencies, Node >= 18)

```bash
git clone https://github.com/sharmao07/quotaharvest.git
cd quotaharvest

# 1. Initialize in any repo (also installs SKILL.md)
node /path/to/quotaharvest/bin/quotaharvest.js init --skill-dir ~/.agents/skills

# 2. Preflight environment check
node /path/to/quotaharvest/bin/quotaharvest.js doctor

# 3. Check quota & operating mode (auto-detects ccusage, or pass manually)
node /path/to/quotaharvest/bin/quotaharvest.js status --remaining-pct 45 --reset-in "6h"

# 4. Scan repo for small high-value tasks (optional)
node /path/to/quotaharvest/bin/quotaharvest.js scout --limit 5 --append

# 5. Pick the best task that fits inside usable quota
node /path/to/quotaharvest/bin/quotaharvest.js next --remaining-pct 45

# 6. Build in isolated branch, record (auto-checks task box), and generate report
node /path/to/quotaharvest/bin/quotaharvest.js sandbox --slug "core-tests"
node /path/to/quotaharvest/bin/quotaharvest.js record --title "Add unit tests" --status kept --cost 5 --task-id "IDEAS.md:5" --note "5/5 passing"
node /path/to/quotaharvest/bin/quotaharvest.js harvest --out HARVEST.md
```

## CLI Commands

| Command | Purpose |
|---|---|
| `init [--skill-dir PATH]` | Create `.quotaharvest/config.json`, starter `IDEAS.md`, and install `SKILL.md` |
| `doctor [--json]` | Check Node, Git repo status, clean tree, `ccusage`, and safety flags |
| `status [--remaining-pct N] [--reset-in STR] [--json]` | Read quota and compute mode (`HARVEST` / `WRAP_UP` / `STOP` / `UNKNOWN`) |
| `next [--remaining-pct N] [--file PATH] [--json]` | Pick the highest `value / cost` task that fits usable quota |
| `scout [--limit N] [--append] [--json]` | Scan repo for `TODO`/`FIXME`, missing tests, and large files |
| `sandbox --slug NAME [--json]` | Switch to an isolated `harvest/<slug>` branch |
| `discard [--branch NAME] [--to main] [--json]` | Safely discard a failed `harvest/*` branch and return to `main` |
| `record --title STR --status ... [--task-id FILE:LINE]` | Log kept/discarded/wrapped result and optionally tick checkbox |
| `harvest [--out PATH] [--remaining-pct N] [--json]` | Generate morning `HARVEST.md` summary |

## License
MIT
