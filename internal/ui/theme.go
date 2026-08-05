package ui

import "github.com/charmbracelet/lipgloss"

// Restrained palette: near-mono chrome, one accent.
var (
	cAccent = lipgloss.Color("#FF5F1F") // signal orange
	cText   = lipgloss.Color("#D8D8D8")
	cDim    = lipgloss.Color("#6B6B6B")
	cFaint  = lipgloss.Color("#3A3A3A")
	cGood   = lipgloss.Color("#7FB069")
	cWarn   = lipgloss.Color("#E6B450")
	cBad    = lipgloss.Color("#E05252")

	sTabActive = lipgloss.NewStyle().Bold(true).Foreground(cAccent).Padding(0, 1)
	sTab       = lipgloss.NewStyle().Foreground(cDim).Padding(0, 1)
	sTitle     = lipgloss.NewStyle().Bold(true).Foreground(cText)
	sDim       = lipgloss.NewStyle().Foreground(cDim)
	sFaint     = lipgloss.NewStyle().Foreground(cFaint)
	sAccent    = lipgloss.NewStyle().Foreground(cAccent)
	sGood      = lipgloss.NewStyle().Foreground(cGood)
	sWarn      = lipgloss.NewStyle().Foreground(cWarn)
	sBad       = lipgloss.NewStyle().Foreground(cBad)

	sSelected = lipgloss.NewStyle().Bold(true).Foreground(cText).
			Background(lipgloss.Color("#2A2A2A"))
	sPaneBorder = lipgloss.NewStyle().Border(lipgloss.RoundedBorder()).
			BorderForeground(cFaint)
	sPaneBorderFocus = lipgloss.NewStyle().Border(lipgloss.RoundedBorder()).
				BorderForeground(cAccent)
	sKeyBar  = lipgloss.NewStyle().Foreground(cDim)
	sHitLine = lipgloss.NewStyle().Bold(true).Foreground(cAccent)
)

func severityStyle(sev string) lipgloss.Style {
	switch sev {
	case "high", "severe", "both", "crap":
		return sBad
	case "moderate", "medium", "cyclomatic", "cognitive":
		return sWarn
	default:
		return sDim
	}
}
