package ui

import (
	"strings"

	"github.com/charmbracelet/lipgloss"
)

// panel draws a rounded-border box with the title embedded in the top border
// and an optional footer embedded bottom-right — lazygit style.
//
//	╭─ Findings ────────────╮
//	│ …                     │
//	╰──────────────── 3/41 ─╯
func panel(title, hint, footer, content string, w, h int, focused bool) string {
	if w < 4 || h < 2 {
		return ""
	}
	border := sFaint
	titleStyle := sDim
	if focused {
		border = sAccent
		titleStyle = lipgloss.NewStyle().Bold(true).Foreground(cAccent)
	}
	innerW, innerH := w-2, h-2

	titleSeg := " " + titleStyle.Render(title) + " "
	if hint != "" {
		titleSeg += sDim.Render(hint) + " "
	}
	fill := innerW - 1 - lipgloss.Width(titleSeg)
	if fill < 0 {
		titleSeg = ""
		fill = innerW - 1
	}
	topBar := border.Render("╭─") + titleSeg + border.Render(strings.Repeat("─", fill)+"╮")

	bottom := ""
	if footer != "" {
		bottom = " " + footer + " ─"
	}
	bfill := innerW - lipgloss.Width(bottom)
	if bfill < 0 {
		bottom = ""
		bfill = innerW
	}
	bottomBar := border.Render("╰"+strings.Repeat("─", bfill)) + sDim.Render(bottom) + border.Render("╯")

	body := lipgloss.NewStyle().
		Width(innerW).Height(innerH).
		MaxWidth(innerW).MaxHeight(innerH).
		Render(content)
	lines := strings.Split(body, "\n")
	var b strings.Builder
	b.WriteString(topBar)
	b.WriteString("\n")
	for i := 0; i < innerH; i++ {
		line := ""
		if i < len(lines) {
			line = lines[i]
		}
		pad := innerW - lipgloss.Width(line)
		if pad < 0 {
			pad = 0
		}
		b.WriteString(border.Render("│"))
		b.WriteString(line)
		b.WriteString(strings.Repeat(" ", pad))
		b.WriteString(border.Render("│"))
		b.WriteString("\n")
	}
	b.WriteString(bottomBar)
	return b.String()
}
