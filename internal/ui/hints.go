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
	// keep it short: movement is taught by the panels themselves, the rest
	// lives behind ?. Only next-likely actions earn a chip.
	common := []hint{{"/", "filter"}}
	if !m.loading {
		common = append(common, hint{"r", "refresh"})
	}
	common = append(common, hint{"?", "help"})
	if sel := m.selected(); sel != nil {
		if sel.fp != "" {
			// on a clone tree, space is the key worth teaching
			word := "expand"
			if m.expanded[sel.fp] {
				word = "collapse"
			}
			return append([]hint{{"↵", "open"}, {"␣", word}, {"a", "actions"}}, common...)
		}
		return append([]hint{{"↵", "open"}, {"a", "actions"}}, common...)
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
