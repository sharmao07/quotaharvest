import fs from "node:fs";
import path from "node:path";

export function renderHarvestReport({
  ledger,
  config,
  quota,
  deferred = [],
  repoHealth = null,
  nextCommand = null,
}) {
  const entries = ledger.entries ?? [];
  const kept = entries.filter((e) => e.status === "kept");
  const discarded = entries.filter((e) => e.status === "discarded");
  const wrapped = entries.filter((e) => e.status === "wrapped");
  const totalCost = entries.reduce((sum, e) => sum + Number(e.costPct ?? 0), 0);
  const actualEntries = entries.filter((e) => e.actualCostPct !== null && e.actualCostPct !== undefined);
  const totalActual = actualEntries.reduce((sum, e) => sum + Number(e.actualCostPct), 0);

  const lines = [
    "# QuotaHarvest Morning Report",
    "",
    `> Generated: ${new Date().toISOString()}`,
    `> Safety policy: push=${config.safety.allowPush ? "on" : "OFF"}, deploy=${config.safety.allowDeploy ? "on" : "OFF"}, spend=${config.safety.allowSpend ? "on" : "OFF"}`,
    "",
    "## Summary",
    "",
    `- **Kept (ready to review):** ${kept.length}`,
    `- **Discarded (failed/oversized):** ${discarded.length}`,
    `- **Wrapped cleanly:** ${wrapped.length}`,
    actualEntries.length > 0
      ? `- **Quota harvested:** ~${Math.round(totalCost * 10) / 10}% est / ${Math.round(totalActual * 10) / 10}% actual (${actualEntries.length}/${entries.length} measured)`
      : `- **Estimated quota harvested:** ~${Math.round(totalCost * 10) / 10}%`,
    quota?.remainingPct !== null && quota?.remainingPct !== undefined
      ? `- **Remaining quota at report time:** ${quota.remainingPct}% (${quota.mode})`
      : "- **Remaining quota at report time:** not specified",
    "",
    "## Kept Deliverables",
    "",
  ];

  if (kept.length === 0) {
    lines.push("_No completed deliverables recorded yet._");
  } else {
    for (const e of kept) {
      const br = e.branch ? ` (\`${e.branch}\`)` : "";
      const note = e.note ? ` — ${e.note}` : "";
      const actual = e.actualCostPct !== null && e.actualCostPct !== undefined ? `, ${e.actualCostPct}% actual` : "";
      lines.push(`- [x] **${e.title}**${br} (~${e.costPct ?? 0}% est${actual})${note}`);
    }
  }

  if (discarded.length > 0) {
    lines.push("", "## Discarded Attempts", "");
    for (const e of discarded) {
      const note = e.note ? ` — ${e.note}` : "";
      lines.push(`- [ ] ~~${e.title}~~ (~${e.costPct ?? 0}%)${note}`);
    }
  }

  if (wrapped.length > 0) {
    lines.push("", "## Clean Wrap-Ups", "");
    for (const e of wrapped) {
      const note = e.note ? ` — ${e.note}` : "";
      lines.push(`- **${e.title}**${note}`);
    }
  }

  if (deferred.length > 0) {
    lines.push("", "## Deferred / Skipped Tasks", "");
    for (const d of deferred) {
      const reason = d.reason ? ` — ${d.reason}` : "";
      lines.push(`- [ ] ${d.title}${reason}`);
    }
  }

  if (repoHealth?.gitRepo) {
    const cleanLabel = repoHealth.workingTreeClean
      ? "clean"
      : `${repoHealth.dirtyCount} uncommitted file(s)`;
    const branchWarn =
      repoHealth.onProtectedBranch && !repoHealth.workingTreeClean
        ? " (WARNING: uncommitted changes on protected branch)"
        : "";
    lines.push(
      "",
      "## Recovery Check",
      "",
      `- **Branch:** \`${repoHealth.branch}\``,
      `- **Working tree:** ${cleanLabel}${branchWarn}`,
      `- **Protected branch clean:** ${repoHealth.onProtectedBranch && !repoHealth.workingTreeClean ? "NO" : "yes"}`
    );
  }

  lines.push(
    "",
    "## Next Command",
    "",
    "```bash",
    nextCommand || "quotaharvest next",
    "```",
    "",
    "## Review Next",
    "",
    "1. Inspect each kept `harvest/*` branch (`git diff main...<branch>`).",
    "2. Merge what you like; delete branches you don't.",
    "3. Nothing was pushed, deployed, or spent automatically.",
    ""
  );

  return lines.join("\n");
}

export function writeHarvestReport({
  outFile,
  ledger,
  config,
  quota,
  deferred = [],
  repoHealth = null,
  nextCommand = null,
  cwd = process.cwd(),
}) {
  const md = renderHarvestReport({ ledger, config, quota, deferred, repoHealth, nextCommand });
  const target = path.isAbsolute(outFile) ? outFile : path.join(cwd, outFile);
  fs.writeFileSync(target, md, "utf8");
  return { path: target, markdown: md };
}
