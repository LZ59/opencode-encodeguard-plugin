export * as InstructionDiscovery from "./instruction-discovery.js"

// Shim: upstream `instruction-discovery.ts` discovers AGENTS.md files through
// Bus/State. Discovery is out of scope here, so the service reports one default
// filename policy and the read tool's discovery hook is inert (see
// session/instructions.ts).
import { Context } from "effect"

export interface Interface {
  readonly claude: boolean
}

export class Service extends Context.Service<Service, Interface>()("@opencode/InstructionDiscovery") {}

export function filenames(discovery: Pick<Interface, "claude">) {
  return discovery.claude ? ["AGENTS.md", "CLAUDE.md"] : ["AGENTS.md"]
}
