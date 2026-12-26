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

export function loadBacklogTasks(cwd, config, explicitFile) {
  const files = explicitFile
    ? [explicitFile]
    : config.backlogFiles ?? ["TODO.md", "IDEAS.md"];

  const all = [];
  for (const rel of files) {
    const full = path.isAbsolute(rel) ? rel : path.join(cwd, rel);
    if (!fs.existsSync(full)) continue;
    const content = fs.readFileSync(full, "utf8");
    all.push(...parseTasksFromMarkdown(content, rel, config.costEstimates));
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

export function pickNextTask(tasks, quota) {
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
  const fitting = [];
  const skipped = [];

  for (const t of tasks) {
    if (t.estCostPct <= usablePct) {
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
      reason: `All remaining ${tasks.length} task(s) are too large for your ${usablePct}% usable budget. Enter WRAP_UP mode to avoid half-finished code.`,
    };
  }

  // Highest value-per-quota-percent wins; ties break by smaller cost (finish cleanly!)
  fitting.sort((a, b) => {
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
