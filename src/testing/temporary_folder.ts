// Temporary folders for tests. Never shipped: tsconfig.build.json leaves src/testing out.
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const made: string[] = []

process.on("exit", () => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

/** A new folder named `prefix` plus random characters, removed when the test process exits. */
export function temporaryFolder(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  made.push(dir)
  return dir
}
