export * as Formatter from "./formatter.js"

// Shim: upstream `Formatter` runs configured formatters through AppProcess.
// No formatter integration exists here, so `file` always reports "not run"
// and the edit tool takes its read-back path unchanged.
import { Context, Effect } from "effect"
import type { FileAccess } from "./file-access.js"

export interface Interface {
  readonly file: (target: FileAccess.Target) => Effect.Effect<boolean>
}

export class Service extends Context.Service<Service, Interface>()("@opencode/v2/Formatter") {}
