import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

function collectFiles(dir: string, out: string[]): void {
  for (const name of readdirSync(dir).sort()) {
    const full = path.join(dir, name);
    const stat = statSync(full);
    if (stat.isDirectory()) collectFiles(full, out);
    else if (name.endsWith(".md") || name.endsWith(".ts")) out.push(full);
  }
}

/** Hash of versioned prompts and the model routes table. */
export function promptRouteFingerprint(repoRoot: string): string {
  const files = [
    path.join(repoRoot, "src/ai/routes.config.ts"),
    ...(() => {
      const found: string[] = [];
      collectFiles(path.join(repoRoot, "src/ai/prompts"), found);
      return found.filter((file) => file.endsWith(".md"));
    })(),
  ].sort();
  const hash = createHash("sha256");
  for (const file of files) {
    const relative = path.relative(repoRoot, file).split(path.sep).join("/");
    hash.update(relative);
    hash.update("\n");
    hash.update(readFileSync(file));
    hash.update("\n");
  }
  return hash.digest("hex");
}
