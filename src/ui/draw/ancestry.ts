// What a duplicated block sits inside (function › component › element),
// loaded once per location in the background: tree-sitter is async, and a
// frame must not wait for it. The detail panel draws what has arrived and
// asks for a redraw when the rest lands.
import { isAbsolute, join } from "node:path"
import { type Ancestor, ancestryChain } from "../../analysis/ancestry.ts"
import type { Location } from "../../core/types.ts"

const cache = new Map<string, Ancestor[] | "loading">()

/** The chain for a location, or undefined while it loads. onLoad runs once it arrives. */
export function ancestryOf(root: string, at: Location, onLoad: () => void): Ancestor[] | undefined {
  const path = isAbsolute(at.path) ? at.path : join(root, at.path)
  const key = `${path}:${at.line}:${at.endLine ?? at.line}`
  const hit = cache.get(key)
  if (hit === "loading") return undefined
  if (hit) return hit
  cache.set(key, "loading")
  ancestryChain(path, at.line, at.endLine ?? at.line)
    .catch((): Ancestor[] => [])
    .then((chain) => {
      cache.set(key, chain)
      onLoad()
    })
  return undefined
}
