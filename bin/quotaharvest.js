#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import {
  DEFAULT_CONFIG,
  calibrateCostEstimates,
  loadConfig,
  loadLedger,
  saveConfig,
  saveLedger,
} from "../lib/config.js";
import { detectQuota } from "../lib/quota.js";
import { writeHarvestReport } from "../lib/report.js";
import {
  createSandboxBranch,
  currentBranch,
  discardSandboxBranch,
  isGitRepo,
  isWorkingTreeClean,
  slugify,
  validateRepoHealth,
} from "../lib/sandbox.js";
import { loadBacklogTasks, markTaskDone, pickNextTask, planSession } from "../lib/scheduler.js";
import { dedupeSuggestions, formatScoutMarkdown, scoutRepo } from "../lib/scout.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SKILL_SRC = path.resolve(__dirname, "..", "skill", "SKILL.md");

function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    } else {
      positionals.push(a);
    }
  }
  return { command: positionals[0] ?? "help", positionals: positionals.slice(1), flags };
}

function out(data, asJson) {
  if (asJson) {
    console.log(JSON.stringify(data, null, 2));
  } else {
    console.log(data);
  }
}

function hasCommand(cmd) {
  try {
    execFileSync(cmd, ["--version"], { stdio: ["ignore", "ignore", "ignore"], timeout: 3000 });
    return true;
  } catch {
    return false;
  }
}

function printHelp() {
  console.log(`QuotaHarvest v1.3.0 — Turn expiring AI quota into clean morning deliverables.

Usage:
  quotaharvest init [--skill-dir PATH]
  quotaharvest doctor [--json]
  quotaharvest status [--remaining-pct N | --weekly-pct N --five-hour-pct N] [--reserve-pct N] [--test-minutes N] [--reset-in STR] [--json]
  quotaharvest next [--remaining-pct N | --weekly-pct N --five-hour-pct N] [--reserve-pct N] [--test-minutes N] [--min-value N] [--file PATH] [--json]
  quotaharvest plan [--remaining-pct N | --weekly-pct N --five-hour-pct N] [--reserve-pct N] [--test-minutes N] [--min-value N] [--file PATH] [--json]
  quotaharvest scout [--limit N] [--append] [--json]
  quotaharvest sandbox --slug NAME [--worktree] [--json]
  quotaharvest discard [--branch NAME] [--to main] [--clean-untracked] [--json]
  quotaharvest record --title STR --status kept|discarded|wrapped [--cost N] [--actual-cost N] [--size S|M|L] [--task-id FILE:LINE] [--branch NAME] [--note STR] [--json]
  quotaharvest harvest [--out PATH] [--remaining-pct N] [--test-minutes N] [--min-value N] [--json]
`);
}

function main() {
  const { command, flags } = parseArgs(process.argv.slice(2));
  const cwd = process.cwd();
  const asJson = Boolean(flags.json);
  const config = loadConfig(cwd);

  if (command === "help" || flags.help) {
    printHelp();
    return;
  }

  if (command === "init") {
    saveConfig(DEFAULT_CONFIG, cwd);
    const skillDest = flags["skill-dir"]
      ? path.resolve(cwd, String(flags["skill-dir"]), "quotaharvest", "SKILL.md")
      : path.join(cwd, ".quotaharvest", "SKILL.md");
    fs.mkdirSync(path.dirname(skillDest), { recursive: true });
    fs.copyFileSync(SKILL_SRC, skillDest);

    const ideasPath = path.join(cwd, "IDEAS.md");
    let createdIdeas = false;
    if (!fs.existsSync(ideasPath)) {
      fs.writeFileSync(
        ideasPath,
        `# Ideas Backlog (QuotaHarvest)\n\nTag tasks with \`[size:S|M|L]\` and \`[value:1-5]\` so QuotaHarvest picks what fits.\n\n- [ ] Add unit tests for core helper [size:S] [value:4]\n- [ ] Improve README quickstart examples [size:S] [value:3]\n`,
        "utf8"
      );
      createdIdeas = true;
    }

    const result = {
      ok: true,
      configPath: ".quotaharvest/config.json",
      skillPath: skillDest,
      createdIdeas,
    };
    if (asJson) {
      out(result, true);
    } else {
      console.log(`Initialized QuotaHarvest in ${cwd}`);
      console.log(`  Config: .quotaharvest/config.json`);
      console.log(`  Skill:  ${skillDest}`);
      if (createdIdeas) console.log(`  Ideas:  IDEAS.md (created starter backlog)`);
    }
    return;
  }

  if (command === "doctor") {
    const gitOk = isGitRepo(cwd);
    const clean = isWorkingTreeClean(cwd);
    const ccusageOk = hasCommand("ccusage");
    const checks = {
      nodeVersion: process.version,
      nodeSupported: Number(process.versions.node.split(".")[0]) >= 18,
      configPresent: fs.existsSync(path.join(cwd, ".quotaharvest", "config.json")),
      gitRepo: gitOk,
      branch: gitOk ? currentBranch(cwd) : null,
      workingTreeClean: clean,
      ccusageInstalled: ccusageOk,
      safety: config.safety,
    };
    if (asJson) {
      out(checks, true);
    } else {
      console.log(`Node:     ${checks.nodeVersion} (${checks.nodeSupported ? "ok" : "need >=18"})`);
      console.log(`Config:   ${checks.configPresent ? "present" : "missing (run init)"}`);
      console.log(`Git repo: ${checks.gitRepo ? `yes (branch: ${checks.branch}, clean: ${checks.workingTreeClean})` : "no"}`);
      console.log(`ccusage:  ${checks.ccusageInstalled ? "installed (auto quota detection enabled)" : "not installed (use --remaining-pct)"}`);
      console.log(`Safety:   push=${checks.safety.allowPush ? "on" : "OFF"}, deploy=${checks.safety.allowDeploy ? "on" : "OFF"}, spend=${checks.safety.allowSpend ? "on" : "OFF"}`);
    }
    return;
  }

  if (command === "scout") {
    const limit = Math.max(1, Math.min(30, Number(flags.limit ?? 8)));
    const rawSuggestions = scoutRepo(cwd, limit);
    const ideasPath = path.join(cwd, "IDEAS.md");
    const existing = fs.existsSync(ideasPath) ? fs.readFileSync(ideasPath, "utf8") : "";
    const suggestions = flags.append
      ? dedupeSuggestions(rawSuggestions, existing)
      : rawSuggestions;
    const skippedDuplicates = rawSuggestions.length - suggestions.length;
    const md = formatScoutMarkdown(suggestions);
    if (flags.append && suggestions.length > 0) {
      const prefix = existing ? "\n" : "# Ideas Backlog (QuotaHarvest)\n\n";
      fs.appendFileSync(ideasPath, `${prefix}${md}\n`, "utf8");
    }
    if (asJson) {
      out(
        { count: suggestions.length, skippedDuplicates, appended: Boolean(flags.append), suggestions },
        true
      );
    } else if (suggestions.length === 0) {
      console.log(
        skippedDuplicates > 0
          ? `All ${skippedDuplicates} scouted task(s) already exist in IDEAS.md.`
          : "No obvious TODO/test/large-file suggestions found."
      );
    } else {
      console.log(`Found ${suggestions.length} scouted task(s):`);
      console.log(md);
      if (flags.append) {
        console.log(
          `\nAppended ${suggestions.length} new task(s) to IDEAS.md` +
            (skippedDuplicates > 0 ? ` (${skippedDuplicates} duplicate(s) skipped).` : ".")
        );
      }
    }
    return;
  }

  const quota = detectQuota({
    config,
    cliRemainingPct: flags["remaining-pct"],
    cliResetIn: flags["reset-in"],
    cliWeeklyPct: flags["weekly-pct"],
    cliFiveHourPct: flags["five-hour-pct"],
    cliWeeklyReset: flags["weekly-reset"],
    cliFiveHourReset: flags["five-hour-reset"],
    cliReservePct: flags["reserve-pct"],
    cliTestMinutes: flags["test-minutes"],
  });

  if (command === "status") {
    if (asJson) {
      out(quota, true);
    } else {
      console.log(`Mode:      ${quota.mode}`);
      console.log(`Source:    ${quota.source}`);
      console.log(
        `Remaining: ${quota.remainingPct !== null ? `${quota.remainingPct}%` : "unknown"} (reserve: ${quota.reservePct}%, usable: ${quota.usablePct}%)`
      );
      if (quota.limitingWindow) {
        const parts = [];
        if (quota.weeklyPct !== null) parts.push(`weekly=${quota.weeklyPct}%`);
        if (quota.fiveHourPct !== null) parts.push(`5h=${quota.fiveHourPct}%`);
        console.log(`Windows:   ${parts.join(", ")} (limiting: ${quota.limitingWindow})`);
      }
      if (quota.resetIn) console.log(`Reset in:  ${quota.resetIn}`);
      if (quota.hint) console.log(`Hint:      ${quota.hint}`);
    }
    return;
  }

  if (command === "next") {
    const ledger = loadLedger(cwd);
    const { costEstimates, learned } = calibrateCostEstimates(ledger.entries, config.costEstimates);
    const tasks = loadBacklogTasks(cwd, config, flags.file ? String(flags.file) : undefined, costEstimates);
    const minValue = flags["min-value"] !== undefined ? Number(flags["min-value"]) : config.minValue;
    const decision = pickNextTask(tasks, quota, {
      maxFailures: config.maxFailures,
      ledgerEntries: ledger.entries,
      minValue,
    });
    const payload = { quota, calibratedCosts: learned, ...decision };
    if (asJson) {
      out(payload, true);
    } else {
      console.log(`Mode: ${decision.mode} | Usable budget: ${decision.usablePct}%`);
      if (decision.chosen) {
        console.log(
          `Next: [${decision.chosen.size}, v${decision.chosen.value}, ~${decision.chosen.estCostPct}%] ${decision.chosen.title} (${decision.chosen.id})`
        );
      }
      console.log(`Why:  ${decision.reason}`);
      if (decision.skipped?.length > 0) {
        console.log(`Skipped (${decision.skipped.length}):`);
        for (const s of decision.skipped.slice(0, 5)) {
          console.log(`  - ${s.title} (${s.reason})`);
        }
      }
    }
    return;
  }

  if (command === "plan") {
    const ledger = loadLedger(cwd);
    const { costEstimates, learned } = calibrateCostEstimates(ledger.entries, config.costEstimates);
    const tasks = loadBacklogTasks(cwd, config, flags.file ? String(flags.file) : undefined, costEstimates);
    const minValue = flags["min-value"] !== undefined ? Number(flags["min-value"]) : config.minValue;
    const plan = planSession(tasks, quota, {
      maxFailures: config.maxFailures,
      ledgerEntries: ledger.entries,
      minValue,
    });
    const payload = { quota, calibratedCosts: learned, ...plan };
    if (asJson) {
      out(payload, true);
    } else {
      console.log(
        `Mode: ${plan.mode} | Usable budget: ${plan.usablePct}% | Packed: ~${plan.totalCostPct}% (value ${plan.totalValue}, headroom ${plan.remainingHeadroomPct}%)`
      );
      console.log(`Why:  ${plan.reason}`);
      if (plan.planned.length > 0) {
        console.log("Session Plan:");
        plan.planned.forEach((t, idx) => {
          console.log(`  ${idx + 1}. [${t.size}, v${t.value}, ~${t.estCostPct}%] ${t.title} (${t.id})`);
        });
      }
      if (plan.skipped.length > 0) {
        console.log(`Skipped (${plan.skipped.length}):`);
        for (const s of plan.skipped.slice(0, 5)) {
          console.log(`  - ${s.title} (${s.reason})`);
        }
      }
    }
    return;
  }

  if (command === "sandbox") {
    const slug = String(flags.slug ?? "task");
    const res = createSandboxBranch(slug, config.branchPrefix, cwd, {
      worktree: Boolean(flags.worktree),
    });
    if (asJson) {
      out(res, true);
    } else if (res.ok) {
      console.log(
        res.worktreePath
          ? `Created isolated worktree branch: ${res.branch} (${res.worktreePath})`
          : `Created isolated sandbox branch: ${res.branch}`
      );
    } else {
      console.error(`Sandbox failed: ${res.reason}`);
      process.exit(1);
    }
    return;
  }

  if (command === "discard") {
    const res = discardSandboxBranch({
      branch: flags.branch ? String(flags.branch) : undefined,
      fallbackBranch: flags.to ? String(flags.to) : undefined,
      prefix: config.branchPrefix,
      cleanUntracked: Boolean(flags["clean-untracked"]),
      cwd,
    });
    if (asJson) {
      out(res, true);
    } else if (res.ok) {
      console.log(`Discarded '${res.deleted}' and returned to '${res.returnedTo}'.`);
    } else {
      console.error(`Discard failed: ${res.reason}`);
      process.exit(1);
    }
    return;
  }

  if (command === "record") {
    const title = String(flags.title ?? "").trim();
    const status = String(flags.status ?? "kept");
    if (!title || !["kept", "discarded", "wrapped"].includes(status)) {
      console.error("Usage: quotaharvest record --title STR --status kept|discarded|wrapped [--cost N] [--actual-cost N] [--size S|M|L] [--task-id FILE:LINE] [--branch NAME] [--note STR]");
      process.exit(1);
    }
    const ledger = loadLedger(cwd);
    const hasActual = flags["actual-cost"] !== undefined;
    const size = flags.size ? String(flags.size).toUpperCase() : null;
    const entry = {
      id: `${Date.now()}-${slugify(title).slice(0, 16)}`,
      timestamp: new Date().toISOString(),
      title,
      status,
      costPct: Number(flags.cost ?? 0),
      actualCostPct: hasActual ? Number(flags["actual-cost"]) : null,
      size: size && ["S", "M", "L"].includes(size) ? size : null,
      branch: flags.branch ? String(flags.branch) : currentBranch(cwd),
      note: flags.note ? String(flags.note) : "",
    };
    ledger.entries.push(entry);
    saveLedger(ledger, cwd);

    let marked = null;
    if (status === "kept" && flags["task-id"]) {
      marked = markTaskDone(String(flags["task-id"]), cwd);
    }

    if (asJson) {
      out({ ok: true, entry, marked }, true);
    } else {
      const actualLabel = entry.actualCostPct !== null ? `, actual ${entry.actualCostPct}%` : "";
      console.log(`Recorded [${entry.status}] ${entry.title} (~${entry.costPct}% est${actualLabel})`);
      if (marked?.ok) console.log(`Marked done: ${marked.file}:${marked.line}`);
    }
    return;
  }

  if (command === "harvest") {
    const ledger = loadLedger(cwd);
    const { costEstimates } = calibrateCostEstimates(ledger.entries, config.costEstimates);
    const tasks = loadBacklogTasks(cwd, config, undefined, costEstimates);
    const minValue = flags["min-value"] !== undefined ? Number(flags["min-value"]) : config.minValue;
    const decision = pickNextTask(tasks, quota, {
      maxFailures: config.maxFailures,
      ledgerEntries: ledger.entries,
      minValue,
    });
    const repoHealth = validateRepoHealth(cwd);
    const nextCommand = decision.chosen
      ? `quotaharvest sandbox --slug "${slugify(decision.chosen.title)}"`
      : decision.mode === "SCOUT"
        ? "quotaharvest scout --limit 5 --append"
        : "quotaharvest next";
    const outFile = String(flags.out ?? config.reportFile ?? "HARVEST.md");
    const written = writeHarvestReport({
      outFile,
      ledger,
      config,
      quota,
      deferred: decision.skipped ?? [],
      repoHealth,
      nextCommand,
      cwd,
    });
    if (asJson) {
      out({ ok: true, path: written.path, entries: ledger.entries.length, repoHealth, nextCommand }, true);
    } else {
      console.log(`Wrote morning report to ${written.path} (${ledger.entries.length} entries)`);
    }
    return;
  }

  printHelp();
  process.exit(1);
}

main();
