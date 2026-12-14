export * as Skill from "./skill.js"

// Shim: upstream `skill.ts` loads skill files from disk, URLs and MCP servers.
// This plugin has no skill service, so `skill://` addresses resolve to nothing
// and the read tool reports them as missing. The surface below is exactly what
// `tool/plugin/read.ts` references.
import { Context, Effect } from "effect"

export interface Info {
  readonly id: string
  readonly path: string
}

export interface Address {
  readonly id: string
  readonly file?: string
  readonly uri: string
}

export const manifest = "SKILL.md"

export const isUri = (value: string) => value.startsWith("skill://")

export const parseAddress = (_value: string): Address | undefined => undefined

export type Location = { readonly _tag: "disk"; readonly directory: string } | { readonly _tag: "virtual" }

export const locate = (skill: Pick<Info, "path">): Location => ({
  _tag: "disk",
  directory: skill.path,
})

export interface LoadError {
  readonly _tag: "Skill.LoadError"
  readonly message: string
}

export interface Interface {
  readonly get: (id: string) => Effect.Effect<Info | undefined>
  readonly files: (id: string) => Effect.Effect<ReadonlyArray<string> | undefined>
  readonly approval: (id: string) => Effect.Effect<{ resources: string[]; save: string[] }>
  readonly read: (id: string, file: string) => Effect.Effect<Uint8Array, LoadError>
}

export class Service extends Context.Service<Service, Interface>()("@opencode/Skill") {}
