// Where live sessions put their sockets: one directory per user, readable
// by that user only, so another account cannot drive someone's Vallow.
import { chmodSync, mkdirSync, statSync } from "node:fs"
import { tmpdir, userInfo } from "node:os"
import { join } from "node:path"

export function sessionDir(env: NodeJS.ProcessEnv = process.env): string {
  const override = env["VALLOW_SESSION_DIR"]
  if (override) return override
  return join(env["XDG_RUNTIME_DIR"] || tmpdir(), `vallow-${userInfo().uid}`)
}

/** Creates the directory with mode 0700, or refuses one another user owns. */
export function ensurePrivateDir(dir: string): void {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const st = statSync(dir)
  if (st.uid !== userInfo().uid) throw new Error(`${dir} belongs to another user`)
  if ((st.mode & 0o077) !== 0) chmodSync(dir, 0o700)
}
