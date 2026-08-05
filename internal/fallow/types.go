package fallow

import (
	"encoding/json"
	"strings"
)

// Schema v7 — see vallow.nvim/docs/FALLOW_FINDINGS.md (v2 docs; v3 diffs noted inline)

type Action struct {
	Type        string `json:"type"`
	AutoFixable bool   `json:"auto_fixable"`
	Description string `json:"description"`
	Comment     string `json:"comment"`
}

// Finding is a flattened dead-code finding of any kind.
type Finding struct {
	Kind    string
	Path    string
	Line    int
	Name    string // export/package/function/specifier name, if any
	Detail  string // extra context (cycle chain, boundary, workspaces...)
	Actions []Action
}

// Instance of a clone. v3 uses file/start_line/end_line; v2 used path/line/lineEnd.
type Instance struct {
	Path      string `json:"path"`
	Line      int    `json:"line"`
	LineEnd   int    `json:"lineEnd"`
	File      string `json:"file"`
	StartLine int    `json:"start_line"`
	EndLine   int    `json:"end_line"`
}

// Norm returns the path/lines regardless of schema vintage.
func (i Instance) Norm() (path string, line, lineEnd int) {
	path, line, lineEnd = i.Path, i.Line, i.LineEnd
	if i.File != "" {
		path = i.File
	}
	if i.StartLine > 0 {
		line = i.StartLine
	}
	if i.EndLine > 0 {
		lineEnd = i.EndLine
	}
	return
}

type CloneGroup struct {
	Fingerprint   string     `json:"fingerprint"`
	SuggestedName string     `json:"suggested_name"`
	Instances     []Instance `json:"instances"`
	Tokens        int        `json:"tokens"`
	TokenCount    int        `json:"token_count"`
	Lines         int        `json:"lines"`
	LineCount     int        `json:"line_count"`
	Severity      string     `json:"severity"`
	Actions       []Action   `json:"actions"`
}

// NumLines returns the clone length regardless of schema vintage.
func (c CloneGroup) NumLines() int {
	if c.LineCount > 0 {
		return c.LineCount
	}
	return c.Lines
}

type Complexity struct {
	Path       string `json:"path"`
	Name       string `json:"name"`
	Line       int    `json:"line"`
	Cyclomatic int    `json:"cyclomatic"`
	Cognitive  int    `json:"cognitive"`
	LineCount  int    `json:"line_count"`
	Exceeded   string `json:"exceeded"`
}

type Hotspot struct {
	Path              string  `json:"path"`
	Score             float64 `json:"score"`
	Commits           int     `json:"commits"`
	ComplexityDensity float64 `json:"complexity_density"`
	FanIn             int     `json:"fan_in"`
	Trend             string  `json:"trend"`
}

type Target struct {
	Path           string          `json:"path"`
	Recommendation string          `json:"recommendation"`
	Category       string          `json:"category"`
	Priority       json.RawMessage `json:"priority"` // float in v3, string in v2
	Effort         string          `json:"effort"`
}

// PriorityLabel renders priority for display whatever its JSON type.
func (t Target) PriorityLabel() string {
	return strings.Trim(string(t.Priority), `"`)
}

type HealthScore struct {
	Score int    `json:"score"`
	Grade string `json:"grade"`
}

type Report struct {
	Version   string
	ElapsedMs int
	DeadCode  []Finding
	Clones    []CloneGroup
	Complex   []Complexity
	Hotspots  []Hotspot
	Targets   []Target
	Score     *HealthScore
}
