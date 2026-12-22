// `vallow session …` and `vallow skill show`: the agent's way into a running
// Vallow. main.ts calls runCli() when argv[2] is "session" or "skill".
import { realpathSync } from "node:fs"
import { resolve } from "node:path"
import { listSessions, request, rootOf, type LiveSession } from "../session/client.ts"
import { sessionDir } from "../session/dir.ts"
import { callerAgent } from "../session/panes.ts"
import { MARK_TONES, type SessionRequest } from "../session/protocol.ts"
import { SKILL_TEXT } from "./skill.ts"

export interface CliIo {
  out(text: string): void
  err(text: string): void
  /** The session directory; tests point it at a temp directory. */
  dir: string
  cwd: string
  /** Where REX_BLOCK is read to name the calling agent; none when absent (tests). */
  env?: NodeJS.ProcessEnv
}

const defaultIo: CliIo = {
  out: (t) => process.stdout.write(t + "\n"),
  err: (t) => process.stderr.write(t + "\n"),
  dir: sessionDir(),
  cwd: process.cwd(),
  env: process.env,
}

export const USAGE = `Usage:
  vallow session list [--json]
  vallow session get [<session-id> | --repo <path>] [--json]
  vallow session findings [<session-id> | --repo <path>] [--introduced] [--json]
  vallow session navigate [<session-id> | --repo <path>] --finding <id> [--json]
  vallow session note add [<session-id> | --repo <path>] --finding <id> --body <text> [--agent <name>] [--json]
  vallow session note list [<session-id> | --repo <path>] [--author user|agent] [--open] [--json]
  vallow session note rm [<session-id> | --repo <path>] <note-id> [--json]
  vallow session note reply [<session-id> | --repo <path>] <note-id> --body <text> [--agent <name>] [--json]
  vallow session note resolve [<session-id> | --repo <path>] <note-id> [--json]
  vallow session note reopen [<session-id> | --repo <path>] <note-id> [--json]
  vallow session mark add [<session-id> | --repo <path>] --finding <id> [--tone <tone>] [--label <text>] [--focus] [--json]
  vallow session mark clear [<session-id> | --repo <path>] [--finding <id>] [--json]
  vallow session compare [<session-id> | --repo <path>] --finding <clone-id> [--left <n>] [--right <n>] [--json]
  vallow session delegate [<session-id> | --repo <path>] --finding <id> [--finding <id> ...] [--json]
  vallow session rerun [<session-id> | --repo <path>] [--delegation <id>] [--json]
  vallow skill show

With one live session, the session is chosen for you. Run in an agent's
Rex pane, note add and reply name that agent; --agent names it yourself.`

const VALUE_FLAGS = ["--repo", "--finding", "--body", "--tone", "--label", "--left", "--right", "--delegation", "--author", "--agent"]
const RERUN_TIMEOUT_MS = 10 * 60 * 1000

interface Args {
  positionals: string[]
  flags: Map<string, string>
  json: boolean
  focus: boolean
  introduced: boolean
  open: boolean
  /** Every --finding, in order: delegate takes several. */
  findings: string[]
}

function parseArgs(argv: string[]): Args | string {
  const args: Args = { positionals: [], flags: new Map(), json: false, focus: false, introduced: false, open: false, findings: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] ?? ""
    if (a === "--json") {
      args.json = true
      continue
    }
    if (a === "--focus") {
      args.focus = true
      continue
    }
    if (a === "--introduced") {
      args.introduced = true
      continue
    }
    if (a === "--open") {
      args.open = true
      continue
    }
    if (!a.startsWith("--")) {
      args.positionals.push(a)
      continue
    }
    const eq = a.indexOf("=")
    const name = eq >= 0 ? a.slice(0, eq) : a
    if (!VALUE_FLAGS.includes(name)) return `unknown option ${name}`
    const value = eq >= 0 ? a.slice(eq + 1) : argv[++i]
    if (value === undefined) return `${name} needs a value`
    if (name === "--finding") args.findings.push(value)
    args.flags.set(name, value)
  }
  return args
}

function canonical(path: string): string {
  try {
    return realpathSync(path)
  } catch {
    return resolve(path)
  }
}

/** The live sessions, or why the session folder is not read. */
async function liveSessions(io: CliIo): Promise<LiveSession[] | string> {
  try {
    return await listSessions(io.dir)
  } catch (e) {
    return e instanceof Error ? e.message : String(e)
  }
}

async function selectSession(io: CliIo, sessionId: string | undefined, repo: string | undefined): Promise<LiveSession | string> {
  const live = await liveSessions(io)
  if (typeof live === "string") return live
  if (sessionId !== undefined) return live.find((s) => s.id === sessionId) ?? `no live session ${sessionId}`
  if (repo !== undefined) {
    const want = canonical(resolve(io.cwd, repo))
    const matches = live.filter((s) => {
      const root = rootOf(s)
      return root !== undefined && canonical(root) === want
    })
    if (matches.length === 1 && matches[0]) return matches[0]
    if (matches.length === 0) return `no live session for repo ${want}`
    return `${matches.length} sessions for repo ${want}; pass a session id: ${matches.map((s) => s.id).join(", ")}`
  }
  if (live.length === 1 && live[0]) return live[0]
  if (live.length === 0) return "no live Vallow session; ask the user to start vallow"
  return `${live.length} live sessions; pass --repo <path> or a session id: ${live.map((s) => s.id).join(", ")}`
}

/** Builds the request for a session subcommand; returns usage text on bad input. */
function buildRequest(command: string[], args: Args): { req: SessionRequest; rest: string[] } | string {
  const finding = args.flags.get("--finding")
  const body = args.flags.get("--body")
  const p = args.positionals
  switch (command.join(" ")) {
    case "get":
      return { req: { op: "get" }, rest: p }
    case "findings":
      return { req: args.introduced ? { op: "findings", introduced: true } : { op: "findings" }, rest: p }
    case "rerun": {
      const delegation = args.flags.get("--delegation")
      return { req: delegation ? { op: "rerun", delegation } : { op: "rerun" }, rest: p }
    }
    case "delegate":
      if (args.findings.length === 0) return "delegate needs --finding <id>"
      return { req: { op: "delegate", findingIds: args.findings }, rest: p }
    case "note list": {
      const author = args.flags.get("--author")
      if (author !== undefined && author !== "user" && author !== "agent") return "--author must be user or agent"
      const req: Extract<SessionRequest, { op: "note-list" }> = { op: "note-list" }
      if (author !== undefined) req.author = author
      if (args.open) req.open = true
      return { req, rest: p }
    }
    case "note reply":
    case "note resolve":
    case "note reopen": {
      const noteId = p[p.length - 1]
      const verb = command[1] ?? ""
      if (noteId === undefined) return `note ${verb} needs a note id`
      const rest = p.slice(0, -1)
      if (verb === "reply") {
        if (!body) return "note reply needs <note-id> and --body <text>"
        return { req: { op: "note-reply", noteId, body }, rest }
      }
      return { req: { op: verb === "resolve" ? "note-resolve" : "note-reopen", noteId }, rest }
    }
    case "navigate":
      if (!finding) return "navigate needs --finding <id>"
      return { req: { op: "navigate", findingId: finding }, rest: p }
    case "note add":
      if (!finding || !body) return "note add needs --finding <id> and --body <text>"
      return { req: { op: "note-add", findingId: finding, body }, rest: p }
    case "mark add": {
      if (!finding) return "mark add needs --finding <id>"
      const tone = MARK_TONES.find((t) => t === (args.flags.get("--tone") ?? "info"))
      if (!tone) return `--tone must be one of ${MARK_TONES.join(", ")}`
      const label = args.flags.get("--label")
      return { req: label ? { op: "mark-add", findingId: finding, tone, label } : { op: "mark-add", findingId: finding, tone }, rest: p }
    }
    case "compare": {
      if (!finding) return "compare needs --finding <clone-id>"
      const left = Number(args.flags.get("--left") ?? "1")
      const right = Number(args.flags.get("--right") ?? "2")
      if (!Number.isInteger(left) || !Number.isInteger(right) || left < 1 || right < 1)
        return "--left and --right are instance numbers from 1"
      return { req: { op: "compare", findingId: finding, left, right }, rest: p }
    }
    case "mark clear":
      return { req: finding ? { op: "mark-clear", findingId: finding } : { op: "mark-clear" }, rest: p }
    case "note rm": {
      const noteId = p[p.length - 1]
      if (noteId === undefined) return "note rm needs a note id"
      return { req: { op: "note-rm", noteId }, rest: p.slice(0, -1) }
    }
    default:
      return `unknown command: session ${command.join(" ")}`
  }
}

/**
 * The usage lines for the words given (`session note` → every note command),
 * longest matching prefix first; the whole usage for a bare group
 * (`session`, `skill`) or when nothing matches.
 */
function usageFor(words: string[]): string {
  const lines = USAGE.split("\n").filter((l) => l.startsWith("  vallow "))
  for (let n = words.length; n > 1; n--) {
    const prefix = `  vallow ${words.slice(0, n).join(" ")}`
    const hits = lines.filter((l) => l === prefix || l.startsWith(prefix + " "))
    if (hits.length > 0) return ["Usage:", ...hits].join("\n")
  }
  return USAGE
}

/** A reader that stops early (`| head`) closes the pipe: that is a normal end, not a crash. */
export function exitOnClosedPipe(stream: NodeJS.WritableStream): void {
  stream.on("error", (e: NodeJS.ErrnoException) => {
    if (e.code === "EPIPE") process.exit(0)
    throw e
  })
}

export async function runCli(argv: string[], io: CliIo = defaultIo): Promise<number> {
  if (io === defaultIo) exitOnClosedPipe(process.stdout)
  const [group, ...tail] = argv
  if (tail.includes("--help") || tail.includes("-h") || tail[0] === "help") {
    io.out(usageFor([group ?? "", ...tail.filter((w) => !w.startsWith("-") && w !== "help")]))
    return 0
  }
  if (group === "skill") {
    if (tail[0] === "show") {
      io.out(SKILL_TEXT)
      return 0
    }
    io.err(USAGE)
    return 2
  }
  if (group !== "session" || tail.length === 0) {
    io.err(USAGE)
    return 2
  }

  const sub = tail[0] === "note" || tail[0] === "mark" ? tail.slice(0, 2) : tail.slice(0, 1)
  const args = parseArgs(tail.slice(sub.length))
  if (typeof args === "string") {
    io.err(`vallow: ${args}\n\n${USAGE}`)
    return 2
  }

  if (sub[0] === "list") {
    const live = await liveSessions(io)
    if (typeof live === "string") {
      io.err(`vallow: ${live}`)
      return 1
    }
    if (args.json) io.out(JSON.stringify(live.map((s) => s.data), null, 2))
    else io.out(live.length === 0 ? "no live sessions" : live.map((s) => s.text).join("\n\n"))
    return 0
  }

  const built = buildRequest(sub, args)
  if (typeof built === "string") {
    io.err(`vallow: ${built}\n\n${USAGE}`)
    return 2
  }
  if (built.rest.length > 1) {
    io.err(`vallow: unexpected arguments: ${built.rest.slice(1).join(" ")}`)
    return 2
  }
  if (args.focus && built.req.op !== "mark-add") {
    io.err("vallow: --focus works only with mark add")
    return 2
  }
  if ((args.open || args.flags.has("--author")) && built.req.op !== "note-list") {
    io.err("vallow: --author and --open work only with note list")
    return 2
  }
  if (args.introduced && built.req.op !== "findings") {
    io.err("vallow: --introduced works only with findings")
    return 2
  }

  const session = await selectSession(io, built.rest[0], args.flags.get("--repo"))
  if (typeof session === "string") {
    io.err(`vallow: ${session}`)
    return 1
  }
  const req = built.req
  if (req.op === "note-add" || req.op === "note-reply") {
    const name = args.flags.get("--agent")?.trim() || (await callerAgent(io.env ?? {}))
    if (name) req.agentName = name
  } else if (args.flags.has("--agent")) {
    io.err("vallow: --agent works only with note add and note reply")
    return 2
  }
  const slow = req.op === "rerun" || req.op === "delegate"
  const reply = await request(session.path, built.req, slow ? RERUN_TIMEOUT_MS : 5000)
  if (!reply.ok) {
    io.err(`vallow: ${reply.error}`)
    return 1
  }
  if (args.focus && built.req.op === "mark-add") {
    const moved = await request(session.path, { op: "navigate", findingId: built.req.findingId })
    if (!moved.ok) {
      io.err(`vallow: marked, but focus failed: ${moved.error}`)
      return 1
    }
  }
  io.out(args.json ? JSON.stringify(reply.data, null, 2) : reply.text)
  return 0
}
