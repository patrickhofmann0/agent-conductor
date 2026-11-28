import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createDockerSandbox, imageTag } from "./docker-sandbox.js";

describe("imageTag", () => {
  it("is stable for the same Dockerfile and differs when it changes", () => {
    expect(imageTag("FROM node:22")).toBe(imageTag("FROM node:22"));
    expect(imageTag("FROM node:22")).not.toBe(imageTag("FROM node:24"));
  });
});

describe("createDockerSandbox serveCommand", () => {
  let project: string;

  beforeEach(() => {
    project = mkdtempSync(join(tmpdir(), "sandbox-"));
  });

  afterEach(() => {
    rmSync(project, { recursive: true, force: true });
  });

  function serve(): readonly string[] {
    const sandbox = createDockerSandbox({
      dockerfile: "FROM node:22",
      uid: 1000,
      gid: 1000,
    });
    return sandbox.serveCommand({ directory: project, port: 4555 });
  }

  it("publishes the server only on loopback and passes the password by name", () => {
    const command = serve();

    expect(command).toContain("127.0.0.1:4555:4555");
    expect(command).toContain("--env");
    expect(command).toContain("OPENCODE_SERVER_PASSWORD");
    expect(command.join(" ")).not.toMatch(/OPENCODE_SERVER_PASSWORD=/);
  });

  it("does not mount node_modules when the project has none", () => {
    expect(serve().join(" ")).not.toContain("/node_modules:");
  });

  it("mounts node_modules read-only when the project has it", () => {
    mkdirSync(join(project, "node_modules"));

    expect(serve()).toContain(
      `${project}/node_modules:${project}/node_modules:ro`,
    );
  });
});
