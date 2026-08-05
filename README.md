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

## Keys

| Key | Action |
|---|---|
| `1` `2` `3`, `tab`, `h`/`l` | switch tab (Dead Code / Dupes / Health) |
| `j`/`k`, `ctrl+d`/`ctrl+u`, `g`/`G` | move |
| `enter` | open finding in `$EDITOR` at line |
| `/` | filter, `esc` clears |
| `r` | re-run fallow |
| `?` | help |
| `q` | quit |

## Build

```sh
go build -o vallow .
```

Requires the `fallow` CLI (v3) on PATH: `npm i -g fallow`.
