export * as Permission from "./permission.js"

// Shim: upstream `permission.ts` wires a ruleset engine onto Bus/Session/Agent.
// The vendored edit/read tools only reach `Permission.Service.assert` (plus the
// `Permission.Error` union in `file-access`'s signatures, which this plugin's
// pass-through `assert` never produces); the actual gating for this plugin
// happens at the catalog level through each tool's `options.permission`.
import { Context, Effect, Schema } from "effect"
import { Agent } from "@opencode/schema/agent"
import { Permission as PermissionSchema } from "@opencode/schema/permission"
import type { Tool } from "@opencode/schema/tool"

export { Rule, Ruleset } from "@opencode/schema/permission"

export const ID = PermissionSchema.ID
export type ID = typeof ID.Type

export const Source = PermissionSchema.Source
export type Source = typeof Source.Type

const RequestFields = {
  sessionID: PermissionSchema.Request.fields.sessionID,
  action: PermissionSchema.Request.fields.action,
  resources: PermissionSchema.Request.fields.resources,
  save: PermissionSchema.Request.fields.save,
  metadata: PermissionSchema.Request.fields.metadata,
  source: PermissionSchema.Request.fields.source,
}

export const Request = PermissionSchema.Request
export type Request = typeof Request.Type

export const AssertInput = Schema.Struct({
  id: ID.pipe(Schema.optional),
  ...RequestFields,
  agent: Agent.ID.pipe(Schema.optional),
}).annotate({ identifier: "Permission.AssertInput" })
export type AssertInput = typeof AssertInput.Type

/** The requester fields of a permission request made by a tool call. */
export const invocation = (context: Pick<Tool.Context, "sessionID" | "agent" | "messageID" | "id">) => ({
  sessionID: context.sessionID,
  agent: context.agent,
  source: { type: "tool" as const, messageID: context.messageID, id: context.id },
})

export interface Interface {
  readonly assert: (input: AssertInput) => Effect.Effect<void>
  /** Upstream denies only when a rule says deny; nothing here can, so this passes. */
  readonly assertNotDenied: (input: AssertInput) => Effect.Effect<void>
  /** Only used by `edit` to decide whether a miss hint may show file lines. */
  readonly allows: (input: AssertInput) => Effect.Effect<boolean>
}

export class BlockedError extends Schema.TaggedError<BlockedError>()("Permission.BlockedError", {
  rules: PermissionSchema.Ruleset,
  permission: Schema.String,
  resources: Schema.Array(Schema.String),
  reason: Schema.String.pipe(Schema.optional),
}) {}

export class CorrectedError extends Schema.TaggedError<CorrectedError>()("Permission.CorrectedError", {
  feedback: Schema.String,
}) {}

export type Error = BlockedError | CorrectedError

export class Service extends Context.Service<Service, Interface>()("@opencode/Permission") {}
