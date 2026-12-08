import { existsSync, globSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

/**
 * A helper exported by a "use client" file cannot be called in a server component: the page
 * crashes when it is opened, while the type check, the build and the component's own test pass.
 * Server files may import components (PascalCase) and types from such a file, nothing else.
 */
const ROOT = path.resolve(import.meta.dirname, "..");
const CLIENT = /^\s*(?:\/\*[\s\S]*?\*\/\s*|\/\/.*\n\s*)*["']use client["']/;
/** Passed on as a prop to a client component, never called on the server. */
const PASSED_ON = new Set(["trackMarketingConversion"]);

it("server files call no helper of a client file", () => {
  const files = globSync(["app/**/*.{ts,tsx}", "modules/**/*.{ts,tsx}"], { cwd: ROOT }).filter((f) => !f.includes(".test."));
  const source = new Map(files.map((f) => [path.resolve(ROOT, f), readFileSync(path.resolve(ROOT, f), "utf8")]));
  const bad: string[] = [];
  for (const [file, text] of source) {
    if (CLIENT.test(text)) continue;
    for (const [, names, from] of text.matchAll(/import \{([^}]*)\} from "((?:\.|@\/)[^"]*)"/g)) {
      const base = from!.startsWith("@/") ? path.resolve(ROOT, from!.slice(2)) : path.resolve(path.dirname(file), from!);
      const target = [".tsx", ".ts"].map((ext) => base + ext).find((p) => existsSync(p));
      if (!target || !CLIENT.test(source.get(target) ?? "")) continue;
      for (const name of names!.split(",").map((n) => n.trim())) {
        if (/^[a-z]/.test(name) && !name.startsWith("type ") && !PASSED_ON.has(name)) bad.push(`${path.relative(ROOT, file)}: ${name}`);
      }
    }
  }
  expect(bad).toEqual([]);
});
