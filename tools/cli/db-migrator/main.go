// Command dbmigrate quản lý schema migration forward-only: build artifact,
// lint lifecycle, plan, migrate và status.
package main

import (
	"os"

	"ecoma.io/tools/cli/db-migrator/internal/cli"
)

func main() {
	os.Exit(cli.Run(os.Args[1:], os.Stdout, os.Stderr))
}
