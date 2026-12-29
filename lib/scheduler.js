import fs from "node:fs";
import path from "node:path";

const LARGE_KEYWORDS = /\b(rewrite|migrate|migration|redesign|architecture|overhaul|engine|refactor all|full app)\b/i;
const SMALL_KEYWORDS = /\b(test|tests|typo|lint|docs|readme|cleanup|fix|bug|button|tooltip|badge|export|helper|cli flag)\b/i;

export function inferSize(text) {
  const explicit = text.match(/\[size:\s*([SML])\]/i);
  if (explicit) return explicit[1].toUpperCase();
  if (LARGE_KEYWORDS.test(text)) return "L";
  if (SMALL_KEYWORDS.test(text)) return "S";
  return "M";
}

export function inferValue(text) {
  const explicit = text.match(/\[value:\s*([1-5])\]/i);
  if (explicit) return Number(explicit[1]);
  if (/\b(crash|security|bug|broken|failing|test)\b/i.test(text)) return 4;
  if (/\b(prototype|feature|idea|cli|ui)\b/i.test(text)) return 3;
  return 2;
}

export function cleanTitle(text) {
  return text
    .replace(/\[size:\s*[SML]\]/gi, "")
    .replace(/\[value:\s*[1-5]\]/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseTasksFromMarkdown(markdown, sourceFile, costEstimates) {
  const tasks = [];
  const lines = markdown.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const match = line.match(/^\s*[-*]\s+\[([ xX])\]\s+(.+)$/);
    if (!match) continue;
    const done = match[1].toLowerCase() === "x";
    if (done) continue;

    const raw = match[2].trim();
    const size = inferSize(raw);
    const value = inferValue(raw);
    const estCostPct = Number(costEstimates?.[size] ?? 12);
    const title = cleanTitle(raw);

    tasks.push({
      id: `${path.basename(sourceFile)}:${i + 1}`,
      sourceFile: path.basename(sourceFile),
      line: i + 1,
      title,
      size,
      value,
      estCostPct,
      score: Math.round((value / Math.max(1, estCostPct)) * 100) / 100,
    });
  }

  return tasks;
}

export function loadBacklogTasks(cwd, config, explicitFile, costEstimatesOverride) {
  const files = explicitFile
    ? [explicitFile]
    : config.backlogFiles ?? ["TODO.md", "IDEAS.md"];
  const costs = costEstimatesOverride ?? config.costEstimates;

  const all = [];
  for (let i = 0; i < files.length; i++) {
    const rel = files[i];
    const full = path.isAbsolute(rel) ? rel : path.join(cwd, rel);
    if (!fs.existsSync(full)) continue;
    const content = fs.readFileSync(full, "utf8");
    const parsed = parseTasksFromMarkdown(content, rel, costs).map((t) => ({
      ...t,
      priorityTier: i,
    }));
    all.push(...parsed);
  }
  return all;
}

export function markTaskDone(taskId, cwd) {
  const sep = taskId.lastIndexOf(":");
  if (sep <= 0) return { ok: false, reason: "Expected task id format <file>:<line>" };
  const rel = taskId.slice(0, sep);
  const lineNum = Number(taskId.slice(sep + 1));
  if (!Number.isInteger(lineNum) || lineNum < 1) {
    return { ok: false, reason: "Invalid line number in task id" };
  }
  const full = path.isAbsolute(rel) ? rel : path.join(cwd, rel);
  if (!fs.existsSync(full)) {
    return { ok: false, reason: `File not found: ${rel}` };
  }
  const lines = fs.readFileSync(full, "utf8").split(/\r?\n/);
  const idx = lineNum - 1;
  if (idx >= lines.length) {
    return { ok: false, reason: `Line ${lineNum} out of range in ${rel}` };
  }
  const updated = lines[idx].replace(/^(\s*[-*]\s+)\[ \]/, "$1[x]");
  if (updated === lines[idx]) {
    return { ok: false, reason: `Line ${lineNum} is not an unchecked markdown task` };
  }
  lines[idx] = updated;
  fs.writeFileSync(full, lines.join("\n"), "utf8");
  return { ok: true, file: rel, line: lineNum };
}

export function countTrailingFailures(ledgerEntries = []) {
  let streak = 0;
  for (let i = ledgerEntries.length - 1; i >= 0; i--) {
    if (ledgerEntries[i]?.status === "discarded") {
      streak++;
    } else {
      break;
    }
  }
  return streak;
}

export function pickNextTask(tasks, quota, options = {}) {
  const maxFailures = Number(options.maxFailures ?? 3);
  const trailingFailures = countTrailingFailures(options.ledgerEntries ?? []);
  if (maxFailures > 0 && trailingFailures >= maxFailures) {
    return {
      mode: "WRAP_UP",
      circuitBreakerTripped: true,
      trailingFailures,
      usablePct: 0,
      chosen: null,
      skipped: tasks.map((t) => ({
        ...t,
        reason: `paused by circuit breaker (${trailingFailures} consecutive failures)`,
      })),
      reason: `Circuit breaker tripped: ${trailingFailures} consecutive discarded attempts (maxFailures=${maxFailures}). Stop building, inspect logs, and write HARVEST.md.`,
    };
  }

  if (quota.mode === "UNKNOWN") {
    return {
      mode: "UNKNOWN",
      usablePct: 0,
      chosen: null,
      skipped: [],
      reason: "Quota is unknown. Provide --remaining-pct or connect a usage source before picking a task.",
    };
  }

  if (quota.mode === "STOP") {
    return {
      mode: "STOP",
      usablePct: 0,
      chosen: null,
      skipped: tasks.map((t) => ({ ...t, reason: "0% remaining quota" })),
      reason: "Remaining quota is 0%. Stop immediately and preserve clean state.",
    };
  }

  if (quota.mode === "WRAP_UP") {
    return {
      mode: "WRAP_UP",
      usablePct: 0,
      chosen: null,
      skipped: tasks.map((t) => ({
        ...t,
        reason: `deferred inside ${quota.reservePct}% safe-landing reserve`,
      })),
      reason: `Remaining quota (${quota.remainingPct}%) is inside the ${quota.reservePct}% safe-landing reserve. Do NOT start new features — run tests, clean up, and write HARVEST.md.`,
    };
  }

  const usablePct = quota.usablePct;
  const minValue = Number(options.minValue ?? 1);
  const fitting = [];
  const skipped = [];

  for (const t of tasks) {
    if (t.value < minValue) {
      skipped.push({ ...t, reason: `value ${t.value} < minValue floor (${minValue})` });
    } else if (t.estCostPct <= usablePct) {
      fitting.push(t);
    } else {
      skipped.push({ ...t, reason: `needs ~${t.estCostPct}% > ${usablePct}% usable` });
    }
  }

  if (fitting.length === 0) {
    if (tasks.length === 0) {
      return {
        mode: "SCOUT",
        usablePct,
        chosen: null,
        skipped: [],
        reason: `No pending tasks found and ${usablePct}% usable quota remains. Enter SCOUT mode: scan the repo for 1 small high-value improvement (tests, bugs, docs, micro-prototype) fitting <= ${usablePct}%.`,
      };
    }
    return {
      mode: "WRAP_UP",
      usablePct,
      chosen: null,
      skipped,
      reason: `All remaining ${tasks.length} task(s) are deferred (too large for ${usablePct}% usable budget or below minValue=${minValue}). Enter WRAP_UP mode to avoid half-finished or low-value work.`,
    };
  }

  // Primary backlog (TODO.md) outranks secondary (IDEAS.md); then value/cost; then smaller cost
  fitting.sort((a, b) => {
    const tierA = a.priorityTier ?? 0;
    const tierB = b.priorityTier ?? 0;
    if (tierA !== tierB) return tierA - tierB;
    if (b.score !== a.score) return b.score - a.score;
    return a.estCostPct - b.estCostPct;
  });

  return {
    mode: "HARVEST",
    usablePct,
    chosen: fitting[0],
    alternatives: fitting.slice(1, 4),
    skipped,
    reason: `Selected highest-value task fitting inside ${usablePct}% usable budget (~${fitting[0].estCostPct}% est.).`,
  };
}

/**
 * Exact 0/1 knapsack planner: picks the maximum-value subset of tasks
 * whose combined cost fits inside usablePct (rounded down to integer %).
 */
export function planSession(tasks, quota, options = {}) {
  const single = pickNextTask(tasks, quota, options);
  if (single.mode !== "HARVEST") {
    return {
      mode: single.mode,
      circuitBreakerTripped: Boolean(single.circuitBreakerTripped),
      usablePct: single.usablePct,
      planned: [],
      totalCostPct: 0,
      totalValue: 0,
      remainingHeadroomPct: single.usablePct,
      skipped: single.skipped ?? [],
      reason: single.reason,
    };
  }

  const budget = Math.max(0, Math.floor(quota.usablePct));
  const minValue = Number(options.minValue ?? 1);
  const eligible = tasks.filter(
    (t) => t.value >= minValue && Math.ceil(t.estCostPct) <= budget
  );
  const n = eligible.length;

  // DP table storing best value for capacity 0..budget
  const dp = new Array(budget + 1).fill(0);
  const costUsed = new Array(budget + 1).fill(0);
  const pickedSets = Array.from({ length: budget + 1 }, () => []);

  for (let i = 0; i < n; i++) {
    const t = eligible[i];
    const w = Math.max(1, Math.ceil(t.estCostPct));
    const v = t.value;
    for (let c = budget; c >= w; c--) {
      const candVal = dp[c - w] + v;
      const candCost = costUsed[c - w] + w;
      if (candVal > dp[c] || (candVal === dp[c] && candCost < costUsed[c])) {
        dp[c] = candVal;
        costUsed[c] = candCost;
        pickedSets[c] = [...pickedSets[c - w], i];
      }
    }
  }

  const chosenIdx = new Set(pickedSets[budget]);
  const planned = eligible.filter((_, i) => chosenIdx.has(i));
  planned.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.estCostPct - b.estCostPct;
  });

  const totalCostPct = planned.reduce((s, t) => s + t.estCostPct, 0);
  const totalValue = planned.reduce((s, t) => s + t.value, 0);
  const remainingHeadroomPct = Math.round((quota.usablePct - totalCostPct) * 10) / 10;

  const skipped = tasks
    .filter((t) => !planned.some((p) => p.id === t.id))
    .map((t) => ({
      ...t,
      reason:
        t.estCostPct > quota.usablePct
          ? `needs ~${t.estCostPct}% > ${quota.usablePct}% usable`
          : "displaced by higher-value combination",
    }));

  return {
    mode: "HARVEST",
    usablePct: quota.usablePct,
    planned,
    totalCostPct,
    totalValue,
    remainingHeadroomPct,
    skipped,
    reason: `Packed ${planned.length} task(s) using ~${totalCostPct}% of ${quota.usablePct}% usable budget (total value ${totalValue}, ${remainingHeadroomPct}% headroom).`,
  };
}
