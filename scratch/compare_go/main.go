// Prints Go v1's finding counts for a saved fallow report, so the
// TypeScript parser can be checked against it.
// Usage: go run ./scratch/compare_go <report.json>
package main

import (
	"fmt"
	"os"

	"github.com/xeind/vallow/internal/fallow"
)

func main() {
	r, err := fallow.LoadFile(os.Args[1])
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	fmt.Printf("dead-code=%d clone=%d complexity=%d hotspot=%d target=%d\n",
		len(r.DeadCode), len(r.Clones), len(r.Complex), len(r.Hotspots), len(r.Targets))
}
