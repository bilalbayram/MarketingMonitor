import { describe, expect, it } from "bun:test";
import { buildProcessEnv, resolveHomeDir } from "./runtime";

describe("runtime env helpers", () => {
  it("prefers HOME from the process env when available", () => {
    expect(resolveHomeDir(" /Users/env-home ", "/Users/system-home")).toBe("/Users/env-home");
  });

  it("falls back to the system home directory when HOME is missing", () => {
    expect(resolveHomeDir("", "/Users/system-home")).toBe("/Users/system-home");
  });

  it("injects a resolved HOME into spawned process env", () => {
    expect(
      buildProcessEnv(
        {
          PATH: "/usr/bin:/bin",
          HOME: undefined,
          EMPTY: undefined,
        },
        "/Users/system-home"
      )
    ).toEqual({
      PATH: "/usr/bin:/bin",
      HOME: "/Users/system-home",
    });
  });
});
