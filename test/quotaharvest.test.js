import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { computeMode, detectQuota } from "../lib/quota.js";
import { DEFAULT_CONFIG } from "../lib/config.js";
import { markTaskDone, parseTasksFromMarkdown, pickNextTask } from "../lib/scheduler.js";
import { scoutRepo } from "../lib/scout.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.resolve(__dirname, "..", "bin", "quotaharvest.js");

test("computeMode handles HARVEST, WRAP_UP, STOP, and UNKNOWN", () => {
  assert.equal(computeMode(50, 10), "HARVEST");
  assert.equal(computeMode(10, 10), "WRAP_UP");
  assert.equal(computeMode(4, 10), "WRAP_UP");
  assert.equal(computeMode(0, 10), "STOP");
  assert.equal(computeMode(null, 10), "UNKNOWN");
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

test("scoutRepo finds TODO comments and missing test files", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qh-scout-"));
  try {
    const src = Array.from({ length: 30 }, (_, i) =>
      i === 2 ? "// FIXME: handle edge case" : `export const v${i} = ${i};`
    ).join("\n");
    fs.writeFileSync(path.join(tmp, "billing.js"), src, "utf8");
    const found = scoutRepo(tmp, 10);
    assert.ok(found.some((s) => s.type === "todo" && s.title.includes("FIXME")));
    assert.ok(found.some((s) => s.type === "missing-test" && s.file === "billing.js"));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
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

test("CLI init -> doctor -> next -> record(--task-id) -> harvest end-to-end", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qh-test-"));
  try {
    execFileSync("node", [CLI, "init", "--json"], { cwd: tmp });
    const doc = JSON.parse(execFileSync("node", [CLI, "doctor", "--json"], { cwd: tmp, encoding: "utf8" }));
    assert.equal(doc.nodeSupported, true);
    assert.equal(doc.configPresent, true);
    assert.equal(doc.safety.allowPush, false);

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

    execFileSync("node", [CLI, "harvest", "--remaining-pct", "8", "--out", "HARVEST.md"], {
      cwd: tmp,
    });
    const report = fs.readFileSync(path.join(tmp, "HARVEST.md"), "utf8");
    assert.match(report, /Kept \(ready to review\):\*\* 1/);
    assert.match(report, /harvest\/core-tests/);
    assert.match(report, /All tests green/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
