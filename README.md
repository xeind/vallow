# vallow

Lazygit-style TUI for [fallow](https://docs.fallow.tools) findings — dead code,
duplicates, and health for JS/TS projects. Successor to
[vallow.nvim](https://github.com/xeind/vallow.nvim), no Neovim required.

Three stacked area panels (Dead Code / Dupes / Health) on the left, detail with
stats and a syntax-highlighted code preview on the right. Open a finding in
your `$EDITOR`, fix it, and vallow re-runs fallow when you return.

## Requirements

- Go 1.22+ (to build)
- The [fallow](https://docs.fallow.tools) CLI v3 on your PATH:

  ```sh
  npm install -g fallow     # or: cargo install fallow
  ```

- A JS/TS project with a `package.json` to analyze

## Install

```sh
git clone https://github.com/xeind/vallow && cd vallow
go install .
```

`go install` places the binary in `$GOPATH/bin` (default `~/go/bin`). Make
sure that directory is on your PATH, or point the install somewhere that is:

```sh
GOBIN=~/.local/bin go install .
```

Verify: `vallow -h`.

## Usage

```sh
cd your-ts-project
vallow                    # runs fallow, opens the TUI
vallow --root ~/dev/app   # analyze another directory
vallow --input report.json   # view a saved `fallow --format json` report
```

Extra args after `--` pass through to fallow:

```sh
vallow -- --production               # exclude test/dev files
vallow -- --changed-since main       # only findings your branch introduced
```

On quit, vallow prints how many findings you fixed that session.

## Keys

| Key | Action |
|---|---|
| `1` `2` `3`, `tab`/`shift+tab` | focus panel (Dead Code / Dupes / Health) |
| `h`/`l`, `←`/`→` | previous/next group (`K`/`J` do the same) |
| `j`/`k`, `ctrl+d`/`ctrl+u`, `g`/`G` | move findings |
| `enter` | open finding in `$EDITOR` at line |
| `space` | expand/collapse a clone's tree (Dupes): its locations, each with the components/functions the duplicated block sits inside |
| `[` / `]` | scroll the code preview |
| `a` | action menu for the finding (`s` suppress · `o` open · `y` copy) |
| `s` | suppress: insert the fallow-ignore comment above the line, re-run |
| `y` | copy `path:line` to clipboard |
| `/` | filter the focused panel's findings, `esc` clears |
| `r` | re-run fallow |
| `?` | help |
| `q`, `ctrl+c` | quit |

Closing a terminal editor (vim/nvim/helix) auto re-runs fallow to verify your
fix; the status bar shows the delta (`refreshed in 340ms · 3 fixed 🎉`).

## Themes

```sh
vallow                        # default: nightingale (palette from nightingale.nvim)
vallow --theme github-dark
vallow --theme auto           # adapt to the terminal's own ANSI palette
export VALLOW_THEME=github-dark   # or set a default
```

`auto` uses the terminal's own ANSI colors (UI and syntax) so vallow matches
whatever theme your shell runs — at the cost of surface depth (ANSI has no
soft background shades). Fixed themes live in `internal/ui/theme.go` — one
struct of hex values covering UI chrome and syntax highlighting; add a theme
by adding an entry to the map.

## Optional: tmux popup

Open vallow in a floating popup over any project, lazygit-style. Add to your
tmux config (`~/.config/tmux/tmux.conf`):

```tmux
# Display vallow
bind -r F display-popup -d '#{pane_current_path}' -w80% -h80% -E vallow
```

Reload with `tmux source ~/.config/tmux/tmux.conf`, then `prefix + F` inside
any project pane. The popup runs vallow against that pane's directory and
closes when you quit.

If the popup reports `command not found`, tmux's shell is missing your Go bin
directory — use the absolute path in the binding, e.g.
`-E ~/go/bin/vallow`.

## Development

```sh
go build -o vallow .   # local binary
go test ./...
```

Git hooks live in `.githooks/` (enable once per clone with
`git config core.hooksPath .githooks`):

- **pre-commit** — `gofmt -w` on staged Go files, auto re-staged
- **pre-push** — fails on unformatted files, `go vet`, or failing tests
