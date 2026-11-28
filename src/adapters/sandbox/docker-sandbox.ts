import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

import type { Sandbox } from "../../core/ports/sandbox.types.js";

export interface DockerSandboxOptions {
  /** Rendered Dockerfile of the sandbox image (core/sandbox). */
  readonly dockerfile: string;
  readonly uid: number;
  readonly gid: number;
}

/** Named volumes keep the OpenCode and GitHub CLI logins across runs. */
const LOGIN_VOLUMES: readonly string[] = [
  "conductor-opencode-data:/home/node/.local/share/opencode",
  "conductor-opencode-config:/home/node/.config/opencode",
  "conductor-opencode-state:/home/node/.local/state/opencode",
  "conductor-gh-config:/home/node/.config/gh",
];

/** Image tag derived from the Dockerfile, so a changed config builds a new image. */
export function imageTag(dockerfile: string): string {
  const digest = createHash("sha256").update(dockerfile).digest("hex");
  return `conductor-sandbox:${digest.slice(0, 16)}`;
}

function docker(args: readonly string[], stdin?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn("docker", args, { stdio: "pipe" });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.once("error", (error) => {
      reject(new Error(`docker is not available: ${error.message}`));
    });
    child.once("close", (code) => {
      if (code === 0) resolve(stdout);
      else
        reject(new Error(stderr.trim() || `docker ${args.join(" ")} failed`));
    });
    child.stdin.end(stdin ?? "");
  });
}

async function ensureImage(tag: string, dockerfile: string): Promise<void> {
  await docker(["info", "--format", "{{.ServerVersion}}"]).catch(
    (error: unknown) => {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(
        `The sandbox needs a running Docker daemon. ${reason}. Set sandbox.enabled: false to run without it.`,
      );
    },
  );
  const existing = await docker(["image", "ls", "--quiet", tag]);
  if (existing.trim() !== "") return;
  await docker(["build", "--quiet", "--tag", tag, "-"], dockerfile);
}

function volumeArgs(directory: string): string[] {
  // node_modules is read-only: the agent can read dependencies but not change them.
  const nodeModules = join(directory, "node_modules");
  const readOnly = existsSync(nodeModules)
    ? ["--volume", `${nodeModules}:${nodeModules}:ro`]
    : [];
  return [
    "--volume",
    `${directory}:${directory}`,
    ...readOnly,
    ...LOGIN_VOLUMES.flatMap((volume) => ["--volume", volume]),
  ];
}

/** Docker sandbox: the project is mounted read-write, node_modules read-only. */
export function createDockerSandbox(options: DockerSandboxOptions): Sandbox {
  const tag = imageTag(options.dockerfile);
  return {
    prepare: () => ensureImage(tag, options.dockerfile),
    serveCommand: ({ directory, port }) => [
      "docker",
      "run",
      "--rm",
      "--init",
      "--read-only",
      "--cap-drop",
      "ALL",
      "--security-opt",
      "no-new-privileges:true",
      "--pids-limit",
      "512",
      "--memory",
      "4g",
      "--tmpfs",
      "/tmp:mode=1777",
      "--tmpfs",
      `/home/node:uid=${String(options.uid)},gid=${String(options.gid)},mode=0755`,
      "--workdir",
      directory,
      ...volumeArgs(directory),
      "--publish",
      `127.0.0.1:${String(port)}:${String(port)}`,
      "--env",
      "OPENCODE_SERVER_PASSWORD",
      tag,
      "opencode",
      "serve",
      "--hostname",
      "0.0.0.0",
      "--port",
      String(port),
    ],
  };
}
