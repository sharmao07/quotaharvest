# QuotaHarvest

> **Turn expiring AI coding quota into clean, tested morning deliverables — never half-broken code.**

[![CI](https://github.com/sharmao07/quotaharvest/actions/workflows/ci.yml/badge.svg)](https://github.com/sharmao07/quotaharvest/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-lime.svg)](./LICENSE)
[![Node >= 18](https://img.shields.io/badge/Node-%3E%3D18-339933.svg)](https://nodejs.org)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](./package.json)

<p align="center">
  <img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fsharmao07%2Fquotaharvest%2Fmain%2F.github%2Fclones.json&query=%24.total&label=clones&color=blue&style=for-the-badge&logo=git&logoColor=white&cacheSeconds=300&v=340" alt="Clones" height="36" />
</p>

![QuotaHarvest demo: dual-window status, knapsack session plan, and WRAP_UP at 10%](./assets/demo.jpg)

Every developer paying $20–$200/mo for AI coding tools watches 30–50% of their weekly or 5-hour quota **expire unused** on reset night.

When people try to automate burning that leftover quota with a blind loop, the opposite disaster happens: **the agent starts a huge refactor at 9% left, crashes into the limit, and leaves broken uncommitted files on `main`.**

**QuotaHarvest** is a zero-dependency Node CLI + `SKILL.md` built primarily for **Claude Code + `ccusage`** that solves *both* problems at once. (Other agents work in manual `--remaining-pct` mode.)

---

## How QuotaHarvest Is Different From Competitors

QuotaHarvest **complements** usage viewers like `ccusage` and solves a different problem than autonomous Ralph loops or wait-and-resume wrappers:

| Capability | [`ccusage`](https://github.com/ryoppippi/ccusage) | [`frankbria/ralph-claude-code`](https://github.com/frankbria/ralph-claude-code) / [`snarktank/ralph`](https://github.com/snarktank/ralph) | `work-until-limit` / sleep loops | **QuotaHarvest** |
|---|:---:|:---:|:---:|:---:|
| Reads quota / usage | ✅ (best raw analytics) | ❌ | Partial | ✅ (`ccusage` / dual-window `weekly` + `5h` / env / flag) |
| **Packs tasks inside remaining %** | ❌ | ❌ | ❌ | **✅ Best-effort 0/1 knapsack `plan` + `next` (from your estimates)** |
| **Stops early inside a safe reserve (`10%`)** | ❌ | ❌ | Pause/resume after hitting wall | **✅ Proactive `WRAP_UP` mode + 3-failure circuit breaker** |
| **Scans your repo when backlog is empty** | ❌ | ❌ | ❌ | **✅ Zero-LLM `scout` (auto-dedupes `IDEAS.md`)** |
| **Isolates every attempt off `main`** | ❌ | Optional / DIY | ❌ | **✅ Built-in `harvest/*` sandbox branches** |
| **Safely discards failed branches** | ❌ | ❌ | ❌ | **✅ Built-in `discard` (refuses non-sandbox branches)** |
| **Morning review summary (`HARVEST.md`)** | ❌ | ❌ | ❌ | **✅ Auto-generated kept / discarded / cost report** |
| **Auto-checks completed tasks in `TODO.md`** | ❌ | Manual | ❌ | **✅ `--task-id FILE:LINE`** |
| **Primary agent path** | Claude/Codex logs | Shell / plugin | Mostly Claude Code | **✅ Claude Code + `ccusage` (others via manual `--remaining-pct`)** |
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

Primary path: **Claude Code + [`ccusage`](https://github.com/ryoppippi/ccusage)**.

```bash
# Once published on npm (or run `node /path/to/quotaharvest/bin/quotaharvest.js` from a clone):

# 1. Initialize in any repo (creates .quotaharvest/config.json, IDEAS.md, and installs SKILL.md)
npx quotaharvest init --skill-dir ~/.claude/skills

# 2. Check environment, git status, ccusage availability, and safety flags
npx quotaharvest doctor

# 3. Check quota & operating mode (reads ccusage automatically, or pass --weekly-pct / --five-hour-pct)
npx quotaharvest status

# 4. Scan repo for real TODO/FIXME items, missing unit tests, and oversized files
npx quotaharvest scout --limit 5 --append

# 5. Pick the best task that fits inside usable quota
npx quotaharvest next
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

## Using With Claude Code

After installing `skill/SKILL.md` into `~/.claude/skills`, tell Claude Code:

> *"Use the `quotaharvest` skill. Check my `ccusage` quota, run `scout`, pick tasks that fit, build each in an isolated `harvest/*` branch, verify tests, log actual quota with `--actual-cost`, and leave me `HARVEST.md`."*

Using another agent (Codex, Gemini CLI, Antigravity)? Pass `--remaining-pct <N>` explicitly in manual mode.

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
| `plan [--remaining-pct N] [--file PATH] [--json]` | Best-effort session plan (0/1 knapsack from your size/value estimates) inside usable quota |
| `scout [--limit N] [--append] [--json]` | Scan repo for `TODO`/`FIXME`, missing tests, and large files (`>= 400` lines; auto-dedupes on `--append`) |
| `sandbox --slug NAME [--worktree] [--json]` | Switch to an isolated `harvest/<slug>` branch (or create a separate git worktree under `.quotaharvest/worktrees/<slug>`) |
| `discard [--branch NAME] [--to main] [--clean-untracked] [--json]` | Safely discard a failed `harvest/*` branch and return to `main`/`master` |
| `record --title STR --status ... [--cost N] [--actual-cost N] [--size S\|M\|L] [--task-id FILE:LINE]` | Log `kept`/`discarded`/`wrapped` result, track actual vs estimated quota to calibrate `S/M/L`, and auto-check task box |
| `harvest [--out PATH] [--remaining-pct N] [--test-minutes N] [--min-value N] [--json]` | Write the morning `HARVEST.md` summary (with deferred tasks, recovery check, and next command) |

---

## FAQ

Real questions from the [dev.to launch post discussion](https://dev.to/sharma07/how-i-stopped-my-coding-agent-from-leaving-broken-files-on-main-when-quota-runs-out-29fn/comments).

### When `WRAP_UP` kicks in, does it commit partial work or leave it uncommitted?

Neither half-done option. `WRAP_UP` is a mode signal (remaining quota hit the reserve, or nothing left fits), not an auto-commit. Per `skill/SKILL.md`, the agent stops starting new work, runs tests and cleanup, then:

- **Green:** commits locally on the `harvest/*` branch and records `--status kept`.
- **Red / stuck:** runs `quotaharvest discard --to main`, which resets tracked changes, returns to `main`, deletes the `harvest/*` branch, and records `--status discarded`.

Then it writes `HARVEST.md`. Work ends up cleanly committed on its own branch or discarded — never half-broken on `main`. *(Asked by [@dot_phil](https://dev.to/dot_phil))*

### How does it estimate a task's cost? Does it learn from past runs?

It starts with configurable defaults and calibrates from past runs. Tag tasks in `TODO.md` / `IDEAS.md` with `[size:S|M|L]` (defaults `S = 5%`, `M = 12%`, `L = 25%`, changeable in `.quotaharvest/config.json`). Untagged tasks are guessed from keywords: "test" / "typo" / "fix" → S, "rewrite" / "migration" / "refactor all" → L, everything else → M.

Whenever you log real usage with `quotaharvest record --size S|M|L --actual-cost N`, `.quotaharvest/ledger.json` stores it and `calibrateCostEstimates()` automatically averages actual quota per size for subsequent `next`, `plan`, and `harvest` runs. *(Asked by [@debashish_ghosal](https://dev.to/debashish_ghosal))*

### Is the 10% reserve fixed? My test suite is slow.

10% is only the default. Set `reservePct` per repo in `.quotaharvest/config.json`, override per run with `--reserve-pct`, or pass `--test-minutes N` (or set `testMinutes` in `.quotaharvest/config.json`) to scale the reserve up automatically based on test suite duration (`baseReserve + testMinutes * 0.5`, capped at 50%; explicit `--reserve-pct` still wins). *(Asked by [@metrabrief](https://dev.to/metrabrief))*

### Does `HARVEST.md` end with the exact next command to run?

Yes. `HARVEST.md` ends with a copy-pasteable `## Next Command` block (`quotaharvest sandbox --slug "..."`, `quotaharvest scout --limit 5 --append`, or `quotaharvest next`) alongside `## Deferred / Skipped Tasks` and a `## Recovery Check` so the post-reset session picks up immediately without re-scanning the repo. *(Suggested by [@syedfahads](https://dev.to/syedfahads))*

### Can a run ever land work directly on `main`?

No. Every task runs on an isolated `harvest/<slug>` branch (`isolatedBranchRequired: true`) — or a separate git worktree with `quotaharvest sandbox --slug NAME --worktree` — and `discard` refuses to delete any branch that doesn't start with `harvest/`. A loop that hits the wall mid-refactor strands the mess on its own branch; `main` stays untouched. *(Raised by [@kevinhall](https://dev.to/kevinhall))*

### Cost can be estimated, but who decides a task's value? Won't it pack small unimportant tasks just to burn quota?

You decide. Tag tasks with `[value:1-5]` alongside size. `TODO.md` strictly outranks `IDEAS.md` (`priorityTier` orders primary backlog files before secondary ones in `next`), and you can set a `minValue` floor in `.quotaharvest/config.json` (or pass `--min-value N`) so QuotaHarvest skips low-value filler instead of burning quota just to fill the budget.

The filler risk is real if everything is tagged high value: planning is only as honest as your tags. Leave low-priority items tagged low or out of `TODO.md` — QuotaHarvest would rather stop cleanly than invent work. *(Asked by [@harlan_vibepier](https://dev.to/harlan_vibepier))*

### Why stop early instead of running until the limit and rotating accounts?

Running to the wall with account rotation and per-task worktrees works if you've built that supervisor yourself. QuotaHarvest is for the simpler setup: one account, no supervisor, and a guarantee that whatever quota remains gets spent on work that finishes cleanly — or not spent at all. Stopping early with green tests beats squeezing the last percent and starting the next session with cleanup.

---

## License

[MIT](https://github.com/sharmao07/quotaharvest?tab=MIT-1-ov-file)
