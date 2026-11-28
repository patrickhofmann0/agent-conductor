import { describe, expect, it } from "vitest";

import {
  BUN_VERSION,
  OPENCODE_VERSION,
  renderDockerfile,
} from "./dockerfile.js";

describe("renderDockerfile", () => {
  it("installs the requested apt and npm packages with pinned tool versions", () => {
    const dockerfile = renderDockerfile({
      apt: ["make", "python3"],
      npm: ["typescript@5.6.2"],
      uid: 1001,
      gid: 1002,
    });

    expect(dockerfile).toContain("make python3");
    expect(dockerfile).toContain("typescript@5.6.2");
    expect(dockerfile).toContain(`bun@${BUN_VERSION}`);
    expect(dockerfile).toContain(`@opencode/cli@${OPENCODE_VERSION}`);
  });

  it("maps the node user to the host uid and gid", () => {
    const dockerfile = renderDockerfile({
      apt: [],
      npm: [],
      uid: 1001,
      gid: 1002,
    });

    expect(dockerfile).toContain("groupmod -o -g 1002 node");
    expect(dockerfile).toContain("usermod -o -u 1001 -g 1002 node");
  });
});
