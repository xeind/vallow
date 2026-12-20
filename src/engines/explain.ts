// `fallow explain <rule>`: why a rule exists and how to fix a finding of it.
import { obj, parseEnvelope, str } from "./json.ts"
import type { Explanation } from "./types.ts"

/** Vallow rules whose name differs from fallow's issue type. */
const ISSUE_TYPE: Record<string, string> = {
  "duplicate-code": "code-duplication",
  "refactor-target": "",
  hotspot: "",
}

/** The name `fallow explain` takes for a Vallow rule; "" when fallow has no entry. */
export function issueType(rule: string): string {
  return ISSUE_TYPE[rule] ?? rule
}

/** Reads the `explain` envelope. Returns undefined for an unknown issue type. */
export function parseExplanation(text: string): Explanation | undefined {
  let root
  try {
    root = parseEnvelope(text)
  } catch (e) {
    if (e instanceof Error && /unknown issue type/.test(e.message)) return undefined
    throw e
  }
  const o = obj(root)
  return {
    id: str(o["id"]),
    name: str(o["name"]),
    summary: str(o["summary"]),
    rationale: str(o["rationale"]),
    example: str(o["example"]),
    howToFix: str(o["how_to_fix"]),
    docs: str(o["docs"]),
  }
}
