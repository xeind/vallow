package ui

import (
	"fmt"
	"sort"

	"github.com/charmbracelet/lipgloss"
)

// Theme is the full color contract: UI chrome roles plus the syntax scale the
// code preview uses. Values are hex strings, or ANSI palette indexes ("0"-"15")
// when ANSI is set — those inherit the user's terminal theme.
type Theme struct {
	ANSI    bool   // UI uses the terminal's own 16-color palette
	Accent  string // focus, headers, active borders
	Sel     string // selection background
	OnSel   string // text on selection
	Text    string
	Dim     string
	Faint   string
	Surface string // raised rows, tables
	Good    string
	Warn    string
	Bad     string

	// syntax
	Keyword string
	String  string
	Func    string
	Tag     string
	Const   string

	// area identity colors: Dead Code / Dupes / Health panels
	AreaDead   string
	AreaDupes  string
	AreaHealth string
}

var themes = map[string]Theme{
	// adapts to the terminal's own palette, like most well-behaved TUIs.
	// Syntax hexes are primaries so the terminal16 formatter maps them onto
	// the shell's ANSI slots.
	"auto": {
		ANSI:    true,
		Accent:  "4",  // terminal blue
		Sel:     "4",  // selection: blue bg
		OnSel:   "15", // bright white
		Text:    "",   // terminal default foreground
		Dim:     "8",  // bright black
		Faint:   "8",
		Surface: "0",
		Good:    "2",
		Warn:    "3",
		Bad:     "1",
		Keyword: "#800080", // → ANSI magenta
		String:  "#008000", // → green
		Func:    "#000080", // → blue
		Tag:     "#008080", // → cyan
		Const:   "#808000", // → yellow

		AreaDead:   "3", // yellow
		AreaDupes:  "5", // magenta
		AreaHealth: "6", // cyan
	},
	// palette from nightingale.nvim (lua/nightingale/colors.lua)
	"nightingale": {
		Accent:  "#85a8da", // blue (functions)
		Sel:     "#283c57", // visualSelection
		OnSel:   "#DCD7BA",
		Text:    "#DCD7BA", // fg2
		Dim:     "#909398", // gray3
		Faint:   "#363636", // bg4
		Surface: "#2a2a2a", // bg3
		Good:    "#89c471", // green2
		Warn:    "#FF9E3B", // warning
		Bad:     "#e14c4c", // red2
		Keyword: "#a584c0", // purple, control flow
		String:  "#98BB6C", // green
		Func:    "#85a8da", // blue
		Tag:     "#769acc", // blue2
		Const:   "#f5a284", // orange

		AreaDead:   "#f5a284", // orange
		AreaDupes:  "#a584c0", // purple
		AreaHealth: "#89c471", // green2
	},
	"github-dark": {
		Accent:  "#58a6ff",
		Sel:     "#1f6feb",
		OnSel:   "#ffffff",
		Text:    "#e6edf3",
		Dim:     "#8b949e",
		Faint:   "#30363d",
		Surface: "#161b22",
		Good:    "#3fb950",
		Warn:    "#d29922",
		Bad:     "#f85149",
		Keyword: "#ff7b72",
		String:  "#a5d6ff",
		Func:    "#d2a8ff",
		Tag:     "#7ee787",
		Const:   "#79c0ff",

		AreaDead:   "#db6d28", // gh orange
		AreaDupes:  "#d2a8ff", // purple
		AreaHealth: "#7ee787", // green
	},
}

const defaultTheme = "nightingale"

// ThemeNames lists available themes, sorted.
func ThemeNames() []string {
	names := make([]string, 0, len(themes))
	for n := range themes {
		names = append(names, n)
	}
	sort.Strings(names)
	return names
}

// SetTheme switches every style in the package. Call before the program starts.
func SetTheme(name string) error {
	t, ok := themes[name]
	if !ok {
		return fmt.Errorf("unknown theme %q (available: %v)", name, ThemeNames())
	}
	apply(t)
	return nil
}

func init() { apply(themes[defaultTheme]) }

// Package-level colors and styles, rebuilt by apply().
var (
	cAccent, cSel, cOnSel, cText, cDim, cFaint, cSurface, cGood, cWarn, cBad lipgloss.Color

	cAreas [3]lipgloss.Color // Dead Code, Dupes, Health identity colors

	// clone identity palette, cycled by clone index so each dupe tree reads
	// as one unit — reuses the theme's syntax hues, no new theme fields
	cIdentity [5]lipgloss.Color

	sTabActive, sTab, sTitle, sHeader, sDim, sFaint, sAccent, sGood, sWarn, sBad,
	sSelected, sSelectedHdr, sTableKey, sTableVal, sTableBox, sKeycap, sKeyDesc,
	sHitLine lipgloss.Style
)

func apply(t Theme) {
	cAccent = lipgloss.Color(t.Accent)
	cSel = lipgloss.Color(t.Sel)
	cOnSel = lipgloss.Color(t.OnSel)
	cText = lipgloss.Color(t.Text)
	cDim = lipgloss.Color(t.Dim)
	cFaint = lipgloss.Color(t.Faint)
	cSurface = lipgloss.Color(t.Surface)
	cGood = lipgloss.Color(t.Good)
	cWarn = lipgloss.Color(t.Warn)
	cBad = lipgloss.Color(t.Bad)
	cAreas = [3]lipgloss.Color{
		lipgloss.Color(t.AreaDead),
		lipgloss.Color(t.AreaDupes),
		lipgloss.Color(t.AreaHealth),
	}
	cIdentity = [5]lipgloss.Color{
		lipgloss.Color(t.Func),
		lipgloss.Color(t.Keyword),
		lipgloss.Color(t.Const),
		lipgloss.Color(t.Tag),
		lipgloss.Color(t.String),
	}

	sTabActive = lipgloss.NewStyle().Bold(true).Foreground(cOnSel).Background(cSel).Padding(0, 1)
	sTab = lipgloss.NewStyle().Foreground(cDim).Padding(0, 1)

	sTitle = lipgloss.NewStyle().Foreground(cText)
	sHeader = lipgloss.NewStyle().Bold(true).Foreground(cAccent)
	sDim = lipgloss.NewStyle().Foreground(cDim)
	sFaint = lipgloss.NewStyle().Foreground(cFaint)
	sAccent = lipgloss.NewStyle().Foreground(cAccent)
	sGood = lipgloss.NewStyle().Foreground(cGood)
	sWarn = lipgloss.NewStyle().Foreground(cWarn)
	sBad = lipgloss.NewStyle().Foreground(cBad)

	// cursor row: selection bg, readable text
	sSelected = lipgloss.NewStyle().Bold(true).Foreground(cOnSel).Background(cSel)
	sSelectedHdr = lipgloss.NewStyle().Bold(true).Foreground(cText).Background(cSurface)

	// nested styles must carry the surface bg themselves — lipgloss does not
	// propagate the box bg into pre-styled substrings
	sTableKey = lipgloss.NewStyle().Foreground(cDim).Background(cSurface).Width(12)
	sTableVal = lipgloss.NewStyle().Foreground(cText).Background(cSurface)
	sTableBox = lipgloss.NewStyle().Background(cSurface).Padding(0, 1)

	// keycap badge: key on a raised chip, word plain — noodle-style hints
	sKeycap = lipgloss.NewStyle().Foreground(cAccent).Background(cSurface).Bold(true)
	sKeyDesc = lipgloss.NewStyle().Foreground(cDim)
	sHitLine = lipgloss.NewStyle().Bold(true).Foreground(cAccent)

	vallowStyle = buildChromaStyle(t)
	// ANSI themes render code through the terminal's 16-color palette so
	// syntax adapts to the shell theme too
	if t.ANSI {
		vallowFormatterName = "terminal16"
	} else {
		vallowFormatterName = "terminal16m"
	}
}

// severityRank: 2 = bad, 1 = warn, 0 = none/unknown.
func severityRank(sev string) int {
	switch sev {
	case "critical", "high", "severe", "both", "crap", "all",
		"cognitive_crap", "cyclomatic_crap":
		return 2
	case "moderate", "medium", "cyclomatic", "cognitive":
		return 1
	default:
		return 0
	}
}

// identityStyle colors a clone's tree glyphs and name. i is the row's
// ident field: palette index+1, 0 = no identity.
func identityStyle(i int) lipgloss.Style {
	if i <= 0 {
		return sDim
	}
	return lipgloss.NewStyle().Foreground(cIdentity[(i-1)%len(cIdentity)])
}

func severityStyle(sev string) lipgloss.Style {
	switch severityRank(sev) {
	case 2:
		return sBad
	case 1:
		return sWarn
	default:
		return sDim
	}
}
