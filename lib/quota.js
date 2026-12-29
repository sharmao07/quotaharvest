import { execFileSync } from "node:child_process";

function parsePct(raw) {
  if (raw === undefined || raw === null || raw === "" || typeof raw === "boolean") {
    return null;
  }
  const n = Number(raw);
  return Number.isFinite(n) ? clampPct(n) : null;
}

function clampPct(n) {
  return Math.max(0, Math.min(100, Math.round(n * 10) / 10));
}

function tryReadCcusage(tokenLimit) {
  try {
    const out = execFileSync("ccusage", ["blocks", "--active", "--json"], {
      timeout: 4000,
      stdio: ["ignore", "pipe", "ignore"],
      encoding: "utf8",
    });
    const parsed = JSON.parse(out);
    const block = Array.isArray(parsed.blocks) ? parsed.blocks[0] : parsed;
    if (!block) return null;

    const used = Number(block.totalTokens ?? block.tokens ?? 0);
    const limit = Number(tokenLimit ?? block.tokenLimit ?? 0);
    if (!Number.isFinite(used) || !Number.isFinite(limit) || limit <= 0) {
      return null;
    }

    const remainingPct = clampPct(((limit - used) / limit) * 100);
    return {
      source: "ccusage",
      remainingPct,
      usedTokens: used,
      limitTokens: limit,
      resetIn: block.endTime ?? block.resetAt ?? null,
    };
  } catch {
    return null;
  }
}

export function computeMode(remainingPct, reservePct) {
  if (remainingPct === null || !Number.isFinite(remainingPct)) {
    return "UNKNOWN";
  }
  if (remainingPct <= 0) return "STOP";
  if (remainingPct <= reservePct) return "WRAP_UP";
  return "HARVEST";
}

export function detectQuota({
  config,
  cliRemainingPct,
  cliResetIn,
  cliWeeklyPct,
  cliFiveHourPct,
  cliWeeklyReset,
  cliFiveHourReset,
  cliReservePct,
  cliTestMinutes,
}) {
  const parsedReserve = parsePct(cliReservePct);
  const baseReserve = parsedReserve !== null ? parsedReserve : Number(config.reservePct ?? 10);
  const rawTestMin = cliTestMinutes ?? config.testMinutes;
  const parsedTestMin =
    rawTestMin !== undefined && rawTestMin !== null && rawTestMin !== "" && Number.isFinite(Number(rawTestMin)) && Number(rawTestMin) >= 0
      ? Number(rawTestMin)
      : null;
  const reservePct =
    parsedReserve === null && parsedTestMin !== null && parsedTestMin > 0
      ? Math.max(baseReserve, Math.min(50, Math.round((baseReserve + parsedTestMin * 0.5) * 10) / 10))
      : baseReserve;

  // Dual-window support (matches Antigravity / Claude Code weekly + 5h meters)
  const rawWeekly =
    cliWeeklyPct ?? process.env.QUOTAHARVEST_WEEKLY_PCT ?? config.quota?.weeklyPct;
  const rawFiveHour =
    cliFiveHourPct ?? process.env.QUOTAHARVEST_FIVE_HOUR_PCT ?? config.quota?.fiveHourPct;

  const weeklyPct = parsePct(rawWeekly);
  const fiveHourPct = parsePct(rawFiveHour);
  const invalidWeekly =
    rawWeekly !== undefined && rawWeekly !== null && rawWeekly !== "" && weeklyPct === null;
  const invalidFiveHour =
    rawFiveHour !== undefined && rawFiveHour !== null && rawFiveHour !== "" && fiveHourPct === null;

  if (invalidWeekly || invalidFiveHour) {
    return {
      source: "invalid-input",
      remainingPct: null,
      usablePct: 0,
      reservePct,
      resetIn: cliResetIn ?? null,
      mode: "UNKNOWN",
      hint: "Invalid quota percentage. Pass numeric values between 0 and 100.",
    };
  }

  if (weeklyPct !== null || fiveHourPct !== null) {

    let remainingPct;
    let limitingWindow;
    if (weeklyPct !== null && fiveHourPct !== null) {
      if (weeklyPct < fiveHourPct) {
        remainingPct = weeklyPct;
        limitingWindow = "weekly";
      } else if (fiveHourPct < weeklyPct) {
        remainingPct = fiveHourPct;
        limitingWindow = "5h";
      } else {
        remainingPct = weeklyPct;
        limitingWindow = "both";
      }
    } else if (weeklyPct !== null) {
      remainingPct = weeklyPct;
      limitingWindow = "weekly";
    } else {
      remainingPct = fiveHourPct;
      limitingWindow = "5h";
    }

    const source =
      cliWeeklyPct !== undefined || cliFiveHourPct !== undefined
        ? "cli-dual-window"
        : process.env.QUOTAHARVEST_WEEKLY_PCT || process.env.QUOTAHARVEST_FIVE_HOUR_PCT
          ? "env-dual-window"
          : "config-dual-window";

    return {
      source,
      remainingPct,
      usablePct: clampPct(remainingPct - reservePct),
      reservePct,
      weeklyPct,
      fiveHourPct,
      limitingWindow,
      weeklyResetIn: cliWeeklyReset ?? config.quota?.weeklyResetIn ?? null,
      fiveHourResetIn: cliFiveHourReset ?? config.quota?.fiveHourResetIn ?? null,
      resetIn:
        limitingWindow === "5h"
          ? cliFiveHourReset ?? config.quota?.fiveHourResetIn ?? cliResetIn ?? null
          : cliWeeklyReset ?? config.quota?.weeklyResetIn ?? cliResetIn ?? null,
      mode: computeMode(remainingPct, reservePct),
    };
  }

  if (cliRemainingPct !== undefined && cliRemainingPct !== null) {
    const pct = parsePct(cliRemainingPct);
    if (pct === null) {
      return {
        source: "invalid-input",
        remainingPct: null,
        usablePct: 0,
        reservePct,
        resetIn: cliResetIn ?? null,
        mode: "UNKNOWN",
        hint: `Invalid --remaining-pct value '${cliRemainingPct}'. Pass a number between 0 and 100.`,
      };
    }
    return {
      source: "cli-flag",
      remainingPct: pct,
      usablePct: clampPct(pct - reservePct),
      reservePct,
      resetIn: cliResetIn ?? config.quota?.resetIn ?? null,
      mode: computeMode(pct, reservePct),
    };
  }

  const envPct = process.env.QUOTAHARVEST_REMAINING_PCT;
  if (envPct !== undefined && envPct !== "") {
    const pct = parsePct(envPct);
    if (pct === null) {
      return {
        source: "invalid-input",
        remainingPct: null,
        usablePct: 0,
        reservePct,
        resetIn: null,
        mode: "UNKNOWN",
        hint: `Invalid QUOTAHARVEST_REMAINING_PCT value '${envPct}'.`,
      };
    }
    return {
      source: "env",
      remainingPct: pct,
      usablePct: clampPct(pct - reservePct),
      reservePct,
      resetIn: process.env.QUOTAHARVEST_RESET_IN ?? config.quota?.resetIn ?? null,
      mode: computeMode(pct, reservePct),
    };
  }

  if (config.quota?.source === "auto" || config.quota?.source === "ccusage") {
    const cc = tryReadCcusage(config.quota?.tokenLimitPerBlock);
    if (cc) {
      return {
        ...cc,
        usablePct: clampPct(cc.remainingPct - reservePct),
        reservePct,
        mode: computeMode(cc.remainingPct, reservePct),
      };
    }
  }

  if (
    typeof config.quota?.remainingPct === "number" &&
    Number.isFinite(config.quota.remainingPct)
  ) {
    const pct = clampPct(config.quota.remainingPct);
    return {
      source: "config",
      remainingPct: pct,
      usablePct: clampPct(pct - reservePct),
      reservePct,
      resetIn: cliResetIn ?? config.quota?.resetIn ?? null,
      mode: computeMode(pct, reservePct),
    };
  }

  return {
    source: "manual-required",
    remainingPct: null,
    usablePct: 0,
    reservePct,
    resetIn: cliResetIn ?? null,
    mode: "UNKNOWN",
    hint: "Pass --remaining-pct <0-100>, set QUOTAHARVEST_REMAINING_PCT, or install ccusage for Claude/Codex block logs.",
  };
}
