// Watch mode: call onChange once a burst of file changes under root settles.
// Changes inside .git, node_modules and .fallow are ignored: every fallow run
// writes its cache to .fallow, so it would ask for one more run.
import { watch, type FSWatcher } from "node:fs"

const IGNORED = /(^|[\\/])(\.git|node_modules|\.fallow)([\\/]|$)/

/** Returns the function that stops watching. After onError it has stopped by itself. */
export function watchTree(
  root: string,
  onChange: () => void,
  onError: (e: Error) => void,
  settleMs = 300,
  open: (root: string) => FSWatcher = (dir) => watch(dir, { recursive: true }),
): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  const watcher = open(root)
  const stop = () => {
    clearTimeout(timer)
    watcher.close()
  }
  watcher.on("change", (_event, file) => {
    if (file !== null && IGNORED.test(String(file))) return
    clearTimeout(timer)
    timer = setTimeout(onChange, settleMs)
  })
  watcher.on("error", (e) => {
    stop()
    onError(e)
  })
  return stop
}
