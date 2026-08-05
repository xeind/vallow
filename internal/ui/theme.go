package ui

import "github.com/charmbracelet/lipgloss"

// Posting-style semantic palette: one accent for focus/cursor, a primary for
// structure, surface for raised elements. Terminal bg stays untouched.
var (
	cAccent  = lipgloss.Color("#FF5F1F") // focus, cursor, active tab
	cPrimary = lipgloss.Color("#4E78C4") // group headers, structure
	cOnAcc   = lipgloss.Color("#14100C") // text on accent bg
	cText    = lipgloss.Color("#D8D8D8")
	cDim     = lipgloss.Color("#6B6B6B")
	cFaint   = lipgloss.Color("#3A3A3A")
	cSurface = lipgloss.Color("#23272F") // raised rows, tables
	cGood    = lipgloss.Color("#7FB069")
	cWarn    = lipgloss.Color("#E6B450")
	cBad     = lipgloss.Color("#E05252")

	sTabActive = lipgloss.NewStyle().Bold(true).
			Foreground(cOnAcc).Background(cAccent).Padding(0, 1)
	sTab = lipgloss.NewStyle().Foreground(cDim).Padding(0, 1)

	sTitle  = lipgloss.NewStyle().Foreground(cText)
	sHeader = lipgloss.NewStyle().Bold(true).Foreground(cPrimary)
	sDim    = lipgloss.NewStyle().Foreground(cDim)
	sFaint  = lipgloss.NewStyle().Foreground(cFaint)
	sAccent = lipgloss.NewStyle().Foreground(cAccent)
	sGood   = lipgloss.NewStyle().Foreground(cGood)
	sWarn   = lipgloss.NewStyle().Foreground(cWarn)
	sBad    = lipgloss.NewStyle().Foreground(cBad)

	// cursor row: solid accent, dark text — unmissable
	sSelected = lipgloss.NewStyle().Bold(true).
			Foreground(cOnAcc).Background(cAccent)
	sSelectedHdr = lipgloss.NewStyle().Bold(true).
			Foreground(cText).Background(cSurface)

	sTableKey = lipgloss.NewStyle().Foreground(cDim).Width(12)
	sTableVal = lipgloss.NewStyle().Foreground(cText)
	sTableBox = lipgloss.NewStyle().Background(cSurface).Padding(0, 1)

	sKeycap  = lipgloss.NewStyle().Foreground(cAccent)
	sKeyDesc = lipgloss.NewStyle().Foreground(cDim)
	sHitLine = lipgloss.NewStyle().Bold(true).Foreground(cAccent)
)

func severityStyle(sev string) lipgloss.Style {
	switch sev {
	case "critical", "high", "severe", "both", "crap":
		return sBad
	case "moderate", "medium", "cyclomatic", "cognitive":
		return sWarn
	case "":
		return sDim
	default:
		return sDim
	}
}
