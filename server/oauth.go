package main

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/auth"
	"github.com/pocketbase/pocketbase/tools/security"
	"golang.org/x/oauth2"
)

// OAuth is off unless the server knows which app origins may receive the token and its own public address.
// The public address is configured, not read from the request, so a forged Host header cannot steer the redirect.
const (
	oauthCookie = "updraft_oauth"
	oauthPath   = "/auth"
	appCallback = "/oauth-callback.html"
)

var appStateRe = regexp.MustCompile(`^[A-Za-z0-9_-]{22,128}$`)

type oauthProvider struct {
	id, label string
	config    core.OAuth2ProviderConfig
}

func appOrigins() []string {
	var out []string
	for _, o := range strings.Split(os.Getenv("UPDRAFT_APP_ORIGINS"), ",") {
		if o = strings.TrimSpace(o); o != "" {
			out = append(out, o)
		}
	}
	return out
}

func publicURL() string {
	u := strings.TrimRight(strings.TrimSpace(os.Getenv("UPDRAFT_PUBLIC_URL")), "/")
	if p, err := url.Parse(u); err != nil || (p.Scheme != "http" && p.Scheme != "https") || p.Host == "" || p.RawQuery != "" || p.Fragment != "" {
		return ""
	}
	return u
}

// oauthProviders lists the providers enabled on the users collection.
func (s *server) oauthProviders() []oauthProvider {
	if len(appOrigins()) == 0 || publicURL() == "" {
		return nil
	}
	oa := mustCollection(s.app, "users").OAuth2
	if !oa.Enabled {
		return nil
	}
	var list []oauthProvider
	for _, c := range oa.Providers {
		p, err := c.InitProvider()
		if err != nil {
			continue // A broken provider config is not offered.
		}
		l := c.DisplayName
		if l == "" {
			l = p.DisplayName()
		}
		list = append(list, oauthProvider{c.Name, l, c})
	}
	return list
}

type oauthSaved struct {
	State    string `json:"state"`
	Verifier string `json:"verifier"`
	Origin   string `json:"origin"`
	AppState string `json:"appState"`
	Provider string `json:"provider"`
}

func (s *server) oauthLimited(e *core.RequestEvent) bool {
	w := s.authRL.wait(e.RealIP())
	if w <= 0 {
		return false
	}
	e.Response.Header().Set("Retry-After", strconv.Itoa(int((w+time.Second-1)/time.Second)))
	return true
}

// oauthRedirect starts the sign in of a popup: redirect to the provider with state and PKCE saved in a cookie.
func (s *server) oauthRedirect(e *core.RequestEvent) error {
	if s.oauthLimited(e) {
		return e.JSON(http.StatusTooManyRequests, map[string]string{"message": "Too many requests."})
	}
	q := e.Request.URL.Query()
	origin := q.Get("origin")
	if !slices.Contains(appOrigins(), origin) {
		return e.BadRequestError("origin is not allowed.", nil)
	}
	// The app's own random value, echoed back so the app can tell its result from an injected one.
	appState := q.Get("app_state")
	if !appStateRe.MatchString(appState) {
		return e.BadRequestError("app_state is not valid.", nil)
	}
	id := e.Request.PathValue("provider")
	var found *oauthProvider
	for _, p := range s.oauthProviders() {
		if p.id == id {
			found = &p
		}
	}
	if found == nil {
		return e.NotFoundError("Unknown provider.", nil)
	}
	provider, err := found.config.InitProvider()
	if err != nil {
		return e.InternalServerError("", err)
	}
	saved := oauthSaved{security.RandomString(32), security.RandomString(64), origin, appState, id}
	base := publicURL()
	provider.SetRedirectURL(base + oauthPath + "/callback")
	raw, _ := json.Marshal(saved)
	http.SetCookie(e.Response, &http.Cookie{
		Name: oauthCookie, Value: base64.RawURLEncoding.EncodeToString(raw), Path: oauthPath, MaxAge: 600,
		HttpOnly: true, Secure: strings.HasPrefix(base, "https://"), SameSite: http.SameSiteLaxMode, // Lax, so the cookie comes back on the provider's redirect.
	})
	e.Response.Header().Set("Cache-Control", "no-store")
	return e.Redirect(http.StatusFound, provider.BuildAuthURL(saved.State, oauth2.S256ChallengeOption(saved.Verifier)))
}

// resultRedirect sends the popup back to the app. The result travels in the URL fragment, which no server or proxy sees.
// The app page hands it to the opener tab on a BroadcastChannel, because providers' COOP headers cut window.opener.
func resultRedirect(e *core.RequestEvent, saved *oauthSaved, msg map[string]any) error {
	msg["type"] = "updraft-auth"
	msg["state"] = saved.AppState
	raw, _ := json.Marshal(msg)
	h := e.Response.Header()
	h.Set("Cache-Control", "no-store")
	h.Set("Referrer-Policy", "no-referrer")
	return e.Redirect(http.StatusFound, saved.Origin+appCallback+"#"+strings.ReplaceAll(url.QueryEscape(string(raw)), "+", "%20"))
}

// oauthCallback is step two. It trusts only the cookie and the state, then redirects the popup to the app page.
func (s *server) oauthCallback(e *core.RequestEvent) error {
	if s.oauthLimited(e) {
		return e.JSON(http.StatusTooManyRequests, map[string]string{"message": "Too many requests."})
	}
	q := e.Request.URL.Query()
	var saved *oauthSaved
	if c, err := e.Request.Cookie(oauthCookie); err == nil {
		if raw, err := base64.RawURLEncoding.DecodeString(c.Value); err == nil {
			saved = new(oauthSaved)
			if json.Unmarshal(raw, saved) != nil {
				saved = nil
			}
		}
	}
	http.SetCookie(e.Response, &http.Cookie{Name: oauthCookie, Path: oauthPath, MaxAge: -1, HttpOnly: true})

	// Without a trusted cookie there is no origin to answer to, so there is no redirect.
	state := q.Get("state")
	if saved == nil || !slices.Contains(appOrigins(), saved.Origin) || state == "" || saved.State != state {
		return e.HTML(http.StatusBadRequest, "<!doctype html><meta charset=\"utf-8\"><title>Updraft</title><p>Sign in failed. Start again from the app.</p>")
	}
	fail := func(m string) error { return resultRedirect(e, saved, map[string]any{"error": m}) }
	if q.Get("error") != "" || q.Get("code") == "" {
		return fail("Sign in was cancelled.")
	}
	var found *oauthProvider
	for _, p := range s.oauthProviders() {
		if p.id == saved.Provider {
			found = &p
		}
	}
	if found == nil {
		return fail("Unknown provider.")
	}
	authUser, err := s.oauthUser(e, found, saved, q.Get("code"))
	if err != nil || authUser.Id == "" {
		s.app.Logger().Warn("OAuth sign in failed", "provider", saved.Provider, "error", err)
		return fail("Sign in failed.")
	}

	users := mustCollection(s.app, "users")
	var user *core.Record
	if link, err := s.app.FindFirstExternalAuthByExpr(dbx.HashExp{"collectionRef": users.Id, "provider": saved.Provider, "providerId": authUser.Id}); err == nil {
		user, _ = s.app.FindRecordById(users, link.RecordRef())
	}
	if user == nil {
		// Same trust as PocketBase's own OAuth sign in: the provider vouches for the email.
		if authUser.Email != "" {
			user, _ = s.app.FindAuthRecordByEmail(users, authUser.Email)
		}
		if user == nil {
			if !s.signup() || authUser.Email == "" {
				return fail("No account matches your " + found.label + " email. Ask the server admin to create one with that email.")
			}
			user = core.NewRecord(users)
			user.SetEmail(authUser.Email)
			user.SetRandomPassword()
			user.SetVerified(true)
			if err := s.app.Save(user); err != nil {
				s.app.Logger().Warn("OAuth signup failed", "error", err)
				return fail("Sign in failed.")
			}
		}
		link := core.NewExternalAuth(s.app)
		link.SetCollectionRef(users.Id)
		link.SetRecordRef(user.Id)
		link.SetProvider(saved.Provider)
		link.SetProviderId(authUser.Id)
		if err := s.app.Save(link); err != nil {
			s.app.Logger().Warn("OAuth link failed", "error", err)
			return fail("Sign in failed.")
		}
	}
	sess, err := s.session(user)
	if err != nil {
		return fail("Sign in failed.")
	}
	return resultRedirect(e, saved, map[string]any{"token": sess.Token, "user": map[string]string{"id": sess.User.Id, "name": sess.User.Name}})
}

func (s *server) oauthUser(e *core.RequestEvent, p *oauthProvider, saved *oauthSaved, code string) (*auth.AuthUser, error) {
	provider, err := p.config.InitProvider()
	if err != nil {
		return nil, err
	}
	ctx, cancel := contextTimeout(e, 15*time.Second)
	defer cancel()
	provider.SetContext(ctx)
	provider.SetRedirectURL(publicURL() + oauthPath + "/callback")
	tok, err := provider.FetchToken(code, oauth2.VerifierOption(saved.Verifier))
	if err != nil {
		return nil, err
	}
	u, err := provider.FetchAuthUser(tok)
	if err != nil {
		return nil, err
	}
	if u == nil {
		return nil, errors.New("no user")
	}
	return u, nil
}
