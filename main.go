package main

import (
	"flag"
	"fmt"
	"os"
	"path/filepath"

	tea "github.com/charmbracelet/bubbletea"

	"github.com/xeind/vallow/internal/fallow"
	"github.com/xeind/vallow/internal/ui"
)

func main() {
	root := flag.String("root", ".", "project root to analyze")
	cmd := flag.String("fallow", "fallow", "fallow executable")
	input := flag.String("input", "", "read a saved fallow JSON report instead of running fallow")
	themeDefault := os.Getenv("VALLOW_THEME")
	if themeDefault == "" {
		themeDefault = "nightingale"
	}
	theme := flag.String("theme", themeDefault, "color theme (nightingale, github-dark, auto)")
	flag.Parse()

	if err := ui.SetTheme(*theme); err != nil {
		fmt.Fprintln(os.Stderr, "vallow:", err)
		os.Exit(1)
	}

	if abs, err := filepath.Abs(*root); err == nil {
		*root = abs
	}

	var (
		report *fallow.Report
		err    error
	)
	if *input != "" {
		report, err = fallow.LoadFile(*input)
	} else {
		fmt.Fprintln(os.Stderr, "running fallow…")
		report, err = fallow.Run(*cmd, *root, flag.Args())
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "vallow:", err)
		os.Exit(1)
	}

	m := ui.New(*root, *cmd, flag.Args(), report)
	final, err := tea.NewProgram(m, tea.WithAltScreen()).Run()
	if err != nil {
		fmt.Fprintln(os.Stderr, "vallow:", err)
		os.Exit(1)
	}
	if fm, ok := final.(ui.Model); ok {
		fmt.Print(fm.SessionSummary())
	}
}
