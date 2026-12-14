export * as Environment from "./index.js"

import { ID, localID, Place } from "@opencode/schema/environment"
import { Global } from "@opencode/util/global"
import { Context, Effect } from "effect"
import { ChildProcessSpawner } from "effect/process"
import path from "node:path"
import { Location } from "../location.js"
import type { AbsolutePath } from "../schema.js"
import { type Driver, EnvironmentDriver, type SpawnedFileExit } from "./driver.js"
import { execDefaults, execSpawnToFile, makeFiles } from "./exec-defaults.js"
import {
  type DirEntry,
  exists,
  Failed,
  type FileInfo,
  type Files,
  type FilesImpl,
  type FileType,
  NotFound,
  paginate,
  readAhead,
  stream,
  typeFollowing,
  WrongKind,
} from "./files.js"
import { localFiles, makeLocalDriver } from "./local.js"
import { makeMemoryDriver, type MemoryDriver } from "./memory.js"

export {
  type DirEntry,
  type Driver,
  EnvironmentDriver,
  execDefaults,
  execSpawnToFile,
  exists,
  Failed,
  type FileInfo,
  type Files,
  type FilesImpl,
  type FileType,
  ID,
  localFiles,
  localID,
  makeFiles,
  makeLocalDriver,
  makeMemoryDriver,
  type MemoryDriver,
  NotFound,
  paginate,
  Place,
  readAhead,
  type SpawnedFileExit,
  stream,
  typeFollowing,
  WrongKind,
}

/** Target properties supplied by whoever constructs an Environment. */
export interface Options {
  /**
   * True only when commands and files live on the server's own OS process (false on workerd and all remotes):
   * commands start from the server's variables, cwds resolve here, the process daemon can hold them, and host
   * formatters and worktree strategies reach its files.
   */
  readonly local?: boolean
  /** False when this environment has no execution plane (such as a bare workerd Location or a removed machine). */
  readonly available?: boolean
  /** The path rules of its files; defaults to host `node:path` when `local`, POSIX otherwise. */
  readonly path?: path.PlatformPath
  /** Whether file paths in this environment ignore case by default (macOS and Windows). */
  readonly caseInsensitive?: boolean
  /** The shell every command there runs under, when it is not the configured one. */
  readonly shell?: string
  /** Resolves `~` in this environment when available (host homedir locally, `hello.home` on paired machines). */
  readonly home?: Effect.Effect<string | undefined, unknown>
  /**
   * Ripgrep command to spawn in this environment (`undefined` means search is unavailable).
   * Local environments (`local: true`) use the bundled `RipgrepBinary` when `rg` is set.
   */
  readonly rg?: Effect.Effect<string, unknown>
}

export interface Interface extends Options {
  readonly id: ID
  /** True only when commands and files live on the server's own OS process (false on workerd and all remotes). */
  readonly local: boolean
  /** False when this environment has no execution plane (such as a bare workerd Location or a removed machine). */
  readonly available: boolean
  /** The path rules of its files (host `node:path` locally, POSIX on remotes and workspaces). */
  readonly path: path.PlatformPath
  readonly files: Files
  readonly spawner: ChildProcessSpawner.ChildProcessSpawner["Service"]
  readonly spawnToFile: NonNullable<Driver["spawnToFile"]>
}

export class Service extends Context.Service<Service, Interface>()("@opencode/Environment") {}

export const make = (id: ID, driver: Driver, options?: Options): Interface => {
  const paths = options?.path ?? driver.options?.path ?? (options?.local === true ? path : path.posix)
  return {
    ...driver.options,
    ...options,
    id,
    // `local` and `available` are owned exclusively by the explicit `options` argument so a remote driver can never claim host privileges.
    local: options?.local === true,
    available: options?.available !== false,
    path: paths,
    files: makeFiles(driver),
    spawner: driver.spawner,
    spawnToFile: driver.spawnToFile ?? execSpawnToFile(driver.spawner, paths),
  }
}

/** The computer the server runs on. Runtimes without local execution (such as workerd) construct a bare handle via `bare(...)` instead. */
export const local = (spawner: ChildProcessSpawner.ChildProcessSpawner["Service"]) =>
  make(localID, makeLocalDriver(spawner), {
    local: true,
    caseInsensitive: process.platform === "darwin" || process.platform === "win32",
    home: Effect.sync(() => Global.Path.home),
    rg: Effect.succeed("rg"),
  })

/**
 * A session's own working directory, bound to its environment, provided by the runner around a step.
 * Absent unless the session sets one, so bare paths and commands stay on the Location's directory.
 */
export const CurrentWorkingDirectory = Context.Reference<
  { readonly absolute: AbsolutePath; readonly environment: Interface } | undefined
>("@opencode/Environment/CurrentWorkingDirectory", { defaultValue: () => undefined })

/** Build once inside a Location layer; resolves CurrentWorkingDirectory per call, falling back to the Location's default. */
export const workingDirectoryResolver = Effect.gen(function* () {
  const location = yield* Location.Service
  const environment = yield* Service
  const fallback = { absolute: location.directory, environment }
  return Effect.map(CurrentWorkingDirectory, (cwd) => cwd ?? fallback)
})
