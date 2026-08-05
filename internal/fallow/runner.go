package fallow

import (
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"strings"
)

// deadCodeKeys maps top-level snake_case array names to a human label used
// when the finding itself lacks a name.
var deadCodeKeys = []string{
	"unused_exports",
	"unused_types",
	"unused_enum_members",
	"unused_class_members",
	"unused_files",
	"unused_dependencies",
	"unused_dev_dependencies",
	"unused_optional_dependencies",
	"unresolved_imports",
	"unlisted_dependencies",
	"duplicate_exports",
	"circular_dependencies",
	"boundary_violations",
	"re_export_cycles",
	"stale_suppressions",
	"private_type_leaks",
	// v3 additions
	"type_only_dependencies",
	"test_only_dependencies",
	"dev_dependencies_in_production",
	"policy_violations",
	"boundary_coverage_violations",
	"boundary_call_violations",
	"unused_catalog_entries",
	"empty_catalog_groups",
	"unresolved_catalog_references",
	"unused_dependency_overrides",
	"misconfigured_dependency_overrides",
	"invalid_client_exports",
	"mixed_client_server_barrels",
	"misplaced_directives",
	"route_collisions",
	"dynamic_segment_name_conflicts",
}

type rawFinding struct {
	Path             string   `json:"path"`
	Line             int      `json:"line"`
	Kind             string   `json:"kind"`
	ExportName       string   `json:"export_name"`
	PackageName      string   `json:"package_name"`
	Specifier        string   `json:"specifier"`
	ImportPath       string   `json:"import_path"`
	BoundaryName     string   `json:"boundary_name"`
	Cycle            []string `json:"cycle"`
	Files            []string `json:"files"`
	UsedInWorkspaces []string `json:"used_in_workspaces"`
	Actions          []Action `json:"actions"`
}

type combined struct {
	Kind      string          `json:"kind"`
	Version   string          `json:"version"`
	ElapsedMs int             `json:"elapsed_ms"`
	Check     json.RawMessage `json:"check"`       // v3
	DeadCode  json.RawMessage `json:"dead_code"`   // v2
	DupesV3   json.RawMessage `json:"dupes"`       // v3
	Dupes     json.RawMessage `json:"duplication"` // v2
	Health    json.RawMessage `json:"health"`
}

type dupesOut struct {
	CloneGroups []CloneGroup `json:"clone_groups"`
}

type healthOut struct {
	Findings    []Complexity `json:"findings"`
	Hotspots    []Hotspot    `json:"hotspots"`
	Targets     []Target     `json:"targets"`
	HealthScore *HealthScore `json:"health_score"`
}

// Run executes fallow against root and parses the combined report.
func Run(cmd string, root string, extraArgs []string) (*Report, error) {
	args := append([]string{"--format", "json", "--quiet", "--root", root}, extraArgs...)
	out, err := exec.Command(cmd, args...).Output()
	if err != nil {
		msg := err.Error()
		if ee, ok := err.(*exec.ExitError); ok && len(ee.Stderr) > 0 {
			msg = strings.TrimSpace(string(ee.Stderr))
		}
		// fallow exits non-zero with --fail-on-issues; only treat as an
		// error when we got no JSON back.
		if len(out) == 0 {
			return nil, fmt.Errorf("fallow: %s", msg)
		}
	}
	return Parse(out)
}

// LoadFile parses a saved fallow JSON report (mainly for development).
func LoadFile(path string) (*Report, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	return Parse(data)
}

func Parse(data []byte) (*Report, error) {
	var env combined
	if err := json.Unmarshal(data, &env); err != nil {
		return nil, fmt.Errorf("parse fallow output: %w", err)
	}
	r := &Report{Version: env.Version, ElapsedMs: env.ElapsedMs}

	deadCode := env.Check
	if len(deadCode) == 0 {
		deadCode = env.DeadCode
	}
	if len(deadCode) > 0 {
		var sections map[string]json.RawMessage
		if err := json.Unmarshal(deadCode, &sections); err != nil {
			return nil, fmt.Errorf("parse dead_code: %w", err)
		}
		for _, key := range deadCodeKeys {
			raw, ok := sections[key]
			if !ok {
				continue
			}
			var items []rawFinding
			if err := json.Unmarshal(raw, &items); err != nil {
				continue // tolerate unknown shapes rather than dying
			}
			for _, it := range items {
				r.DeadCode = append(r.DeadCode, flatten(key, it))
			}
		}
	}

	dupes := env.DupesV3
	if len(dupes) == 0 {
		dupes = env.Dupes
	}
	if len(dupes) > 0 {
		var d dupesOut
		if err := json.Unmarshal(dupes, &d); err == nil {
			r.Clones = d.CloneGroups
		}
	}

	if len(env.Health) > 0 {
		var h healthOut
		if err := json.Unmarshal(env.Health, &h); err == nil {
			r.Complex = h.Findings
			r.Hotspots = h.Hotspots
			r.Targets = h.Targets
			r.Score = h.HealthScore
		}
	}
	return r, nil
}

func flatten(section string, it rawFinding) Finding {
	kind := it.Kind
	if kind == "" || kind == "multi-node" || kind == "self-loop" {
		// v3 omits kind on some finding types; the section name is the
		// real identity (re_export_cycles uses kind for the cycle shape)
		kind = strings.ReplaceAll(section, "_", "-")
	}
	f := Finding{
		Kind:    kind,
		Path:    it.Path,
		Line:    it.Line,
		Actions: it.Actions,
	}
	switch {
	case it.ExportName != "":
		f.Name = it.ExportName
	case it.PackageName != "":
		f.Name = it.PackageName
	case it.Specifier != "":
		f.Name = it.Specifier
	}
	switch section {
	case "circular_dependencies":
		f.Detail = strings.Join(it.Cycle, " → ")
	case "re_export_cycles":
		f.Detail = strings.Join(it.Files, " → ")
		if f.Path == "" && len(it.Files) > 0 {
			f.Path = it.Files[0]
		}
	case "boundary_violations":
		f.Detail = fmt.Sprintf("%s ⇒ %s", it.BoundaryName, it.ImportPath)
	}
	if len(it.UsedInWorkspaces) > 0 {
		f.Detail = "used in: " + strings.Join(it.UsedInWorkspaces, ", ")
	}
	return f
}
