// Watch mode: call onChange once a burst of file changes under root settles.
// Changes inside .git, node_modules and .fallow are ignored: every fallow run
// writes its cache to .fallow, so it would ask for one more run.
import { watch } from "node:fs"

/** The part of fs.FSWatcher that watchTree uses, so a test can stand in for it. */
export interface Watcher {
  on(event: "change", listener: (event: string, file: string | Buffer | null) => void): unknown
  on(event: "error", listener: (e: Error) => void): unknown
  close(): void
}

const IGNORED = /(^|[\\/])(\.git|node_modules|\.fallow)([\\/]|$)/

/** Returns the function that stops watching. After onError it has stopped by itself. */
export function watchTree(
  root: string,
  onChange: () => void,
  onError: (e: Error) => void,
  settleMs = 300,
  open: (root: string) => Watcher = (dir) => watch(dir, { recursive: true }),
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
