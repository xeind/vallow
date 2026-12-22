// Ported from Go v1 internal/ui/ancestry_test.go.
import assert from "node:assert/strict"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { ancestryChain, MAX_ANCESTRY } from "./ancestry.ts"
import { temporaryFolder } from "../testing/temporary_folder.ts"

const dir = temporaryFolder("vallow-ancestry-")
function fixture(name: string, src: string): string {
  const p = join(dir, name)
  writeFileSync(p, src)
  return p
}
const labels = async (p: string, a: number, b: number): Promise<string[]> => (await ancestryChain(p, a, b)).map((x) => x.label)

test("TSX: the component and its elements, outermost first", async () => {
  const p = fixture(
    "profile.tsx",
    `export function UserProfile() {
  return (
    <div>
      <Card>
        <span>hello</span>
        <span>world</span>
      </Card>
    </div>
  );
}
`,
  )
  const got = await labels(p, 5, 6)
  for (const want of ["UserProfile()", "<div>", "<Card>"]) assert.ok(got.includes(want), `${JSON.stringify(got)} misses ${want}`)
  assert.equal(got[0], "UserProfile()")
})

test("an arrow function assigned to a const is named by the const", async () => {
  const p = fixture(
    "util.ts",
    `const buildReport = () => {
  const lines = [];
  for (const l of lines) {
    console.log(l);
  }
};
`,
  )
  assert.equal((await labels(p, 4, 4))[0], "buildReport()")
})

test("Astro templates go through the HTML grammar", async () => {
  const p = fixture(
    "footer.astro",
    `---
const x = 1;
---
<footer>
  <nav>
    <span>a</span>
  </nav>
</footer>
`,
  )
  const got = await labels(p, 6, 6)
  for (const want of ["<footer>", "<nav>"]) assert.ok(got.includes(want), `${JSON.stringify(got)} misses ${want}`)
})

test("a missing file or an unsupported language gives an empty chain", async () => {
  assert.deepEqual(await ancestryChain("/nope/missing.tsx", 1, 2), [])
  assert.deepEqual(await ancestryChain(fixture("data.json", `{"a": 1}`), 1, 1), [])
})

test("deep nests are capped with ⋯ between the outermost and the innermost", async () => {
  const p = fixture(
    "deep.tsx",
    `function Deep() {
  return (
    <a><b><c><d><e><f><g>
      <span>x</span>
    </g></f></e></d></c></b></a>
  );
}
`,
  )
  const got = await labels(p, 4, 4)
  assert.ok(got.length <= MAX_ANCESTRY, JSON.stringify(got))
  assert.equal(got[0], "Deep()")
  assert.equal(got[1], "⋯")
})
