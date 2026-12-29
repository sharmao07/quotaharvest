import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { computeMode, detectQuota } from "../lib/quota.js";
import {
  DEFAULT_CONFIG,
  calibrateCostEstimates,
  loadConfig,
  loadLedger,
  saveConfig,
  saveLedger,
} from "../lib/config.js";
import { renderHarvestReport } from "../lib/report.js";
import {
  createSandboxBranch,
  currentBranch,
  discardSandboxBranch,
  isWorkingTreeClean,
  slugify,
  validateRepoHealth,
} from "../lib/sandbox.js";
import {
  countTrailingFailures,
  markTaskDone,
  parseTasksFromMarkdown,
  pickNextTask,
  planSession,
} from "../lib/scheduler.js";
import { dedupeSuggestions, scoutRepo } from "../lib/scout.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.resolve(__dirname, "..", "bin", "quotaharvest.js");

test("computeMode handles HARVEST, WRAP_UP, STOP, and UNKNOWN", () => {
  assert.equal(computeMode(50, 10), "HARVEST");
  assert.equal(computeMode(10, 10), "WRAP_UP");
  assert.equal(computeMode(4, 10), "WRAP_UP");
  assert.equal(computeMode(0, 10), "STOP");
  assert.equal(computeMode(null, 10), "UNKNOWN");
});

test("detectQuota rejects invalid non-numeric inputs safely without NaN", () => {
  const q1 = detectQuota({ config: DEFAULT_CONFIG, cliRemainingPct: "abc" });
  assert.equal(q1.mode, "UNKNOWN");
  assert.equal(q1.source, "invalid-input");
  assert.equal(q1.remainingPct, null);

  const q2 = detectQuota({ config: DEFAULT_CONFIG, cliWeeklyPct: "oops", cliFiveHourPct: 50 });
  assert.equal(q2.mode, "UNKNOWN");
  assert.equal(q2.source, "invalid-input");
});

test("detectQuota honors --reserve-pct override", () => {
  const q = detectQuota({ config: DEFAULT_CONFIG, cliRemainingPct: 20, cliReservePct: 5 });
  assert.equal(q.reservePct, 5);
  assert.equal(q.usablePct, 15);
  assert.equal(q.mode, "HARVEST");
});

test("config and ledger load/save merge defaults cleanly", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qh-cfg-"));
  try {
    const def = loadConfig(tmp);
    assert.equal(def.reservePct, 10);
    saveConfig({ reservePct: 15, safety: { allowPush: false } }, tmp);
    const loaded = loadConfig(tmp);
    assert.equal(loaded.reservePct, 15);
    assert.equal(loaded.safety.allowDeploy, false);

    saveLedger({ entries: [{ title: "T1", status: "kept", costPct: 5 }] }, tmp);
    const ledger = loadLedger(tmp);
    assert.equal(ledger.entries.length, 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("scheduler skips oversized tasks and picks best value/cost fit", () => {
  const md = `
- [x] Already done [size:S] [value:5]
- [ ] Full database rewrite [size:L] [value:5]
- [ ] Add unit tests for auth [size:S] [value:5]
- [ ] Misc polish [size:M] [value:2]
`;
  const tasks = parseTasksFromMarkdown(md, "TODO.md", DEFAULT_CONFIG.costEstimates);
  assert.equal(tasks.length, 3);

  const quota = detectQuota({ config: DEFAULT_CONFIG, cliRemainingPct: 20 });
  const decision = pickNextTask(tasks, quota);
  assert.equal(decision.mode, "HARVEST");
  assert.equal(decision.usablePct, 10);
  assert.equal(decision.chosen.title, "Add unit tests for auth");
  assert.equal(decision.skipped.length, 2);
});

test("scheduler enters WRAP_UP when remaining quota is inside reserve", () => {
  const tasks = parseTasksFromMarkdown("- [ ] Tiny fix [size:S]", "TODO.md", DEFAULT_CONFIG.costEstimates);
  const quota = detectQuota({ config: DEFAULT_CONFIG, cliRemainingPct: 8 });
  const decision = pickNextTask(tasks, quota);
  assert.equal(decision.mode, "WRAP_UP");
  assert.equal(decision.chosen, null);
  assert.match(decision.skipped[0].reason, /safe-landing reserve/);
});

test("scheduler circuit breaker trips after maxFailures consecutive discarded attempts", () => {
  const tasks = parseTasksFromMarkdown("- [ ] Tiny fix [size:S] [value:5]", "TODO.md", DEFAULT_CONFIG.costEstimates);
  const quota = detectQuota({ config: DEFAULT_CONFIG, cliRemainingPct: 60 });
  const entries = [
    { status: "kept" },
    { status: "discarded" },
    { status: "discarded" },
    { status: "discarded" },
  ];
  assert.equal(countTrailingFailures(entries), 3);
  const decision = pickNextTask(tasks, quota, { maxFailures: 3, ledgerEntries: entries });
  assert.equal(decision.mode, "WRAP_UP");
  assert.equal(decision.circuitBreakerTripped, true);
  assert.match(decision.reason, /Circuit breaker tripped/);
});

test("planSession uses exact 0/1 knapsack to pack maximum value inside budget", () => {
  const md = `
- [ ] Small A [size:S] [value:4]
- [ ] Small B [size:S] [value:5]
- [ ] Medium A [size:M] [value:5]
- [ ] Medium B [size:M] [value:4]
- [ ] Huge task [size:L] [value:5]
`;
  // 34% remaining - 10% reserve = 24% usable budget
  // Optimal pack inside 24%: Small A(5,v4) + Small B(5,v5) + Medium A(12,v5) = 22%, v14 (2% headroom)
  const tasks = parseTasksFromMarkdown(md, "TODO.md", DEFAULT_CONFIG.costEstimates);
  const quota = detectQuota({ config: DEFAULT_CONFIG, cliRemainingPct: 34 });
  const plan = planSession(tasks, quota);
  assert.equal(plan.mode, "HARVEST");
  assert.equal(plan.totalCostPct, 22);
  assert.equal(plan.totalValue, 14);
  assert.equal(plan.remainingHeadroomPct, 2);
  assert.equal(plan.planned.length, 3);
  assert.ok(plan.skipped.some((s) => s.title === "Huge task"));
});

test("scheduler enters SCOUT mode when backlog is empty with usable quota", () => {
  const quota = detectQuota({ config: DEFAULT_CONFIG, cliRemainingPct: 40 });
  const decision = pickNextTask([], quota);
  assert.equal(decision.mode, "SCOUT");
  assert.equal(decision.usablePct, 30);
});

test("markTaskDone checks off the target markdown task line", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qh-mark-"));
  try {
    fs.writeFileSync(path.join(tmp, "TODO.md"), "- [ ] First\n- [ ] Second\n", "utf8");
    const res = markTaskDone("TODO.md:2", tmp);
    assert.equal(res.ok, true);
    const updated = fs.readFileSync(path.join(tmp, "TODO.md"), "utf8");
    assert.equal(updated, "- [ ] First\n- [x] Second\n");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("scoutRepo finds TODO comments, missing tests, and dedupeSuggestions avoids repeats", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qh-scout-"));
  try {
    const src = Array.from({ length: 30 }, (_, i) =>
      i === 2 ? "// FIXME: handle edge case" : `export const v${i} = ${i};`
    ).join("\n");
    fs.writeFileSync(path.join(tmp, "billing.js"), src, "utf8");
    const found = scoutRepo(tmp, 10);
    assert.ok(found.some((s) => s.type === "todo" && s.title.includes("FIXME")));
    assert.ok(found.some((s) => s.type === "missing-test" && s.file === "billing.js"));

    const existing = `- [ ] Add unit tests for billing.js [size:S] [value:4]\n`;
    const deduped = dedupeSuggestions(found, existing);
    assert.equal(deduped.length, found.length - 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("sandbox create & discard work cleanly on a real git repo and protect main", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qh-git-"));
  try {
    execFileSync("git", ["init", "-b", "main"], { cwd: tmp, stdio: "ignore" });
    execFileSync("git", ["config", "user.name", "sharmao07"], { cwd: tmp });
    execFileSync("git", ["config", "user.email", "164751031+sharmao07@users.noreply.github.com"], { cwd: tmp });
    fs.writeFileSync(path.join(tmp, "a.txt"), "hello\n", "utf8");
    execFileSync("git", ["add", "."], { cwd: tmp });
    execFileSync("git", ["commit", "-m", "init"], { cwd: tmp, stdio: "ignore" });

    assert.equal(slugify("Add Auth Tests!!"), "add-auth-tests");
    assert.equal(isWorkingTreeClean(tmp), true);

    const refused = discardSandboxBranch({ branch: "main", cwd: tmp });
    assert.equal(refused.ok, false);
    assert.match(refused.reason, /Refusing to delete/);

    const created = createSandboxBranch("Bad Attempt", "harvest/", tmp);
    assert.equal(created.ok, true);
    assert.equal(currentBranch(tmp), "harvest/bad-attempt");

    fs.writeFileSync(path.join(tmp, "a.txt"), "broken\n", "utf8");
    fs.writeFileSync(path.join(tmp, "scratch.tmp"), "junk\n", "utf8");
    assert.equal(isWorkingTreeClean(tmp), false);

    const discarded = discardSandboxBranch({ cleanUntracked: true, cwd: tmp });
    assert.equal(discarded.ok, true);
    assert.equal(discarded.returnedTo, "main");
    assert.equal(currentBranch(tmp), "main");
    assert.equal(fs.readFileSync(path.join(tmp, "a.txt"), "utf8"), "hello\n");
    assert.equal(fs.existsSync(path.join(tmp, "scratch.tmp")), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("renderHarvestReport formats kept, discarded, and wrapped sections", () => {
  const md = renderHarvestReport({
    ledger: {
      entries: [
        { title: "Add tests", status: "kept", costPct: 5, branch: "harvest/tests", note: "ok" },
        { title: "Bad idea", status: "discarded", costPct: 12, note: "failed lint" },
        { title: "Big task", status: "wrapped", costPct: 0, note: "inside reserve" },
      ],
    },
    config: DEFAULT_CONFIG,
    quota: { remainingPct: 8, mode: "WRAP_UP" },
  });
  assert.match(md, /Kept \(ready to review\):\*\* 1/);
  assert.match(md, /Discarded \(failed\/oversized\):\*\* 1/);
  assert.match(md, /Wrapped cleanly:\*\* 1/);
  assert.match(md, /~17%/);
});

test("dual-window quota picks the tighter (binding) limit", () => {
  const q1 = detectQuota({
    config: DEFAULT_CONFIG,
    cliWeeklyPct: 48,
    cliFiveHourPct: 65,
    cliWeeklyReset: "2d 5h",
    cliFiveHourReset: "16m",
  });
  assert.equal(q1.remainingPct, 48);
  assert.equal(q1.usablePct, 38);
  assert.equal(q1.limitingWindow, "weekly");
  assert.equal(q1.resetIn, "2d 5h");
  assert.equal(q1.mode, "HARVEST");

  const q2 = detectQuota({
    config: DEFAULT_CONFIG,
    cliWeeklyPct: 80,
    cliFiveHourPct: 8,
    cliFiveHourReset: "22m",
  });
  assert.equal(q2.remainingPct, 8);
  assert.equal(q2.usablePct, 0);
  assert.equal(q2.limitingWindow, "5h");
  assert.equal(q2.resetIn, "22m");
  assert.equal(q2.mode, "WRAP_UP");
});

test("CLI init -> doctor -> scout(dedupe) -> plan -> next -> record(--task-id) -> harvest end-to-end", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qh-test-"));
  try {
    fs.writeFileSync(
      path.join(tmp, "worker.js"),
      Array.from({ length: 30 }, (_, i) => `export const x${i} = ${i};`).join("\n"),
      "utf8"
    );

    execFileSync("node", [CLI, "init", "--json"], { cwd: tmp });
    const doc = JSON.parse(execFileSync("node", [CLI, "doctor", "--json"], { cwd: tmp, encoding: "utf8" }));
    assert.equal(doc.nodeSupported, true);
    assert.equal(doc.configPresent, true);
    assert.equal(doc.safety.allowPush, false);

    // First scout appends worker.js; second scout skips duplicate
    const s1 = JSON.parse(execFileSync("node", [CLI, "scout", "--append", "--json"], { cwd: tmp, encoding: "utf8" }));
    assert.equal(s1.count, 1);
    const s2 = JSON.parse(execFileSync("node", [CLI, "scout", "--append", "--json"], { cwd: tmp, encoding: "utf8" }));
    assert.equal(s2.count, 0);
    assert.equal(s2.skippedDuplicates, 1);

    const planOut = JSON.parse(
      execFileSync("node", [CLI, "plan", "--weekly-pct", "48", "--five-hour-pct", "65", "--json"], {
        cwd: tmp,
        encoding: "utf8",
      })
    );
    assert.equal(planOut.mode, "HARVEST");
    assert.equal(planOut.usablePct, 38);
    assert.ok(planOut.planned.length >= 2);

    const nextOut = JSON.parse(
      execFileSync("node", [CLI, "next", "--remaining-pct", "35", "--json"], {
        cwd: tmp,
        encoding: "utf8",
      })
    );
    assert.equal(nextOut.mode, "HARVEST");
    assert.ok(nextOut.chosen);

    const rec = JSON.parse(
      execFileSync(
        "node",
        [
          CLI,
          "record",
          "--title",
          nextOut.chosen.title,
          "--status",
          "kept",
          "--cost",
          String(nextOut.chosen.estCostPct),
          "--actual-cost",
          "4.5",
          "--size",
          "S",
          "--task-id",
          nextOut.chosen.id,
          "--branch",
          "harvest/core-tests",
          "--note",
          "All tests green",
          "--json",
        ],
        { cwd: tmp, encoding: "utf8" }
      )
    );
    assert.equal(rec.marked.ok, true);
    assert.equal(rec.entry.actualCostPct, 4.5);
    assert.equal(rec.entry.size, "S");

    execFileSync("node", [CLI, "harvest", "--remaining-pct", "8", "--out", "HARVEST.md"], {
      cwd: tmp,
    });
    const report = fs.readFileSync(path.join(tmp, "HARVEST.md"), "utf8");
    assert.match(report, /Kept \(ready to review\):\*\* 1/);
    assert.match(report, /4\.5% actual/);
    assert.match(report, /harvest\/core-tests/);
    assert.match(report, /All tests green/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("calibrateCostEstimates learns average actual cost per size", () => {
  const { costEstimates, learned } = calibrateCostEstimates([
    { size: "S", actualCostPct: 3 },
    { size: "S", actualCostPct: 5 },
    { size: "M", actualCostPct: 14 },
    { size: "L", actualCostPct: null },
  ]);
  assert.equal(costEstimates.S, 4);
  assert.equal(costEstimates.M, 14);
  assert.equal(costEstimates.L, DEFAULT_CONFIG.costEstimates.L);
  assert.equal(learned.S.samples, 2);
  assert.equal(learned.M.samples, 1);
  assert.equal(learned.L, undefined);
});

test("detectQuota scales reserve with cliTestMinutes unless --reserve-pct overrides", () => {
  const q1 = detectQuota({ config: DEFAULT_CONFIG, cliRemainingPct: 30, cliTestMinutes: 20 });
  assert.equal(q1.reservePct, 20);
  assert.equal(q1.usablePct, 10);

  const q2 = detectQuota({
    config: DEFAULT_CONFIG,
    cliRemainingPct: 30,
    cliTestMinutes: 20,
    cliReservePct: 12,
  });
  assert.equal(q2.reservePct, 12);
  assert.equal(q2.usablePct, 18);
});

test("pickNextTask prefers TODO tier over IDEAS tier and enforces minValue floor", () => {
  const tasks = [
    { id: "IDEAS.md:1", title: "Low idea", size: "S", value: 2, estCostPct: 5, score: 0.4, priorityTier: 1 },
    { id: "IDEAS.md:2", title: "High idea", size: "S", value: 5, estCostPct: 5, score: 1.0, priorityTier: 1 },
    { id: "TODO.md:1", title: "Todo item", size: "S", value: 3, estCostPct: 5, score: 0.6, priorityTier: 0 },
  ];
  const quota = { mode: "HARVEST", remainingPct: 30, usablePct: 20, reservePct: 10 };
  const picked = pickNextTask(tasks, quota, { minValue: 3 });
  assert.equal(picked.chosen.id, "TODO.md:1");
  assert.equal(picked.skipped.some((s) => s.id === "IDEAS.md:1"), true);

  const blocked = pickNextTask([tasks[0]], quota, { minValue: 4 });
  assert.equal(blocked.mode, "WRAP_UP");
  assert.equal(blocked.chosen, null);
});

test("renderHarvestReport includes deferred, recovery check, and next command", () => {
  const md = renderHarvestReport({
    ledger: { entries: [] },
    config: DEFAULT_CONFIG,
    quota: { remainingPct: 10, mode: "WRAP_UP" },
    deferred: [{ title: "Big refactor", reason: "needs ~25% > 0% usable" }],
    repoHealth: {
      gitRepo: true,
      branch: "main",
      onProtectedBranch: true,
      workingTreeClean: true,
      dirtyCount: 0,
    },
    nextCommand: 'quotaharvest sandbox --slug "add-tests"',
  });
  assert.match(md, /## Deferred \/ Skipped Tasks/);
  assert.match(md, /Big refactor/);
  assert.match(md, /## Recovery Check/);
  assert.match(md, /Protected branch clean:\*\* yes/);
  assert.match(md, /## Next Command/);
  assert.match(md, /quotaharvest sandbox --slug "add-tests"/);
});

test("createSandboxBranch supports optional worktree and validateRepoHealth reports state", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qh-wt-"));
  try {
    execFileSync("git", ["init", "-b", "main"], { cwd: tmp });
    execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: tmp });
    execFileSync("git", ["config", "user.name", "Test"], { cwd: tmp });
    fs.writeFileSync(path.join(tmp, "a.txt"), "hello\n", "utf8");
    execFileSync("git", ["add", "."], { cwd: tmp });
    execFileSync("git", ["commit", "-m", "init"], { cwd: tmp });

    const wt = createSandboxBranch("parallel-task", "harvest/", tmp, { worktree: true });
    assert.equal(wt.ok, true);
    assert.equal(wt.branch, "harvest/parallel-task");
    assert.equal(fs.existsSync(wt.worktreePath), true);
    assert.equal(currentBranch(tmp), "main");

    const health = validateRepoHealth(wt.worktreePath);
    assert.equal(health.gitRepo, true);
    assert.equal(health.branch, "harvest/parallel-task");
    assert.equal(health.workingTreeClean, true);
    assert.equal(health.onProtectedBranch, false);

    execFileSync("git", ["worktree", "remove", "--force", wt.worktreePath], { cwd: tmp });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
