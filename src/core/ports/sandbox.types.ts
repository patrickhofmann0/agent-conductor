/** Runs the agents' OpenCode server inside an isolated environment. */
export interface Sandbox {
  /** Makes sure the sandbox image exists and the runtime is usable. */
  prepare(): Promise<void>;
  /** Command that runs `opencode serve` for `directory`, listening on `port` in the sandbox. */
  serveCommand(options: {
    readonly directory: string;
    readonly port: number;
  }): readonly string[];
}
