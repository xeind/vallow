package ui

import (
	"strings"

	"github.com/charmbracelet/lipgloss"
)

// hint is one keybinding badge in the footer: a keycap chip plus a word.
type hint struct{ key, word string }

// hints returns the footer bindings for the current state — noodle-style:
// only what applies right now.
func (m Model) hints() []hint {
	switch {
	case m.showHelp:
		return []hint{{"esc", "close"}, {"?", "close"}, {"q", "quit"}}
	case m.filtering:
		return []hint{{"↵", "keep"}, {"esc", "clear"}}
	}
	common := []hint{{"tab", "switch"}, {"h/l", "group"}, {"j/k", "move"},
		{"/", "filter"}, {"r", "refresh"}, {"?", "help"}, {"q", "quit"}}
	if m.drillRows != nil {
		return append([]hint{{"↵", "open"}, {"esc", "back"}}, common...)
	}
	if sel := m.selected(); sel != nil {
		if len(sel.locs) > 0 {
			return append([]hint{{"↵", "locations"}}, common...)
		}
		return append([]hint{{"↵", "open"}}, common...)
	}
	return common
}

// renderHints draws hints as badge chips, dropping trailing ones that don't fit.
func renderHints(hints []hint, maxW int) string {
	var parts []string
	used := 0
	for _, h := range hints {
		chip := sKeycap.Render(" "+h.key+" ") + " " + sKeyDesc.Render(h.word)
		w := lipgloss.Width(chip) + 2
		if used+w > maxW {
			break
		}
		parts = append(parts, chip)
		used += w
	}
	return strings.Join(parts, "  ")
}
