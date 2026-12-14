// V2 plugin bridge.
//
// The upstream `edit`/`read` implementations are Effect plugins: they take a
// plugin `Context` and register themselves through `ctx.tool.transform`,
// pulling their dependencies out of an Effect service graph. OpenCode loads
// this package through the *promise* plugin API, so this module:
//
//   1. builds the service graph the vendored sources expect (layers + shims),
//   2. runs the upstream `Plugin.effect` against a capture-only Context and
//      keeps the `editor.add` payloads,
//   3. re-registers those payloads with the host, converting each Effect
//      schema to a plain JSON Schema on *this* effect instance (the host's
//      `effect` is a different module instance, so Effect schemas must never
//      cross that boundary), wrapping `execute` so it returns a promise, and
//      returning `output` as plain JSON because the host now validates it
//      with `Schema.Json` rather than with upstream's own schema.
//
// Everything downstream of step 2 — tool descriptions, input/output shapes,
// option flags, and the edit/read logic itself — is upstream's code, unmodified.

import { Effect, JsonSchema, Layer, Schema, type Scope, Stream } from "effect"
import { ChildProcessSpawner } from "effect/process"
import type { Context as EffectContext } from "@opencode/plugin/effect/plugin"
import type { ToolContext } from "@opencode/plugin/promise/tool"
import type { ToolEditor } from "@opencode/plugin/effect/tool"
import type { Plugin } from "@opencode/plugin"
import { Tool } from "@opencode/schema/tool"
import { ConfigFlag } from "@opencode/schema/config/flag"
import { FSUtil } from "@opencode/util/fs-util"

import { Environment } from "./upstream/environment/index.js"
import { Environments } from "./upstream/environments.js"
import { FileAccess } from "./upstream/file-access.js"
import { FileMutation } from "./upstream/file-mutation.js"
import { FileWrite } from "./upstream/file-write.js"
import { Flag } from "./upstream/flag.js"
import { Formatter } from "./upstream/formatter.js"
import { InstructionDiscovery } from "./upstream/instruction-discovery.js"
import { Location } from "./upstream/location.js"
import { Permission } from "./upstream/permission.js"
import { SessionInstructions } from "./upstream/session/instructions.js"
import { Skill } from "./upstream/skill.js"
import { EditTool } from "./upstream/tool/plugin/edit.js"
import { ReadTool } from "./upstream/tool/plugin/read.js"
import { fsUtilLayer } from "./fs-util.ts"

// ---------------------------------------------------------------------------
// Location
// ---------------------------------------------------------------------------

// The host resolves a session's directory at call time, and `Plugin.Context`
// only exposes the location the plugin was loaded under. `Location.Interface`
// is therefore a getter-backed view over a mutable slot that each `execute`
// fills in before running its effect (the upstream services read
// `location.directory` lazily inside their generators).
const locationSlot: { info: Location.Interface } = { info: undefined as unknown as Location.Interface }

const locationView: Location.Interface = {
  get directory() {
    return locationSlot.info.directory
  },
  get workspaceID() {
    return locationSlot.info.workspaceID
  },
  get project() {
    return locationSlot.info.project
  },
} as unknown as Location.Interface

type SessionLocation = { readonly directory?: string; readonly workspaceID?: string } | undefined

async function resolveLocation(ctx: Plugin.Context, sessionID: string): Promise<Location.Interface> {
  const fallback = ctx.location as Location.Interface
  let sessionLocation: SessionLocation
  try {
    const session = (await ctx.session.get({ sessionID })) as { location?: SessionLocation }
    sessionLocation = session.location
  } catch {
    sessionLocation = undefined
  }
  const directory = sessionLocation?.directory
  if (!directory) return fallback
  return {
    directory,
    workspaceID: sessionLocation?.workspaceID ?? fallback.workspaceID,
    project: fallback.project,
  } as unknown as Location.Interface
}

// ---------------------------------------------------------------------------
// Service graph
// ---------------------------------------------------------------------------

// The local driver overrides every FilesImpl member with raw node:fs, so the
// spawner is never used by edit/read; it exists because the Driver interface
// requires one.
const spawner = ChildProcessSpawner.make(() =>
  Effect.die(new Error("opencode-encodeguard-plugin never spawns child processes")),
)

const environment = Environment.local(spawner)

const environments: Environments.Interface = {
  get: () => Effect.succeed(environment),
  // Only reachable with the `machines` flag on, which the Flag shim keeps off.
  lookup: () => Effect.fail(new Error("machines are not available in this plugin")),
  has: (id) => Effect.succeed(id === environment.id),
  availability: () => Effect.succeed({ _tag: "Ready" } as const),
}

const permission: Permission.Interface = {
  // Gating happens at the catalog level through each tool's
  // `options.permission`; plugin tools cannot reach the host's rule engine.
  assert: () => Effect.void,
  assertNotDenied: () => Effect.void,
  // No rules to consult, so the miss hint stays off rather than showing file
  // lines that a `read` denial might forbid.
  allows: () => Effect.succeed(false),
}

const formatter: Formatter.Interface = {
  file: () => Effect.succeed(false),
}

const sessionInstructions: SessionInstructions.Interface = {
  discover: () => Effect.void,
}

const instructionDiscovery: InstructionDiscovery.Interface = {
  claude: true,
}

const skills: Skill.Interface = {
  get: () => Effect.succeed(undefined),
  files: () => Effect.succeed(undefined),
  approval: () => Effect.succeed({ resources: [], save: [] }),
  read: () =>
    Effect.fail({ _tag: "Skill.LoadError", message: "skills are not available in this plugin" } as const),
}

const allFlagsOff = () =>
  Object.fromEntries(
    Object.keys(ConfigFlag.registry).map((key) => [key, { enabled: false, source: "default" as const }]),
  ) as ReturnType<Flag.Interface["current"]>

const flags: Flag.Interface = {
  current: allFlagsOff,
  changes: () => Stream.empty,
  all: Effect.sync(allFlagsOff),
  enabled: () => Effect.succeed(false),
}

const base = Layer.mergeAll(
  fsUtilLayer,
  Layer.succeed(Environment.Service, environment),
  Layer.succeed(Environments.Service, environments),
  Layer.succeed(Location.Service, locationView),
  Layer.succeed(Permission.Service, permission),
  Layer.succeed(Formatter.Service, formatter),
  Layer.succeed(SessionInstructions.Service, sessionInstructions),
  Layer.succeed(InstructionDiscovery.Service, instructionDiscovery),
  Layer.succeed(Skill.Service, skills),
  Layer.succeed(Flag.Service, flags),
)

// ---------------------------------------------------------------------------
// Schema conversion
// ---------------------------------------------------------------------------

// Host-side validation builds its codec from a plain draft-2020-12 object via
// `JsonSchema.fromSchemaDraft2020_12`, and `inputJsonSchema` passes a plain
// object through untouched for the model. Effect `Schema` values must not be
// handed over: they belong to this package's `effect` instance and the host's
// `Schema.decodeUnknownEffect` cannot decode them.
const toJsonSchema = (schema: Schema.Top): JsonSchema.JsonSchema => {
  const document = Schema.toJsonSchemaDocument(schema)
  return (
    Object.keys(document.definitions).length === 0
      ? document.schema
      : { ...document.schema, $defs: document.definitions }
  ) as JsonSchema.JsonSchema
}

// Upstream declares `output` as an Effect `Schema`, so the host runs it through
// `Schema.encodeEffect`, which accepts a class instance. We hand over a plain
// JSON Schema instead, so `encodeOutput` falls through to
// `Schema.decodeUnknownEffect(Schema.Json)` — and that only accepts values
// whose prototype is `Object.prototype`. Upstream's `TextPage`/`ListPage` are
// class instances, so any paged or directory read died with
// "Expected JSON value" (`FileContent` passed only because it is an object
// literal). Re-serialising yields exactly the value the host accepts, and drops
// the same `undefined` members `Schema.encodeEffect` would omit.
const toPlainJson = <A>(value: A): A =>
  value === undefined ? value : (JSON.parse(JSON.stringify(value)) as A)

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------

const toToolContext = (context: ToolContext): Tool.Context => ({
  sessionID: context.sessionID,
  agent: context.agent,
  messageID: context.messageID,
  id: context.id,
  progress: (update) => Effect.promise(() => context.progress(update)),
  // The vendored tools never call other tools.
  tool: {
    call: () => Effect.die(new Error("opencode-encodeguard-plugin tools do not call other tools")),
  },
})

/** Runs the upstream Effect plugins and collects what they register. */
async function capture(): Promise<ReadonlyArray<Tool.Info<any, any>>> {
  const captured: Array<Tool.Info<any, any>> = []
  const editor: ToolEditor = {
    list: () => [],
    get: () => undefined,
    namespace: () => {},
    add: (tool) => {
      captured.push(tool as Tool.Info<any, any>)
    },
    update: () => {},
    remove: () => {},
  }
  const fake = {
    tool: {
      transform: (callback: (editor: ToolEditor) => void) =>
        Effect.sync(() => {
          callback(editor)
          return { dispose: Effect.void }
        }),
    },
  } as unknown as EffectContext

  await Effect.runPromise(
    Effect.scoped(
      Effect.all([EditTool.Plugin.effect(fake), ReadTool.Plugin.effect(fake)]).pipe(
        Effect.provide(FileWrite.layer),
        Effect.provide(FileMutation.layer),
        Effect.provide(FileAccess.layer),
        Effect.provide(base),
      ),
    ).pipe(Effect.orDie),
  )
  return captured
}

/**
 * Registers the upstream `edit` and `read` tools with the host, shadowing the
 * built-ins of the same name.
 */
export async function register(ctx: Plugin.Context): Promise<void> {
  locationSlot.info = ctx.location as Location.Interface
  const tools = await capture()

  const registered = tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    ...(tool.options === undefined ? {} : { options: tool.options }),
    input: toJsonSchema(tool.input as Schema.Top),
    ...(tool.output === undefined ? {} : { output: toJsonSchema(tool.output as Schema.Top) }),
    async execute(rawInput: unknown, context: ToolContext) {
      // Re-read the session's location for this call; the upstream services
      // observe it through `Location.Interface`'s getters.
      locationSlot.info = await resolveLocation(ctx, context.sessionID)
      const result = await Effect.runPromise(
        tool.execute(rawInput, toToolContext(context)) as Effect.Effect<Tool.Result, Tool.Error>,
      )
      if (result.output === undefined) return result
      return { ...result, output: toPlainJson(result.output) }
    },
  }))

  await ctx.tool.transform((editor) => {
    for (const tool of registered) editor.add(tool)
  })
}
