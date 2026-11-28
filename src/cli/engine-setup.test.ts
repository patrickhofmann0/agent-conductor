import { describe, expect, it } from "vitest";

import { archiveDirectory, createSandbox } from "./engine-setup.js";
import { configSchema } from "../core/schemas/config.js";

describe("createSandbox", () => {
  it("returns no sandbox when sandbox.enabled is false", () => {
    const settings = configSchema.parse({
      sandbox: { enabled: false },
    }).sandbox;

    expect(createSandbox(settings)).toBeNull();
  });

  it("returns a sandbox by default", () => {
    const settings = configSchema.parse({}).sandbox;

    expect(createSandbox(settings)).not.toBeNull();
  });
});

describe("archiveDirectory", () => {
  it("prefers XDG_DATA_HOME", () => {
    expect(archiveDirectory({ XDG_DATA_HOME: "/data", HOME: "/home/a" })).toBe(
      "/data/agent-conductor/runs",
    );
  });

  it("falls back to ~/.local/share", () => {
    expect(archiveDirectory({ HOME: "/home/a" })).toBe(
      "/home/a/.local/share/agent-conductor/runs",
    );
  });

  it("uses the current directory without HOME", () => {
    expect(archiveDirectory({})).toBe(".local/share/agent-conductor/runs");
  });
});
