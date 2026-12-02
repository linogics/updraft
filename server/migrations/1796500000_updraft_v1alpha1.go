// Package migrations creates the storage of the updraft spec. Every collection is closed (superuser only),
// the Connect handlers run as the server and check ownership and club membership in code.
package migrations

import (
	"github.com/pocketbase/pocketbase/core"
)

func init() {
	core.AppMigrations.Register(func(app core.App) error {
		users, err := app.FindCollectionByNameOrId("users")
		if err != nil {
			return err
		}
		// Accounts come from the admin, the seed, or SignUp when UPDRAFT_SIGNUP is true.
		users.CreateRule = nil
		if err := app.Save(users); err != nil {
			return err
		}

		rel := func(name, coll string) *core.RelationField {
			return &core.RelationField{Name: name, Required: true, CollectionId: coll, CascadeDelete: true, MaxSelect: 1}
		}
		add := func(c *core.Collection, idx ...string) error {
			c.Indexes = idx
			return app.Save(c)
		}

		// One counter per account and per club. The record id is the id of the user or club.
		counters := core.NewBaseCollection("counters")
		counters.Fields.Add(&core.NumberField{Name: "n", OnlyInt: true})
		if err := add(counters); err != nil {
			return err
		}

		items := core.NewBaseCollection("items")
		items.Fields.Add(
			rel("owner", users.Id),
			&core.TextField{Name: "coll", Required: true, Max: 20},
			&core.TextField{Name: "iid", Required: true, Max: 200},
			&core.NumberField{Name: "seq", OnlyInt: true},
			&core.BoolField{Name: "deleted"},
			&core.JSONField{Name: "data", MaxSize: 1100000},
			&core.JSONField{Name: "times", MaxSize: 1048576},
		)
		if err := add(items,
			"CREATE UNIQUE INDEX idx_items_owner_coll_iid ON items (owner, coll, iid)",
			"CREATE INDEX idx_items_owner_coll_seq ON items (owner, coll, seq)"); err != nil {
			return err
		}

		// Track files live apart from the items, so a feed never loads them.
		tracks := core.NewBaseCollection("tracks")
		tracks.Fields.Add(
			rel("owner", users.Id),
			&core.TextField{Name: "flight", Required: true, Max: 200},
			&core.TextField{Name: "kind", Required: true, Max: 20},
			&core.TextField{Name: "name", Max: 500},
			&core.TextField{Name: "mime", Max: 200},
			&core.FileField{Name: "file", Required: true, MaxSelect: 1, MaxSize: 104857600, Protected: true},
		)
		if err := add(tracks, "CREATE UNIQUE INDEX idx_tracks_owner_flight_kind ON tracks (owner, flight, kind)"); err != nil {
			return err
		}

		clubs := core.NewBaseCollection("clubs")
		clubs.Fields.Add(
			&core.TextField{Name: "name", Required: true, Max: 200},
			&core.TextField{Name: "description", Max: 2000},
		)
		if err := add(clubs); err != nil {
			return err
		}

		members := core.NewBaseCollection("club_members")
		members.Fields.Add(
			rel("club", clubs.Id),
			rel("user", users.Id),
			&core.SelectField{Name: "role", Required: true, MaxSelect: 1, Values: []string{"member", "admin", "owner"}},
			&core.AutodateField{Name: "created", OnCreate: true},
		)
		if err := add(members, "CREATE UNIQUE INDEX idx_club_members_club_user ON club_members (club, user)"); err != nil {
			return err
		}

		// One row per shared flight and club. The row id is the opaque key of the club feed.
		// The owner is plain text, so the row outlives the account and the feed shows its tombstone.
		entries := core.NewBaseCollection("club_entries")
		entries.Fields.Add(
			rel("club", clubs.Id),
			&core.TextField{Name: "owner", Required: true, Max: 50},
			&core.TextField{Name: "flight", Required: true, Max: 200},
			&core.NumberField{Name: "seq", OnlyInt: true},
			&core.BoolField{Name: "deleted"},
			&core.JSONField{Name: "summary", MaxSize: 16384},
			&core.BoolField{Name: "hasTrack"},
			&core.BoolField{Name: "allowOriginal"},
		)
		if err := add(entries,
			"CREATE UNIQUE INDEX idx_club_entries_club_owner_flight ON club_entries (club, owner, flight)",
			"CREATE INDEX idx_club_entries_club_seq ON club_entries (club, seq)"); err != nil {
			return err
		}

		invites := core.NewBaseCollection("invites")
		invites.Fields.Add(
			rel("club", clubs.Id),
			&core.TextField{Name: "token", Required: true, Max: 100},
			&core.DateField{Name: "expires", Required: true},
		)
		return add(invites, "CREATE UNIQUE INDEX idx_invites_token ON invites (token)")
	}, func(app core.App) error {
		for _, n := range []string{"invites", "club_entries", "club_members", "clubs", "tracks", "items", "counters"} {
			c, err := app.FindCollectionByNameOrId(n)
			if err != nil {
				return err
			}
			if err := app.Delete(c); err != nil {
				return err
			}
		}
		users, err := app.FindCollectionByNameOrId("users")
		if err != nil {
			return err
		}
		empty := ""
		users.CreateRule = &empty
		return app.Save(users)
	})
}
