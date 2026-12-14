// Shim: upstream `tool/runtime.ts` carries tool-definition normalization,
// Code Mode catalog wiring and schema conversion. The vendored edit tool only
// reaches `toolFailure`; the rest belongs to the host's tool registry.
import { ToolFailure } from "@opencode/ai/effect"

/** For `Effect.mapError`: keep a `ToolFailure` as is, wrap anything else with `message`. */
export const toolFailure = (message: string) => (error: unknown) =>
  error instanceof ToolFailure ? error : new ToolFailure({ message, error })
