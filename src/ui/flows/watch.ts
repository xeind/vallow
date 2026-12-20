// Watch mode: call onChange once a burst of file changes under root settles.
// Changes inside .git and node_modules are ignored.
import { watch } from "node:fs"

const IGNORED = /(^|[\\/])(\.git|node_modules)([\\/]|$)/

/** Returns the function that stops watching. */
export function watchTree(root: string, onChange: () => void, settleMs = 300): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  const watcher = watch(root, { recursive: true }, (_event, file) => {
    if (file !== null && IGNORED.test(file)) return
    clearTimeout(timer)
    timer = setTimeout(onChange, settleMs)
  })
  return () => {
    clearTimeout(timer)
    watcher.close()
  }
}
