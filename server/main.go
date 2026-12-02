// Command server is the self-host reference server of updraft. It is PocketBase plus the Connect handlers of the spec.
package main

import (
	"log"

	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/plugins/migratecmd"

	_ "github.com/linogics/updraft/server/migrations"
)

func main() {
	app := pocketbase.New()
	migratecmd.MustRegister(app, app.RootCmd, migratecmd.Config{Automigrate: false})
	newServer(app).register()
	if err := app.Start(); err != nil {
		log.Fatal(err)
	}
}
