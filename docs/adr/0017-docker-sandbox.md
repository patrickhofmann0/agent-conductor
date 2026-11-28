# 0017. Docker sandbox for the OpenCode server

- Status: accepted
- Date: 2026-11-26

## Context

OpenCode runs shell commands and edits files on behalf of an LLM. Without isolation it
can reach anything the user can reach on the host. Users need a way to confine the agent
without configuring each tool they want it to use.

## Decision

- The `Sandbox` port (`src/core/ports/sandbox.types.ts`) provides `prepare()` and
  `serveCommand()`. The Docker adapter (`src/adapters/sandbox/docker-sandbox.ts`)
  implements it. Only the `opencode serve` process runs in the container; conductor's git
  and `gh` steps stay on the host.
- The sandbox is a conductor feature, enabled by default via `sandbox.enabled` in
  `conductor.yaml`. Users set `sandbox.enabled: false` to run without Docker.
- Tools are not configured one by one. `sandbox.apt` and `sandbox.npm` lists are rendered
  into a Dockerfile (`src/core/sandbox/dockerfile.ts`). conductor builds the image on demand
  and tags it with a hash of the Dockerfile.
- Container hardening: read-only root filesystem, all capabilities dropped,
  `no-new-privileges`, PID and memory limits. The project is bind-mounted at the same
  absolute path, so OpenCode paths match the host. `node_modules` is mounted read-only.
  The server is published only on `127.0.0.1`, on a port reserved beforehand.
- The password is passed by name (`--env OPENCODE_SERVER_PASSWORD`), so it does not appear
  in the process arguments.

## Consequences

- Running a run requires a Docker daemon unless `sandbox.enabled` is `false`.
- The container has network access, which the LLM API needs. Only the project directory is
  writable from the host side.
- The image runs as the host uid and gid, so files written by the agent keep the owner.
- Git credentials and GitHub tokens are not available inside the container. Only the
  OpenCode and `gh` login volumes are mounted.
