# vallow

A terminal UI for [fallow](https://docs.fallow.tools) findings in JS/TS
projects: dead code, duplicates and health. Agents can work with it while
you watch, the way they work with [Hunk](https://hunk.dev): they read the
findings, move your focus, leave notes, and fix a finding you hand them.

Three panels (Dead Code, Dupes, Health) on the left; the detail, with
stats and a coloured code preview, on the right. Open a finding in your
`$EDITOR`, fix it, and vallow re-runs fallow when you come back. A fix
counts only when fallow stops reporting that finding.

The Go version is at tag `go-v1`.

## Requirements

- Node.js 24 or newer
- The [fallow](https://docs.fallow.tools) CLI on your PATH:
  `npm install -g fallow`
- A JS/TS project with a `package.json`
- For the pi hand-off: [pi](https://pi.dev) and a [Rex](https://www.superlogical.com/rex)
  terminal (outside Rex, vallow copies the prompt instead)

## Install

```sh
npm install -g vallow
```

Check it with `vallow --help`.

From a clone, to work on vallow itself:

```sh
git clone https://github.com/xeind/vallow && cd vallow
npm install
npm run build
npm link            # puts `vallow` on your PATH
```

After a `git pull`, run `npm run build` again. If an older Go `vallow` sits earlier on your PATH (for example in
`~/go/bin`), remove it or put npm's global bin first.

## Usage

```sh
cd your-ts-project
vallow                       # runs fallow, opens the TUI
vallow --root ~/dev/app      # another directory
vallow --base main           # branch review: only what your branch added
vallow --input report.json   # a saved `fallow --format json` report
vallow -- --production       # arguments after -- go to fallow
```

## Keys

Press `?` for every key, or `:` to search the commands by name.

| Key | Action |
|---|---|
| `1` `2` `3`, `tab` | Dead Code, Dupes, Health |
| `j` `k`, `g` `G`, `ctrl+d` `ctrl+u` | move |
| `h` `l` | previous or next group |
| `enter` | open in `$EDITOR`; vallow re-runs fallow when you return |
| `space` | unfold a clone: its copies and what encloses each |
| `c`, then `.` `,` | compare two copies of a clone side by side |
| `s`, `u` | suppress with fallow's comment; undo the last suppress |
| `a` | actions for the finding |
| `p`, `P` | hand this finding to pi; `P` hands over every listed one, after asking |
| `d` | branch diff of the file in Hunk (with `--base`) |
| `i` | introduced only, or inherited too (with `--base`) |
| `n`, `]n` `[n` | show agent notes; jump between findings with notes |
| `b` | back to your place after an agent moved the focus |
| `/` | filter |
| `w` | watch: re-run on save |
| `r` | re-run fallow |
| `T` | pick a theme |
| `q` | quit |

The mouse works too: click a row, click it again to open, use the wheel
over a panel.

## Working with agents

Each running vallow serves its session on a local socket. An agent uses
the `vallow session` commands:

```sh
vallow session list                       # live sessions
vallow session findings --json            # every finding with its id
vallow session navigate --finding <id>    # move the user's focus
vallow session note add --finding <id> --body "why this is dead"
vallow session mark add --finding <id> --tone warning --label extract
vallow session rerun
```

`vallow skill show` prints the full instructions for an agent. Point your
agent at it, or install `skills/vallow-review/SKILL.md`, which says the
same. Agent notes show beside the finding; `n` hides or shows them.

Press `p` on a finding to hand it to pi: pi opens in a split beside
vallow with the finding and these commands. When pi re-runs fallow, the
row settles to ✓ if the finding is gone, or ✗ with pi's note if not.

## Configuration

`~/.config/vallow/config.json` (or `$XDG_CONFIG_HOME/vallow/config.json`,
or the path in `VALLOW_CONFIG`):

```json
{
  "theme": "nightingale",
  "motion": "on",
  "keybindings": { "panel.next": ["tab", "ctrl+l"] }
}
```

- `theme`: `nightingale` (default), `terminal` (your terminal's own
  colours, following light and dark), or one of 65 editor themes; `T`
  previews them.
- `motion`: `"off"` shows every animation's end state at once.
  `VALLOW_MOTION=off` does the same for one run.
- `keybindings`: a command id and the keys that replace its defaults.
  The ids are in `src/ui/commands.ts`, such as `panel.next` or
  `finding.open`.

vallow remembers the panel, folds and filter per project in
`$XDG_STATE_HOME/vallow/state.json`.

## Development

```sh
npm start -- --root ~/dev/app    # run from source
./.agents/verify.sh              # typecheck, build, tests
```

Design and plans are in `docs/v2/`.
