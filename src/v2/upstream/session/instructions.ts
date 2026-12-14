export * as SessionInstructions from "./instructions.js"

// Shim: upstream `session/instructions.ts` injects discovered AGENTS.md files
// as synthetic session messages through Bus/SessionStore. That machinery is out
// of scope for this plugin, so `discover` is a no-op.
import { Context, Effect } from "effect"
import type { FileAccess } from "../file-access.js"
import type { Environment } from "../environment/index.js"

export interface Interface {
  readonly discover: (input: {
    readonly sessionID: string
    readonly target: FileAccess.Target
    readonly workingDirectory: { readonly absolute: string; readonly environment: Environment.Interface }
    readonly isDirectory: boolean
    readonly names: ReadonlyArray<string>
  }) => Effect.Effect<void>
}

export class Service extends Context.Service<Service, Interface>()("@opencode/SessionInstructions") {}
