import fs from "node:fs";
import path from "node:path";

export const DEFAULT_CONFIG = {
  version: 1,
  reservePct: 10,
  maxFailures: 3,
  branchPrefix: "harvest/",
  backlogFiles: ["TODO.md", "IDEAS.md"],
  reportFile: "HARVEST.md",
  costEstimates: {
    S: 5,
    M: 12,
    L: 25,
  },
  quota: {
    source: "auto",
    remainingPct: null,
    resetIn: null,
    tokenLimitPerBlock: null,
  },
  safety: {
    allowPush: false,
    allowDeploy: false,
    allowSpend: false,
    isolatedBranchRequired: true,
  },
};

export function getStateDir(cwd = process.cwd()) {
  return path.join(cwd, ".quotaharvest");
}

export function getConfigPath(cwd = process.cwd()) {
  return path.join(getStateDir(cwd), "config.json");
}

export function getLedgerPath(cwd = process.cwd()) {
  return path.join(getStateDir(cwd), "ledger.json");
}

export function loadConfig(cwd = process.cwd()) {
  const cfgPath = getConfigPath(cwd);
  if (!fs.existsSync(cfgPath)) {
    return structuredClone(DEFAULT_CONFIG);
  }
  const user = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
  return {
    ...DEFAULT_CONFIG,
    ...user,
    costEstimates: { ...DEFAULT_CONFIG.costEstimates, ...(user.costEstimates ?? {}) },
    quota: { ...DEFAULT_CONFIG.quota, ...(user.quota ?? {}) },
    safety: { ...DEFAULT_CONFIG.safety, ...(user.safety ?? {}) },
  };
}

export function saveConfig(config, cwd = process.cwd()) {
  const dir = getStateDir(cwd);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(getConfigPath(cwd), JSON.stringify(config, null, 2) + "\n", "utf8");
}

export function loadLedger(cwd = process.cwd()) {
  const p = getLedgerPath(cwd);
  if (!fs.existsSync(p)) {
    return { entries: [], createdAt: new Date().toISOString() };
  }
  return JSON.parse(fs.readFileSync(p, "utf8"));
}

export function saveLedger(ledger, cwd = process.cwd()) {
  const dir = getStateDir(cwd);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(getLedgerPath(cwd), JSON.stringify(ledger, null, 2) + "\n", "utf8");
}
