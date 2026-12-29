import { execFileSync } from "node:child_process";

export function slugify(text) {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 42) || "task"
  );
}

export function isGitRepo(cwd = process.cwd()) {
  try {
    execFileSync("git", ["rev-parse", "--is-inside-work-tree"], {
      cwd,
      stdio: ["ignore", "pipe", "ignore"],
    });
    return true;
  } catch {
    return false;
  }
}

export function currentBranch(cwd = process.cwd()) {
  try {
    return execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], {
      cwd,
      stdio: ["ignore", "pipe", "ignore"],
      encoding: "utf8",
    }).trim();
  } catch {
    return null;
  }
}

export function createSandboxBranch(
  slug,
  prefix = "harvest/",
  cwd = process.cwd(),
  { worktree = false } = {}
) {
  if (!isGitRepo(cwd)) {
    return {
      ok: false,
      reason: "Not a git repository. Initialize git first (`git init`) to use isolated harvest branches.",
    };
  }
  const safeSlug = slugify(slug);
  const branch = `${prefix}${safeSlug}`;
  try {
    if (worktree) {
      const wtPath = `${cwd}/.quotaharvest/worktrees/${safeSlug}`;
      execFileSync("git", ["worktree", "add", "-B", branch, wtPath], {
        cwd,
        stdio: ["ignore", "pipe", "pipe"],
      });
      return { ok: true, branch, worktreePath: wtPath };
    }
    execFileSync("git", ["checkout", "-B", branch], {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { ok: true, branch };
  } catch (err) {
    return {
      ok: false,
      branch,
      reason: err instanceof Error ? err.message : "Failed to create branch",
    };
  }
}

function branchExists(name, cwd) {
  try {
    execFileSync("git", ["show-ref", "--verify", "--quiet", `refs/heads/${name}`], { cwd });
    return true;
  } catch {
    return false;
  }
}

export function resolveFallbackBranch(preferred, cwd = process.cwd()) {
  if (preferred && branchExists(preferred, cwd)) return preferred;
  if (branchExists("main", cwd)) return "main";
  if (branchExists("master", cwd)) return "master";
  return preferred || "main";
}

export function discardSandboxBranch({
  branch,
  fallbackBranch,
  prefix = "harvest/",
  cleanUntracked = false,
  cwd = process.cwd(),
}) {
  if (!isGitRepo(cwd)) {
    return { ok: false, reason: "Not a git repository." };
  }
  const target = branch || currentBranch(cwd);
  if (!target || !target.startsWith(prefix)) {
    return {
      ok: false,
      reason: `Refusing to delete non-sandbox branch '${target ?? "unknown"}' (must start with '${prefix}').`,
    };
  }
  const dest = resolveFallbackBranch(fallbackBranch, cwd);
  try {
    execFileSync("git", ["checkout", "--", "."], { cwd, stdio: ["ignore", "pipe", "ignore"] });
    if (cleanUntracked) {
      execFileSync("git", ["clean", "-fd"], { cwd, stdio: ["ignore", "pipe", "ignore"] });
    }
    execFileSync("git", ["checkout", dest], { cwd, stdio: ["ignore", "pipe", "pipe"] });
    execFileSync("git", ["branch", "-D", target], { cwd, stdio: ["ignore", "pipe", "pipe"] });
    return { ok: true, deleted: target, returnedTo: dest };
  } catch (err) {
    return {
      ok: false,
      deleted: target,
      reason: err instanceof Error ? err.message : "Failed to discard branch",
    };
  }
}

export function isWorkingTreeClean(cwd = process.cwd()) {
  if (!isGitRepo(cwd)) return null;
  try {
    const out = execFileSync("git", ["status", "--porcelain"], {
      cwd,
      stdio: ["ignore", "pipe", "ignore"],
      encoding: "utf8",
    }).trim();
    return out.length === 0;
  } catch {
    return null;
  }
}

export function validateRepoHealth(cwd = process.cwd()) {
  const gitRepo = isGitRepo(cwd);
  if (!gitRepo) {
    return {
      gitRepo: false,
      branch: null,
      onProtectedBranch: false,
      workingTreeClean: null,
      dirtyCount: 0,
    };
  }
  const branch = currentBranch(cwd);
  const onProtectedBranch = branch === "main" || branch === "master";
  let dirtyCount = 0;
  try {
    const out = execFileSync("git", ["status", "--porcelain"], {
      cwd,
      stdio: ["ignore", "pipe", "ignore"],
      encoding: "utf8",
    }).trim();
    dirtyCount = out.length === 0 ? 0 : out.split(/\r?\n/).length;
  } catch {
    dirtyCount = 0;
  }
  return {
    gitRepo: true,
    branch,
    onProtectedBranch,
    workingTreeClean: dirtyCount === 0,
    dirtyCount,
  };
}
