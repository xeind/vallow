# vallow

Lazygit-style TUI for [fallow](https://docs.fallow.tools) findings — dead code,
duplicates, and health for JS/TS projects. Successor to
[vallow.nvim](https://github.com/xeind/vallow.nvim), no Neovim required.

## Run

```sh
cd your-ts-project
vallow                 # runs fallow, opens the TUI
vallow --root ~/dev/app
vallow --input report.json   # view a saved `fallow --format json` report
```

Extra args after the flags pass through to fallow: `vallow --root . -- --production`.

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

## Keys

| Key | Action |
|---|---|
| `1` `2` `3`, `tab`/`shift+tab` | focus panel (Dead Code / Dupes / Health) |
| `h`/`l`, `←`/`→` | previous/next group (`K`/`J` do the same) |
| `j`/`k`, `ctrl+d`/`ctrl+u`, `g`/`G` | move findings |
| `enter` | open finding in `$EDITOR` at line (on a dupe: drill into locations) |
| `L` / `H` | enter / leave a clone's locations |
| `[` / `]` | scroll the code preview |
| `y` | copy `path:line` to clipboard |
| `/` | filter findings in the active group, `esc` clears |
| `r` | re-run fallow |
| `?` | help |
| `q`, `ctrl+c` | quit |

## Build

```sh
go build -o vallow .     # local binary
go install .             # installs to ~/go/bin — add it to PATH for tmux
```

Requires the `fallow` CLI (v3) on PATH: `npm i -g fallow`.

## Git hooks

Hooks live in `.githooks/` (enabled via `git config core.hooksPath .githooks`,
already set locally; re-run after a fresh clone):

- **pre-commit** — `gofmt -w` on staged Go files, auto re-staged
- **pre-push** — fails on unformatted files, `go vet`, or failing tests

## tmux popup

Same pattern as the lazygit binding in `~/.config/tmux/tmux.conf`
(`prefix + g`). Add `prefix + F` for vallow:

```tmux
# Display vallow
bind -r F display-popup -d '#{pane_current_path}' -w90% -h90% -E vallow
```

Reload with `tmux source ~/.config/tmux/tmux.conf`. The popup runs vallow
against the pane's current directory, so open it from inside the project.
