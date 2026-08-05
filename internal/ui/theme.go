package ui

import "github.com/charmbracelet/lipgloss"

// One palette, used by both the UI chrome and the chroma code style
// (highlight.go) so the whole app reads as a single theme.
const (
	hexAccent  = "#FF5F1F" // focus, cursor, active tab, keywords
	hexPrimary = "#4E78C4" // group headers, structure, numbers/constants
	hexOnAcc   = "#14100C" // text on accent bg
	hexText    = "#D8D8D8"
	hexDim     = "#6B6B6B"
	hexFaint   = "#3A3A3A"
	hexSurface = "#23272F" // raised rows, tables
	hexGood    = "#7FB069" // success, strings
	hexWarn    = "#E6B450" // warnings, types/attributes
	hexBad     = "#E05252"
)

var (
	cAccent  = lipgloss.Color(hexAccent)
	cPrimary = lipgloss.Color(hexPrimary)
	cOnAcc   = lipgloss.Color(hexOnAcc)
	cText    = lipgloss.Color(hexText)
	cDim     = lipgloss.Color(hexDim)
	cFaint   = lipgloss.Color(hexFaint)
	cSurface = lipgloss.Color(hexSurface)
	cGood    = lipgloss.Color(hexGood)
	cWarn    = lipgloss.Color(hexWarn)
	cBad     = lipgloss.Color(hexBad)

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

	// nested styles must carry the surface bg themselves — lipgloss does not
	// propagate the box bg into pre-styled substrings
	sTableKey = lipgloss.NewStyle().Foreground(cDim).Background(cSurface).Width(12)
	sTableVal = lipgloss.NewStyle().Foreground(cText).Background(cSurface)
	sTableBox = lipgloss.NewStyle().Background(cSurface).Padding(0, 1)

	// keycap badge: key on a raised chip, word plain — noodle-style hints
	sKeycap  = lipgloss.NewStyle().Foreground(cAccent).Background(cSurface).Bold(true)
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
