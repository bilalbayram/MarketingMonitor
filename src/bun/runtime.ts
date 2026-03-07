import { homedir } from "os";

export function resolveHomeDir(
  envHome: string | null | undefined = Bun.env["HOME"] || process.env["HOME"],
  systemHome: string | null | undefined = homedir()
): string {
  const normalizedEnvHome = envHome?.trim();
  if (normalizedEnvHome) return normalizedEnvHome;

  const normalizedSystemHome = systemHome?.trim();
  return normalizedSystemHome || "";
}

export function getHomeDir(): string {
  return resolveHomeDir();
}

export function buildProcessEnv(
  baseEnv: NodeJS.ProcessEnv = process.env,
  resolvedHome: string = getHomeDir()
): Record<string, string> {
  const env: Record<string, string> = {};

  for (const [key, value] of Object.entries(baseEnv)) {
    if (typeof value === "string") {
      env[key] = value;
    }
  }

  if (resolvedHome) {
    env["HOME"] = resolvedHome;
  }

  return env;
}
