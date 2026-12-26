import fs from "node:fs";
import path from "node:path";

const IGNORE_DIRS = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  ".next",
  "target",
  ".quotaharvest",
  "coverage",
]);

const CODE_EXT = new Set([".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx", ".py", ".rs", ".go"]);

function walk(dir, results = [], maxFiles = 200) {
  if (results.length >= maxFiles) return results;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return results;
  }
  for (const ent of entries) {
    if (results.length >= maxFiles) break;
    if (IGNORE_DIRS.has(ent.name)) continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      walk(full, results, maxFiles);
    } else if (ent.isFile() && CODE_EXT.has(path.extname(ent.name))) {
      results.push(full);
    }
  }
  return results;
}

export function scoutRepo(cwd = process.cwd(), limit = 8) {
  const files = walk(cwd);
  const suggestions = [];
  const allBaseNames = new Set(files.map((f) => path.basename(f)));

  for (const full of files) {
    const rel = path.relative(cwd, full);
    let content;
    try {
      content = fs.readFileSync(full, "utf8");
    } catch {
      continue;
    }
    const lines = content.split(/\r?\n/);

    // 1. Real TODO/FIXME comments
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/\b(TODO|FIXME|HACK)\b[:\s-]*(.{0,80})/);
      if (m) {
        suggestions.push({
          type: "todo",
          file: rel,
          line: i + 1,
          size: "S",
          value: m[1] === "FIXME" ? 5 : 3,
          title: `Resolve ${m[1]} in ${rel}:${i + 1}${m[2] ? ` (${m[2].trim()})` : ""}`,
        });
        break;
      }
    }

    // 2. Non-test source files missing an obvious matching test file
    const ext = path.extname(full);
    const stem = path.basename(full, ext);
    const isTest = /\.(test|spec)\./.test(full) || rel.includes("test/") || rel.includes("__tests__/");
    if (!isTest && stem !== "index" && lines.length >= 25) {
      const hasTest =
        allBaseNames.has(`${stem}.test${ext}`) ||
        allBaseNames.has(`${stem}.spec${ext}`) ||
        allBaseNames.has(`test_${stem}${ext}`);
      if (!hasTest) {
        suggestions.push({
          type: "missing-test",
          file: rel,
          size: "S",
          value: 4,
          title: `Add unit tests for ${rel}`,
        });
      }
    }

    // 3. Oversized files worth splitting
    if (lines.length >= 400 && !isTest) {
      suggestions.push({
        type: "large-file",
        file: rel,
        size: "M",
        value: 3,
        title: `Split large module ${rel} (${lines.length} lines) into smaller helpers`,
      });
    }
  }

  suggestions.sort((a, b) => b.value - a.value);
  return suggestions.slice(0, limit);
}

export function dedupeSuggestions(suggestions, existingMarkdown = "") {
  const lower = existingMarkdown.toLowerCase();
  return suggestions.filter((s) => !lower.includes(s.title.toLowerCase()));
}

export function formatScoutMarkdown(suggestions) {
  return suggestions
    .map((s) => `- [ ] ${s.title} [size:${s.size}] [value:${s.value}]`)
    .join("\n");
}
