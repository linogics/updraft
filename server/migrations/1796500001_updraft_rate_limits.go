package migrations

import (
	"github.com/pocketbase/pocketbase/core"
)

// PocketBase ships its rate limiter disabled, so turn it on to throttle login guessing.
// Behind the required reverse proxy every request comes from the proxy, so the client IP is read from the last
// X-Forwarded-For entry, which the proxy appends. The updraft auth routes have their own limit in the handlers.
func init() {
	core.AppMigrations.Register(func(app core.App) error {
		s := app.Settings()
		s.RateLimits.Enabled = true
		s.TrustedProxy.Headers = []string{"X-Forwarded-For"}
		s.TrustedProxy.UseLeftmostIP = false
		return app.Save(s)
	}, func(app core.App) error {
		s := app.Settings()
		s.RateLimits.Enabled = false
		s.TrustedProxy.Headers = nil
		return app.Save(s)
	})
}
