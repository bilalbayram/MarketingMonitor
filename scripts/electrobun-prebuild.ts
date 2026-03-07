const buildEnv = process.env.ELECTROBUN_BUILD_ENV || "dev";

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
