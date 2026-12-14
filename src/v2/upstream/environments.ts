export * as Environments from "./environments.js"

// Shim: upstream `environments.ts` is a registry of the host, paired machines
// and workspace sandboxes. This plugin acts on exactly one environment (the
// location's local one), which the bridge supplies.
import { Context, Effect } from "effect"
import type { Availability } from "@opencode/schema/environment"
import type { Environment } from "./environment/index.js"

export interface Interface {
  readonly get: (id: Environment.ID) => Effect.Effect<Environment.Interface>
  readonly lookup: (id: Environment.ID) => Effect.Effect<Environment.Interface, unknown>
  readonly has: (id: Environment.ID) => Effect.Effect<boolean>
  readonly availability: (id: Environment.ID) => Effect.Effect<Availability>
}

export type { Availability }

export class Service extends Context.Service<Service, Interface>()("@opencode/Environments") {}
