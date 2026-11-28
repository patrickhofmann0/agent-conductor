import { join } from "node:path";
import { Writable } from "node:stream";

import { createShellCheckRunner } from "../adapters/checks/shell-check-runner.js";
import { createGitVcs, type GitVcs } from "../adapters/git/git-vcs.js";
import {
  createOpencodeRunner,
  createOpencodeClient,
} from "../adapters/opencode/runner.js";
import {
  reservePort,
  startOpencodeServer,
  type OpencodeServer,
} from "../adapters/opencode/server.js";
import { createDockerSandbox } from "../adapters/sandbox/docker-sandbox.js";
import { createFileRunStore } from "../adapters/store/file-run-store.js";
import { defaultEditor, editText } from "../adapters/terminal/editor.js";
import { createTerminalReporter } from "../adapters/terminal/reporter.js";
import { createTerminalGate } from "../adapters/terminal/terminal-gate.js";
import { createForgeGateHandler } from "../core/forge/forge-gate.js";
import { createForgePublisher } from "../core/forge/forge-publisher.js";
import { renderDockerfile } from "../core/sandbox/dockerfile.js";

import type { CliIo } from "./cli.types.js";
import type { EngineContext } from "../core/pipeline/engine.types.js";
import type { AgentRunner } from "../core/ports/agent-runner.types.js";
import type { Forge } from "../core/ports/forge.types.js";
import type { GateHandler } from "../core/ports/gate-handler.types.js";
import type { Publisher } from "../core/ports/publisher.types.js";
import type { Sandbox } from "../core/ports/sandbox.types.js";
import type { Config } from "../core/schemas/config.js";

interface AgentRuntime {
  readonly agents: AgentRunner;
  close(): Promise<void>;
}

/** Starts whatever runs the agents for the repository in `directory`, inside `sandbox` if set. */
export type OpenAgents = (
  directory: string,
  sandbox: Sandbox | null,
) => Promise<AgentRuntime>;

const SERVER_STARTUP_TIMEOUT_MS = 60_000;
/** Image user for the host root user, which must not own the sandbox user. */
const DEFAULT_OWNER = 1000;

async function startServer(
  directory: string,
  sandbox: Sandbox | null,
): Promise<OpencodeServer> {
  if (sandbox === null) {
    return startOpencodeServer({
      directory,
      startupTimeoutMs: SERVER_STARTUP_TIMEOUT_MS,
    });
  }
  await sandbox.prepare();
  const port = await reservePort();
  return startOpencodeServer({
    directory,
    startupTimeoutMs: SERVER_STARTUP_TIMEOUT_MS,
    command: sandbox.serveCommand({ directory, port }),
    publicUrl: `http://127.0.0.1:${String(port)}`,
  });
}

/** A private OpenCode server for this run (ADR 0012), optionally inside a sandbox. */
export const openOpencode: OpenAgents = async (directory, sandbox) => {
  const server = await startServer(directory, sandbox);
  const client = createOpencodeClient(server);
  return {
    agents: createOpencodeRunner({ client, directory }),
    close: () => server.stop(),
  };
};

/** Owner of the project files, so files the sandbox writes keep the host owner. */
function hostOwner(): { uid: number; gid: number } {
  const uid = process.getuid?.() ?? DEFAULT_OWNER;
  const gid = process.getgid?.() ?? DEFAULT_OWNER;
  return { uid: uid === 0 ? DEFAULT_OWNER : uid, gid };
}

/** The sandbox for the agents, or null when `sandbox.enabled` is false. */
export function createSandbox(settings: Config["sandbox"]): Sandbox | null {
  if (!settings.enabled) return null;
  const owner = hostOwner();
  return createDockerSandbox({
    dockerfile: renderDockerfile({
      apt: settings.apt,
      npm: settings.npm,
      ...owner,
    }),
    ...owner,
  });
}

/** `$XDG_DATA_HOME/agent-conductor/runs`, by default under `~/.local/share`. */
export function archiveDirectory(env: CliIo["env"]): string {
  const dataHome =
    env["XDG_DATA_HOME"] ?? join(env["HOME"] ?? ".", ".local", "share");
  return join(dataHome, "agent-conductor", "runs");
}

function stderrStream(io: CliIo): Writable {
  return new Writable({
    write: (chunk: Buffer, _encoding, done) => {
      io.stderr(chunk.toString());
      done();
    },
  });
}

export interface EngineSetup {
  readonly io: CliIo;
  readonly config: Config;
  readonly openAgents: OpenAgents;
  /** Publishes to pull requests when set; local branch only otherwise. */
  readonly forge?: Forge | null;
  /** Gates on pull request reviews instead of the terminal. */
  readonly forgeGates?: boolean;
}

const NO_PUBLISHER: Publisher = { publish: () => Promise.resolve() };

function forgeAdapters(
  setup: EngineSetup,
  vcs: GitVcs,
  terminal: GateHandler,
): { publisher: Publisher; gates: GateHandler } {
  const { forge, config } = setup;
  if (forge === undefined || forge === null) {
    return { publisher: NO_PUBLISHER, gates: terminal };
  }
  const labels = config.github.labels;
  return {
    publisher: createForgePublisher({
      forge,
      push: () => vcs.push("origin"),
      baseBranch: config.git.baseBranch,
      needsHumanLabel: labels.needsHuman,
    }),
    gates:
      setup.forgeGates === true
        ? createForgeGateHandler({ forge, approvedLabel: labels.approved })
        : terminal,
  };
}

/** Wires the local adapters into the engine, runs `use` and cleans up. */
export async function withEngine<T>(
  setup: EngineSetup,
  use: (ctx: EngineContext, vcs: GitVcs) => Promise<T>,
): Promise<T> {
  const { io, config } = setup;
  const vcs = createGitVcs(io.cwd);
  const terminal = createTerminalGate({
    input: io.stdin,
    output: stderrStream(io),
    edit: (template) => editText({ command: defaultEditor(io.env), template }),
  });
  const { publisher, gates } = forgeAdapters(setup, vcs, terminal);
  const runtime = await setup.openAgents(io.cwd, createSandbox(config.sandbox));
  try {
    const deps = {
      agents: runtime.agents,
      vcs,
      checks: createShellCheckRunner({ cwd: io.cwd }),
      gates,
      store: createFileRunStore({
        repository: io.cwd,
        archiveDirectory: archiveDirectory(io.env),
      }),
      publisher,
      clock: { now: () => Date.now() },
      reporter: createTerminalReporter(io.stderr),
    };
    return await use({ deps, config }, vcs);
  } finally {
    terminal.close();
    await runtime.close();
  }
}
