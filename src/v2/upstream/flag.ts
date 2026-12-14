export * as Flag from "./flag.js"

// Shim: upstream `flag.ts` resolves experimental flags from config and the
// environment. The plugin has no config channel, so every flag reads as its
// default: off. That keeps `full_codemode` off (plain tools) and `machines`
// off (plain paths).
import { Context, Effect, Stream } from "effect"
import { ConfigFlag } from "@opencode/schema/config/flag"

export type Key = ConfigFlag.Key

export interface State {
  readonly enabled: boolean
  readonly source: "env" | "config" | "default"
}

const allOff = () =>
  Object.fromEntries(Object.keys(ConfigFlag.registry).map((key) => [key, { enabled: false, source: "default" }])) as Record<
    Key,
    State
  >

export interface Interface {
  readonly current: () => Record<Key, State>
  readonly changes: () => Stream.Stream<ReadonlySet<Key>>
  readonly all: Effect.Effect<Record<Key, State>>
  readonly enabled: (key: Key) => Effect.Effect<boolean>
}

export class Service extends Context.Service<Service, Interface>()("@opencode/Flag") {}
