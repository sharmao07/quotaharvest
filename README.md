# QuotaHarvest

> **Turn expiring AI coding quota into clean, tested morning deliverables — never half-broken code.**

[![CI](https://github.com/sharmao07/quotaharvest/actions/workflows/ci.yml/badge.svg)](https://github.com/sharmao07/quotaharvest/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-lime.svg)](./LICENSE)
[![Node >= 18](https://img.shields.io/badge/Node-%3E%3D18-339933.svg)](https://nodejs.org)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](./package.json)

<p align="center">
  <img src="https://img.shields.io/badge/clones-123-blue?style=for-the-badge&logo=git&logoColor=white" alt="Clones" height="36" />
</p>

![QuotaHarvest demo: dual-window status, knapsack session plan, and WRAP_UP at 10%](./assets/demo.jpg)

Every developer paying $20–$200/mo for AI coding tools watches 30–50% of their weekly or 5-hour quota **expire unused** on reset night.

When people try to automate burning that leftover quota with a blind loop, the opposite disaster happens: **the agent starts a huge refactor at 9% left, crashes into the limit, and leaves broken uncommitted files on `main`.**

**QuotaHarvest** is a zero-dependency Node CLI + universal `SKILL.md` that solves *both* problems at once.

---

## How QuotaHarvest Is Different From Competitors

QuotaHarvest **complements** usage viewers like `ccusage` and solves a different problem than autonomous Ralph loops or wait-and-resume wrappers:

| Capability | [`ccusage`](https://github.com/ryoppippi/ccusage) | [`frankbria/ralph-claude-code`](https://github.com/frankbria/ralph-claude-code) / [`snarktank/ralph`](https://github.com/snarktank/ralph) | `work-until-limit` / sleep loops | **QuotaHarvest** |
|---|:---:|:---:|:---:|:---:|
| Reads quota / usage | ✅ (best raw analytics) | ❌ | Partial | ✅ (`ccusage` / dual-window `weekly` + `5h` / env / flag) |
| **Packs optimal tasks inside remaining %** | ❌ | ❌ | ❌ | **✅ Exact 0/1 knapsack `plan` + `next`** |
| **Stops early inside a safe reserve (`10%`)** | ❌ | ❌ | Pause/resume after hitting wall | **✅ Proactive `WRAP_UP` mode + 3-failure circuit breaker** |
| **Scans your repo when backlog is empty** | ❌ | ❌ | ❌ | **✅ Zero-LLM `scout` (auto-dedupes `IDEAS.md`)** |
| **Isolates every attempt off `main`** | ❌ | Optional / DIY | ❌ | **✅ Built-in `harvest/*` sandbox branches** |
| **Safely discards failed branches** | ❌ | ❌ | ❌ | **✅ Built-in `discard` (refuses non-sandbox branches)** |
| **Morning review summary (`HARVEST.md`)** | ❌ | ❌ | ❌ | **✅ Auto-generated kept / discarded / cost report** |
| **Auto-checks completed tasks in `TODO.md`** | ❌ | Manual | ❌ | **✅ `--task-id FILE:LINE`** |
| **Works across agents (Claude Code, Codex, Gemini CLI, Antigravity)** | Claude/Codex logs | Shell / plugin | Mostly Claude Code | **✅ Universal `SKILL.md` + JSON CLI** |
| **Runtime dependencies** | npm package | Bash / plugin | Registry skill | **0 (pure Node >= 18)** |

### In One Line Each
- **`ryoppippi/ccusage`** → *"Show me what I spent."* (QuotaHarvest plugs directly into it.)
- **Ralph family (`ralph-claude-code`, `snarktank/ralph`, `ralph-loop`)** → *"Keep running until the task/PRD is done."*
- **`work-until-limit` & sleep wrappers** → *"Pause when I hit the wall, then resume after reset."*
- **QuotaHarvest** → *"I have **X% left** — pack only the highest-value work that **actually finishes cleanly** before the limit hits, off `main`, with a morning report."*

---

## How the Loop Works

```text
  [1] status        Read remaining quota (weekly + 5h) & lock 10% safe reserve
        │
        ├── <= 0%   → STOP     (exit cleanly, touch nothing)
        ├── <= 10%  → WRAP_UP  (no new features → run tests → HARVEST.md)
        └── > 10%   → usable = min(weekly, 5h) - 10%
                        │
  [2] plan / next       Pack highest-value tasks <= usable% (0/1 knapsack)
        │               (If backlog is empty → scout repo for real tasks!)
        ▼
  [3] sandbox           Create isolated branch: harvest/<slug>
        │               Build + run tests (no push, no deploy, no spend)
        │
        ├── PASS    → record --status kept --task-id <file:line>
        └── FAIL    → discard --to main + record --status discarded
                        │
  [4] harvest           Write clean morning briefing → HARVEST.md
```

---

## Quick Start (30 Seconds)

```bash
git clone https://github.com/sharmao07/quotaharvest.git
cd quotaharvest

# 1. Initialize in any repo (creates .quotaharvest/config.json, IDEAS.md, and installs SKILL.md)
node /path/to/quotaharvest/bin/quotaharvest.js init --skill-dir ~/.agents/skills

# 2. Check environment, git status, ccusage availability, and safety flags
node /path/to/quotaharvest/bin/quotaharvest.js doctor

# 3. Check quota & operating mode (auto-detects ccusage, single %, or dual weekly + 5h windows)
node /path/to/quotaharvest/bin/quotaharvest.js status --weekly-pct 48 --weekly-reset "2d 5h" --five-hour-pct 65 --five-hour-reset "16m"

# 4. Scan repo for real TODO/FIXME items, missing unit tests, and oversized files
node /path/to/quotaharvest/bin/quotaharvest.js scout --limit 5 --append

# 5. Pick the best task that actually fits inside usable quota
node /path/to/quotaharvest/bin/quotaharvest.js next --remaining-pct 35
```

### Example Output (`next --remaining-pct 20`)

```text
Mode: HARVEST | Usable budget: 10%
Next: [S, v5, ~5%] Add unit tests for auth (TODO.md:4)
Why:  Selected highest-value task fitting inside 10% usable budget (~5% est.).
Skipped (2 too large for remaining budget):
  - Full database rewrite (needs ~25% > 10% usable)
  - Misc polish (needs ~12% > 10% usable)
```

---

## Using With Any AI Agent

After installing `skill/SKILL.md`, tell your agent:

> *"Use the `quotaharvest` skill. I have 35% quota left and it resets tomorrow. Run `scout`, pick tasks that fit, build each in an isolated `harvest/*` branch, verify tests, and leave me `HARVEST.md`."*

---

## Built-In Safety Guarantees

Every repo initialized with QuotaHarvest starts with strict read/branch guardrails in `.quotaharvest/config.json`:

- `allowPush: false` — never pushes to remote branches.
- `allowDeploy: false` — never deploys to production.
- `allowSpend: false` — never calls paid external APIs.
- `isolatedBranchRequired: true` — every task runs on `harvest/*`, never directly on `main`.
- `discard` refuses to delete any branch that does not start with `harvest/` (and auto-detects `main` / `master`).
- `maxFailures: 3` — enforced circuit breaker trips `WRAP_UP` automatically after 3 consecutive `discarded` attempts.
- `reservePct: 10` — reserves the last 10% for cleanup, tests, and `HARVEST.md` (override with `--reserve-pct`).

---

## Task Tagging (Optional)

Tag items in `TODO.md` or `IDEAS.md` (or let QuotaHarvest auto-infer sizes from keywords):

```markdown
- [ ] Add unit tests for checkout edge cases [size:S] [value:5]
- [ ] Build CLI JSON export flag [size:M] [value:4]
- [ ] Full database migration [size:L] [value:5]
```

Default cost estimates: `S = 5%`, `M = 12%`, `L = 25%` (customize in `.quotaharvest/config.json`).

---

## CLI Reference

| Command | Description |
|---|---|
| `init [--skill-dir PATH]` | Create `.quotaharvest/config.json`, starter `IDEAS.md`, and install `SKILL.md` |
| `doctor [--json]` | Preflight check for Node, config, git repo, clean tree, `ccusage`, and safety flags |
| `status [--remaining-pct N] [--reset-in STR] [--json]` | Read quota and compute `HARVEST` / `WRAP_UP` / `STOP` / `UNKNOWN` |
| `next [--remaining-pct N] [--file PATH] [--json]` | Pick the highest `value / cost` task that fits usable quota |
| `plan [--remaining-pct N] [--file PATH] [--json]` | Pack the optimal multi-task session plan (0/1 knapsack) inside usable quota |
| `scout [--limit N] [--append] [--json]` | Scan repo for `TODO`/`FIXME`, missing tests, and large files (`>= 400` lines; auto-dedupes on `--append`) |
| `sandbox --slug NAME [--json]` | Switch to an isolated `harvest/<slug>` branch |
| `discard [--branch NAME] [--to main] [--clean-untracked] [--json]` | Safely discard a failed `harvest/*` branch and return to `main`/`master` |
| `record --title STR --status ... [--task-id FILE:LINE]` | Log `kept`/`discarded`/`wrapped` result and auto-check task box |
| `harvest [--out PATH] [--remaining-pct N] [--json]` | Write the morning `HARVEST.md` summary |

---

## License

[MIT](https://github.com/sharmao07/quotaharvest?tab=MIT-1-ov-file)
