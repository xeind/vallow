package ui

import "github.com/charmbracelet/lipgloss"

// GitHub Dark (default) palette — UI chrome and the chroma code style
// (highlight.go) both draw from these constants.
const (
	hexAccent  = "#58a6ff" // focus, headers, active borders
	hexSel     = "#1f6feb" // selection background
	hexOnSel   = "#ffffff"
	hexText    = "#e6edf3"
	hexDim     = "#8b949e"
	hexFaint   = "#30363d"
	hexSurface = "#161b22" // raised rows, tables
	hexGood    = "#3fb950"
	hexWarn    = "#d29922"
	hexBad     = "#f85149"

	// syntax (GitHub Dark scale)
	hexKeyword = "#ff7b72"
	hexString  = "#a5d6ff"
	hexFunc    = "#d2a8ff"
	hexTag     = "#7ee787"
	hexConst   = "#79c0ff"
)

var (
	cAccent  = lipgloss.Color(hexAccent)
	cSel     = lipgloss.Color(hexSel)
	cOnSel   = lipgloss.Color(hexOnSel)
	cText    = lipgloss.Color(hexText)
	cDim     = lipgloss.Color(hexDim)
	cFaint   = lipgloss.Color(hexFaint)
	cSurface = lipgloss.Color(hexSurface)
	cGood    = lipgloss.Color(hexGood)
	cWarn    = lipgloss.Color(hexWarn)
	cBad     = lipgloss.Color(hexBad)

	sTabActive = lipgloss.NewStyle().Bold(true).
			Foreground(cOnSel).Background(cSel).Padding(0, 1)
	sTab = lipgloss.NewStyle().Foreground(cDim).Padding(0, 1)

	sTitle  = lipgloss.NewStyle().Foreground(cText)
	sHeader = lipgloss.NewStyle().Bold(true).Foreground(cAccent)
	sDim    = lipgloss.NewStyle().Foreground(cDim)
	sFaint  = lipgloss.NewStyle().Foreground(cFaint)
	sAccent = lipgloss.NewStyle().Foreground(cAccent)
	sGood   = lipgloss.NewStyle().Foreground(cGood)
	sWarn   = lipgloss.NewStyle().Foreground(cWarn)
	sBad    = lipgloss.NewStyle().Foreground(cBad)

	// cursor row: GitHub selection blue, white text
	sSelected = lipgloss.NewStyle().Bold(true).
			Foreground(cOnSel).Background(cSel)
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
	default:
		return sDim
	}
}
