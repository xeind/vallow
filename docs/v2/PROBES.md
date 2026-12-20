# Wave 0 probes

Run 2026-12-20 on Apple Silicon, macOS, Node v24.22.2, `tui@0.5.2`,
`scriptc@0.5.2`, clang 17, fallow 3.33.1, in a Rex pane. Sources are in
`scratch/probes/`; native builds go through `scripts/build_native.sh`.
All results are measured unless marked.

| Probe | Node 24 | Native (scriptc 0.5.2) |
| --- | --- | --- |
| Scaffold (`src/main.ts`) | runs | **pass**: 1.2 MB binary, "fully static" |
| Run fallow, parse JSON | pass | **pass**: same top-level keys as Node |
| `$EDITOR` hand-off | pass | **pass**: 2 round trips with nvim, keys work after each, terminal clean on quit |
| tree-sitter (dupe ancestry) | **pass**, 9 ms | **fail** at start-up |
| Shiki (code preview colours) | **pass**, 57–100 ms for 17 lines | **fail** at build |

## Details

**fallow.** `spawnSync("fallow", ["--format","json","--quiet","--root",dir])`
in the binary: exit 0, 10 KB of JSON on `vallow.nvim/tests/fixture`, the same
keys as under Node.

**Editor hand-off.** `tui` has no call that hands the terminal to a child
(only Ctrl+Z `suspend`). What works: the `keys` handler sets a flag and calls
`app.stop()`, then `await app.done()`, `spawnSync($EDITOR, ["+line", file],
{ stdio: "inherit" })`, and a new `runApp` on the same module state.
`rex block call modes` after quit: alternate screen, mouse (1002) and
bracketed paste all off.

**tree-sitter.** `web-tree-sitter@0.27.3` with the grammars from
`@vscode/tree-sitter-wasm@0.3.1` parses TSX and walks ancestors
(`function_declaration:Panel@7 > arrow_function > jsx_element:<ul>@9 >
arrow_function:(i)@10`). The grammars in `tree-sitter-wasms@0.1.13` fail to
load (`getDylinkMetadata`): they come from an older tree-sitter. The native
binary builds (9 MB; scriptc supports `WebAssembly.compile`/`instantiate`)
but throws at start-up: `class reflection through unknown is not supported
[SC1090]` in the bundle's `__name` helper.

**Shiki.** `@shikijs/primitive` + `codeToTokensBase` gives coloured tokens
without HTML. Native builds failed three ways:
1. `shiki/core` imports `hast-util-to-html`, which needs scriptc's embedded
   Node pack (`@scriptc/libnode-darwin-arm64`, 98 MB unpacked).
2. `@shikijs/engine-javascript` imports `oniguruma-to-es`: the same.
3. Precompiled grammars with `createJavaScriptRawEngine`: the regex `d`
   flag (SC1120), static method calls, compound assignment and `delete`
   (SC1090) do not compile yet.

## What this means

The app's core (UI, fallow, editor) compiles to native today. The two
libraries behind the "rich" features, code colours and ancestry, run on
Node only. Options for shipping:

| Option | Cost |
| --- | --- |
| **A. Ship on Node 24** (`npm i -g`, `node` runs the `.ts`). All features. | Users need Node 24; ~100–200 MB memory (rex-pack measured about 200 MB); start ~0.3 s (rex-pack's numbers, inferred to be similar). |
| B. Native + scriptc Node islands | Needs the 98 MB libnode pack; SC8010 says Shiki's types cannot cross the island boundary yet. Unverified. |
| C. Native, own small TS/JSX lexer for colours, no ancestry | ~150-line lexer; loses ancestry or replaces it with a brace-and-indent guess. |
| D. Native UI, Node sidecar for colours and ancestry when `node` exists | Two processes and a protocol for a cosmetic feature. |

Recommendation (inferred): **A** for v2 development and the first release.
Keep code native-clean where it costs nothing (no `process.execPath`, no
Proxy, checked JSON) and retry native when scriptc moves past 0.5 (0.6.0 is
out, but `tui@0.5.2` pins 0.5.x).
