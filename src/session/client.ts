// The client side of the session socket: send one request, read one reply,
// and find the live sessions in the session directory.
import { readdirSync, unlinkSync } from "node:fs"
import { createConnection } from "node:net"
import { join } from "node:path"
import { checkOwner } from "./dir.ts"
import { parseReply, type SessionReply, type SessionRequest } from "./protocol.ts"

export function request(path: string, req: SessionRequest, timeoutMs = 5000): Promise<SessionReply> {
  return new Promise((resolve) => {
    const socket = createConnection(path)
    let buffer = ""
    let done = false
    const finish = (reply: SessionReply) => {
      if (done) return
      done = true
      clearTimeout(timer)
      socket.destroy()
      resolve(reply)
    }
    const timer = setTimeout(() => finish({ ok: false, error: `no reply in ${timeoutMs} ms` }), timeoutMs)
    socket.setEncoding("utf8")
    socket.on("connect", () => socket.write(JSON.stringify(req) + "\n"))
    socket.on("data", (chunk: string) => {
      buffer += chunk
      const nl = buffer.indexOf("\n")
      if (nl >= 0) finish(parseReply(buffer.slice(0, nl)))
    })
    socket.on("error", (e: NodeJS.ErrnoException) => finish({ ok: false, error: e.code ?? e.message }))
    socket.on("close", () => finish({ ok: false, error: "connection closed before a reply" }))
  })
}

export interface LiveSession {
  id: string
  path: string
  /** The `get` reply's data and text. */
  data: unknown
  text: string
}

/**
 * Asks every socket in the directory for its info. A socket nobody listens
 * on (ECONNREFUSED) belongs to a Vallow that exited without cleanup: remove it.
 * Throws when another user owns the directory: their text would reach an agent.
 */
export async function listSessions(dir: string, uid?: number): Promise<LiveSession[]> {
  let names: string[]
  try {
    names = readdirSync(dir).filter((n) => n.endsWith(".sock"))
  } catch {
    return []
  }
  checkOwner(dir, uid)
  const found = await Promise.all(
    names.sort().map(async (name): Promise<LiveSession | undefined> => {
      const path = join(dir, name)
      const reply = await request(path, { op: "get" }, 2000)
      if (reply.ok) return { id: name.slice(0, -".sock".length), path, data: reply.data, text: reply.text }
      if (reply.error === "ECONNREFUSED") {
        try {
          unlinkSync(path)
        } catch {
          // Another client removed it first.
        }
      }
      return undefined
    }),
  )
  return found.filter((s): s is LiveSession => s !== undefined)
}

/** The session's repo root from its `get` data, checked by hand. */
export function rootOf(s: LiveSession): string | undefined {
  const d = s.data
  if (typeof d !== "object" || d === null || !("root" in d)) return undefined
  return typeof d.root === "string" ? d.root : undefined
}
