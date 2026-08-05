package fallow

import (
	"os"
	"testing"
)

func TestParseCombinedV3(t *testing.T) {
	data, err := os.ReadFile("testdata/combined-v3.json")
	if err != nil {
		t.Fatal(err)
	}
	r, err := Parse(data)
	if err != nil {
		t.Fatal(err)
	}
	if len(r.DeadCode) != 1 {
		t.Fatalf("dead code: got %d findings, want 1", len(r.DeadCode))
	}
	if got := r.DeadCode[0].Name; got != "@astrojs/mdx" {
		t.Errorf("dead code name: got %q", got)
	}
	if len(r.Clones) != 2 {
		t.Fatalf("clones: got %d, want 2", len(r.Clones))
	}
	path, line, end := r.Clones[0].Instances[0].Norm()
	if path == "" || line == 0 || end == 0 {
		t.Errorf("clone instance not normalized: %q %d %d", path, line, end)
	}
	if r.Clones[0].NumLines() == 0 {
		t.Error("clone NumLines is 0")
	}
	if len(r.Complex) != 2 || len(r.Hotspots) != 2 || len(r.Targets) != 1 {
		t.Errorf("health: complex %d hotspots %d targets %d",
			len(r.Complex), len(r.Hotspots), len(r.Targets))
	}
	if r.Hotspots[0].Score == 0 {
		t.Error("hotspot score is 0")
	}
	if r.Targets[0].PriorityLabel() == "" {
		t.Error("target priority label empty")
	}
}
