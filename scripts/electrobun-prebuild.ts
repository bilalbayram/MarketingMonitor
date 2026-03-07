import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";

// ── CSS Concatenation (runs for all builds) ─────────────
const cssDir = join(import.meta.dir, "../src/mainview/css");
const outFile = join(import.meta.dir, "../src/mainview/index.css");

const cssFiles = readdirSync(cssDir)
  .filter((f) => f.endsWith(".css"))
  .sort(); // Numeric prefixes ensure correct order

const combined = cssFiles
  .map((f) => readFileSync(join(cssDir, f), "utf-8"))
  .join("\n");

const previous = existsSync(outFile) ? readFileSync(outFile, "utf-8") : null;
if (previous !== combined) {
  writeFileSync(outFile, combined);
  console.log(`[prebuild] Concatenated ${cssFiles.length} CSS files → index.css`);
} else {
  console.log(`[prebuild] CSS unchanged (${cssFiles.length} files)`);
}

const buildEnv = process.env.ELECTROBUN_BUILD_ENV || "dev";
const platformName =
  process.platform === "darwin"
    ? "macos"
    : process.platform === "win32"
      ? "windows"
      : process.platform;

mkdirSync(join(import.meta.dir, "../build", `${buildEnv}-${platformName}-${process.arch}`), {
  recursive: true,
});

// ── Codesigning check (stable builds only) ──────────────
if (buildEnv !== "stable") {
  process.exit(0);
}

const requiredVars = [
  "ELECTROBUN_DEVELOPER_ID",
  "ELECTROBUN_APPLEID",
  "ELECTROBUN_APPLEIDPASS",
  "ELECTROBUN_TEAMID",
];

const missing = requiredVars.filter((name) => !process.env[name]?.trim());

if (missing.length > 0) {
  console.error(
    `Stable Electrobun releases must be codesigned and notarized. Missing env vars: ${missing.join(", ")}`
  );
  process.exit(1);
}
