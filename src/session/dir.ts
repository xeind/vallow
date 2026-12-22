// Where live sessions put their sockets: one directory per user, readable
// by that user only, so another account cannot drive someone's Vallow.
import { chmodSync, lstatSync, mkdirSync, statSync } from "node:fs"
import { tmpdir, userInfo } from "node:os"
import { join } from "node:path"

export function sessionDir(env: NodeJS.ProcessEnv = process.env): string {
  const override = env["VALLOW_SESSION_DIR"]
  if (override) return override
  return join(env["XDG_RUNTIME_DIR"] || tmpdir(), `vallow-${userInfo().uid}`)
}

/**
 * Throws when another user owns `dir`, or the link at that name: on a shared
 * /tmp anyone can make the folder first and answer as someone's Vallow.
 */
export function checkOwner(dir: string, uid: number = userInfo().uid): void {
  if (lstatSync(dir).uid !== uid || statSync(dir).uid !== uid) throw new Error(`${dir} belongs to another user`)
}

/** Creates the directory with mode 0700, or refuses one another user owns. */
export function ensurePrivateDir(dir: string): void {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  checkOwner(dir)
  if ((statSync(dir).mode & 0o077) !== 0) chmodSync(dir, 0o700)
}
