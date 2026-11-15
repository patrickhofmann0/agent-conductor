# 0016. Spec workflow with interactive interviews

- Status: accepted
- Date: 2026-11-15
- Plan references: D26

## Context

The product owner phase produced requirements from an issue or free text without a
dialog (D26). Requirements and technical decisions were often incomplete, and the
planner had to guess. "PO dialog" was a backlog item.

## Decision

- Replace the product owner phase by two interactive interviews, run locally only:
  PO interview (`requirements.md`) and tech spec interview (`tech-spec.md`).
- Both use the `grilling` skill by Matt Pocock (MIT), vendored with attribution. The
  prompt names `grilling` explicitly because a skill naming another skill does not
  reliably load it.
- Artifacts live in `spec/<name>/` on the branch `spec/<name>` and stay in the pull
  request as documentation.
- `conductor spec` runs the PO interview only. `conductor run` derives the start phase
  from existing files: nothing, only requirements, or both (then planner onwards).
- In CI missing files end the run with `needs_human`; CI never runs interviews.
- The human can add topics at any time and must confirm the end. The framework checks
  that the file exists and matches its schema; nothing is committed before confirmation.
- Cost and time limits apply, there is no question limit.
- `conductor run` without `--spec` always asks which open `spec/*` branch (local or
  remote) or paused run to continue, or whether to start a new spec. In CI the name is required.

## Consequences

- Needs an input port for free text dialog and multi-turn OpenCode sessions.
- Weak models may skip the confirmation; the prompt forbids writing before it.
- The vendored skill must be kept up to date.
- Extends ADR 0005: gates remain, but the first two phases are dialogs, not gates.

## Alternatives considered

- Load the skill at runtime from GitHub – unstable, license and availability risk.
- Interviews in CI via PR comments – asynchronous answers lose the interview quality.
- Keep the old PO phase as fallback – two ways to do the same job.
