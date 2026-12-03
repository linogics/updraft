package migrations

import (
	"github.com/pocketbase/pocketbase/core"
)

// The size of a track file in bytes, so the usage of an account is one query.
func init() {
	core.AppMigrations.Register(func(app core.App) error {
		tracks, err := app.FindCollectionByNameOrId("tracks")
		if err != nil {
			return err
		}
		tracks.Fields.Add(&core.NumberField{Name: "size", OnlyInt: true})
		return app.Save(tracks)
	}, func(app core.App) error {
		tracks, err := app.FindCollectionByNameOrId("tracks")
		if err != nil {
			return err
		}
		tracks.Fields.RemoveByName("size")
		return app.Save(tracks)
	})
}
