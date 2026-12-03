package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"connectrpc.com/connect"
	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/apis"
	"google.golang.org/genproto/googleapis/rpc/errdetails"

	pb "github.com/linogics/updraft/server/gen/updraft/v1alpha1"
	pbc "github.com/linogics/updraft/server/gen/updraft/v1alpha1/updraftv1alpha1connect"
	_ "github.com/linogics/updraft/server/migrations"
)

type env struct {
	t   *testing.T
	s   *server
	url string
}

func newEnv(t *testing.T) *env {
	t.Helper()
	app := pocketbase.NewWithConfig(pocketbase.Config{DefaultDataDir: t.TempDir()})
	if err := app.Bootstrap(); err != nil {
		t.Fatal(err)
	}
	if err := app.RunAllMigrations(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = app.ResetBootstrapState() })
	s := newServer(app)
	s.authRL.max = 1000
	s.signup = func() bool { return true }
	router, err := apis.NewRouter(app)
	if err != nil {
		t.Fatal(err)
	}
	s.mount(router)
	mux, err := router.BuildMux()
	if err != nil {
		t.Fatal(err)
	}
	ts := httptest.NewServer(mux)
	t.Cleanup(ts.Close)
	return &env{t, s, ts.URL}
}

type bearer struct{ token string }

func (b bearer) RoundTrip(r *http.Request) (*http.Response, error) {
	if b.token != "" {
		r = r.Clone(r.Context())
		r.Header.Set("Authorization", "Bearer "+b.token)
	}
	return http.DefaultTransport.RoundTrip(r)
}

// pilot is a signed up account with a client per service.
type pilot struct {
	id    string
	sync  pbc.SyncServiceClient
	club  pbc.ClubServiceClient
	feed  pbc.FeedServiceClient
	acc   pbc.AccountServiceClient
	auth  pbc.AuthServiceClient
	token string
}

func (e *env) client(token string) *pilot {
	hc := &http.Client{Transport: bearer{token}}
	return &pilot{
		sync: pbc.NewSyncServiceClient(hc, e.url), club: pbc.NewClubServiceClient(hc, e.url),
		feed: pbc.NewFeedServiceClient(hc, e.url), acc: pbc.NewAccountServiceClient(hc, e.url),
		auth: pbc.NewAuthServiceClient(hc, e.url), token: token,
	}
}

func (e *env) pilot(name string) *pilot {
	e.t.Helper()
	r, err := e.client("").auth.SignUp(context.Background(), &pb.SignUpRequest{Email: name + "@test.local", Password: "secret-pass-1"})
	if err != nil {
		e.t.Fatal(err)
	}
	p := e.client(r.Session.Token)
	p.id = r.Session.User.Id
	return p
}

var ctx = context.Background()

func code(err error) connect.Code {
	if err == nil {
		return 0
	}
	return connect.CodeOf(err)
}

// must panics on an error, which fails the test with a trace.
func must[T any](v T, err error) T {
	if err != nil {
		panic(err)
	}
	return v
}

func wantCode(t *testing.T, err error, c connect.Code) *connect.Error {
	t.Helper()
	if code(err) != c {
		t.Fatalf("want %v, got %v", c, err)
	}
	ce, _ := err.(*connect.Error)
	return ce
}

// wantExpired checks for INVALID_ARGUMENT with the ErrorInfo reason CURSOR_EXPIRED.
func wantExpired(t *testing.T, err error) {
	t.Helper()
	ce := wantCode(t, err, connect.CodeInvalidArgument)
	for _, d := range ce.Details() {
		if v, derr := d.Value(); derr == nil {
			if info, ok := v.(*errdetails.ErrorInfo); ok && info.Reason == "CURSOR_EXPIRED" {
				return
			}
		}
	}
	t.Fatalf("want reason CURSOR_EXPIRED, got %v", err)
}

// TestVersionsNeverRepeatAfterRestore rolls the counter back as a restore from a backup would. The next write must
// still get a version above every one handed out before.
func TestVersionsNeverRepeatAfterRestore(t *testing.T) {
	e := newEnv(t)
	a := e.pilot("a")
	first := must(put(a, flights, "f1", `{}`, create()))
	second := must(put(a, flights, "f2", `{}`, create()))
	if _, err := e.s.app.DB().NewQuery("UPDATE counters SET n = {:n} WHERE id = {:id}").
		Bind(dbx.Params{"n": must(strconv.ParseInt(first.Version, 10, 64)), "id": a.id}).Execute(); err != nil {
		t.Fatal(err)
	}
	third := must(put(a, flights, "f3", `{}`, create()))
	if must(strconv.ParseInt(third.Version, 10, 64)) <= must(strconv.ParseInt(second.Version, 10, 64)) {
		t.Fatalf("version %s after a restore repeats or goes below %s", third.Version, second.Version)
	}
}

func detailItem(t *testing.T, err error) *pb.Item {
	t.Helper()
	ce := err.(*connect.Error)
	if len(ce.Details()) == 0 {
		t.Fatal("no detail")
	}
	m, err := ce.Details()[0].Value()
	if err != nil {
		t.Fatal(err)
	}
	return m.(*pb.Item)
}

func put(p *pilot, coll pb.Collection, id, data string, pre *pb.Precondition) (*pb.PutItemResponse, error) {
	return p.sync.PutItem(ctx, &pb.PutItemRequest{Collection: coll, Id: id, Data: []byte(data), Precondition: pre})
}

func create() *pb.Precondition {
	return &pb.Precondition{Kind: &pb.Precondition_Create{Create: true}}
}

func ver(v string) *pb.Precondition {
	return &pb.Precondition{Kind: &pb.Precondition_Version{Version: v}}
}

const flights = pb.Collection_COLLECTION_FLIGHTS

func TestCapabilitiesAndAuth(t *testing.T) {
	e := newEnv(t)
	c := e.client("")
	caps := must(pbc.NewMetaServiceClient(http.DefaultClient, e.url).GetCapabilities(ctx, &pb.GetCapabilitiesRequest{}))
	if len(caps.Features) != 2 || caps.Features[0] != pb.Feature_FEATURE_CLUBS || caps.Features[1] != pb.Feature_FEATURE_USAGE || caps.Limits.MaxPage != 200 || !caps.Auth.Signup {
		t.Fatalf("caps %v", caps)
	}
	p := e.pilot("a")
	_, err := c.auth.SignUp(ctx, &pb.SignUpRequest{Email: "a@test.local", Password: "secret-pass-1"})
	wantCode(t, err, connect.CodeAlreadyExists)
	_, err = c.auth.SignIn(ctx, &pb.SignInRequest{Email: "a@test.local", Password: "nope"})
	wantCode(t, err, connect.CodeUnauthenticated)
	in := must(c.auth.SignIn(ctx, &pb.SignInRequest{Email: "a@test.local", Password: "secret-pass-1"}))
	if in.Session.User.Id != p.id {
		t.Fatal("other user")
	}
	_, err = c.sync.GetItem(ctx, &pb.GetItemRequest{Collection: flights, Id: "x"})
	wantCode(t, err, connect.CodeUnauthenticated)
	_, err = p.auth.SignOut(ctx, &pb.SignOutRequest{})
	wantCode(t, err, 0)
	// Features beyond the core answer UNIMPLEMENTED.
	_, err = pbc.NewSocialServiceClient(&http.Client{Transport: bearer{p.token}}, e.url).ListNotifications(ctx, &pb.ListNotificationsRequest{})
	wantCode(t, err, connect.CodeUnimplemented)
}

func TestAuthRateLimit(t *testing.T) {
	e := newEnv(t)
	e.s.authRL.max = 2
	c := e.client("")
	var err error
	for range 3 {
		_, err = c.auth.SignIn(ctx, &pb.SignInRequest{Email: "x@test.local", Password: "y"})
	}
	ce := wantCode(t, err, connect.CodeResourceExhausted)
	m, _ := ce.Details()[0].Value()
	if m.(*errdetails.RetryInfo).RetryDelay.Seconds < 1 {
		t.Fatal("no retry delay")
	}
}

func TestConditionalWrites(t *testing.T) {
	e := newEnv(t)
	a := e.pilot("a")
	_, err := put(a, flights, "f1", `{"n":1}`, nil)
	wantCode(t, err, connect.CodeInvalidArgument)
	v1 := must(put(a, flights, "f1", `{"n":1}`, create())).Version
	_, err = put(a, flights, "f1", `{"n":2}`, create())
	if got := detailItem(t, wantCode(t, err, connect.CodeAlreadyExists)); got.Version != v1 || string(got.Data) != `{"n":1}` {
		t.Fatalf("detail %v", got)
	}
	_, err = put(a, flights, "f1", `{"n":2}`, ver("999"))
	if got := detailItem(t, wantCode(t, err, connect.CodeFailedPrecondition)); got.Version != v1 {
		t.Fatalf("detail %v", got)
	}
	v2 := must(put(a, flights, "f1", `{"n":2}`, ver(v1))).Version
	if v2 == v1 {
		t.Fatal("version did not change")
	}
	_, err = put(a, flights, "nope", `{}`, ver("1"))
	wantCode(t, err, connect.CodeNotFound)
	_, err = put(a, flights, "f1", `[1]`, ver(v2))
	wantCode(t, err, connect.CodeInvalidArgument)
	_, err = put(a, flights, "f1", `{"big":"`+strings.Repeat("x", maxItemBytes)+`"}`, ver(v2))
	wantCode(t, err, connect.CodeInvalidArgument)

	// Delete leaves a tombstone, a stale delete conflicts, a create over it conflicts, the tombstone version revives.
	_, err = a.sync.DeleteItem(ctx, &pb.DeleteItemRequest{Collection: flights, Id: "f1", Version: v1})
	wantCode(t, err, connect.CodeFailedPrecondition)
	v3 := must(a.sync.DeleteItem(ctx, &pb.DeleteItemRequest{Collection: flights, Id: "f1", Version: v2})).Version
	got := must(a.sync.GetItem(ctx, &pb.GetItemRequest{Collection: flights, Id: "f1"})).Item
	if !got.Deleted || got.Version != v3 || len(got.Data) != 0 {
		t.Fatalf("tombstone %v", got)
	}
	_, err = put(a, flights, "f1", `{"n":3}`, create())
	wantCode(t, err, connect.CodeAlreadyExists)
	v4 := must(put(a, flights, "f1", `{"n":3}`, ver(v3))).Version
	if got := must(a.sync.GetItem(ctx, &pb.GetItemRequest{Collection: flights, Id: "f1"})).Item; got.Deleted || got.Version != v4 {
		t.Fatalf("revived %v", got)
	}
}

func TestIsolation(t *testing.T) {
	e := newEnv(t)
	a, b := e.pilot("a"), e.pilot("b")
	must(put(a, flights, "f1", `{}`, create()))
	_, err := b.sync.GetItem(ctx, &pb.GetItemRequest{Collection: flights, Id: "f1"})
	wantCode(t, err, connect.CodeNotFound)
	// The same id is free for the other account.
	must(put(b, flights, "f1", `{}`, create()))
	st := must(b.sync.ListChanges(ctx, &pb.ListChangesRequest{Collection: flights}))
	st.Receive()
	if len(st.Msg().Items) != 1 {
		t.Fatal("feed leaks")
	}
	// A cursor of another account's future is refused.
	future := must(put(a, pb.Collection_COLLECTION_ROUTES, "r1", `{}`, create())).Version
	st = must(b.sync.ListChanges(ctx, &pb.ListChangesRequest{Collection: flights, Cursor: future}))
	st.Receive()
	wantExpired(t, st.Err())
}

func TestListChangesPagingAndResume(t *testing.T) {
	e := newEnv(t)
	a := e.pilot("a")
	for i := range 5 {
		must(put(a, flights, fmt.Sprint("f", i), `{}`, create()))
	}
	st := must(a.sync.ListChanges(ctx, &pb.ListChangesRequest{Collection: flights, PageSize: 2}))
	var pages []*pb.ListChangesResponse
	for st.Receive() {
		pages = append(pages, st.Msg())
	}
	if st.Err() != nil || len(pages) != 3 || len(pages[0].Items) != 2 || len(pages[2].Items) != 1 {
		t.Fatalf("pages %v err %v", pages, st.Err())
	}
	end := pages[2].Cursor
	// Resume from the cursor of the first page.
	st = must(a.sync.ListChanges(ctx, &pb.ListChangesRequest{Collection: flights, Cursor: pages[0].Cursor}))
	st.Receive()
	if len(st.Msg().Items) != 3 || st.Msg().Items[0].Id != "f2" {
		t.Fatalf("resume %v", st.Msg())
	}
	// Caught up: the stream ends without a message.
	st = must(a.sync.ListChanges(ctx, &pb.ListChangesRequest{Collection: flights, Cursor: end}))
	if st.Receive() || st.Err() != nil {
		t.Fatal("caught up")
	}
	ahead := fmt.Sprint(must(strconv.ParseInt(end, 10, 64)) + 1)
	for _, c := range []string{"abc", "-1", ahead, "0" + end} {
		st = must(a.sync.ListChanges(ctx, &pb.ListChangesRequest{Collection: flights, Cursor: c}))
		st.Receive()
		wantExpired(t, st.Err())
	}
	st = must(a.sync.ListChanges(ctx, &pb.ListChangesRequest{Collection: flights, PageSize: 201}))
	st.Receive()
	wantCode(t, st.Err(), connect.CodeInvalidArgument)
}

func TestTracks(t *testing.T) {
	e := newEnv(t)
	a := e.pilot("a")
	_, err := a.sync.PutOriginal(ctx, &pb.PutOriginalRequest{FlightId: "f1", Content: []byte("x")})
	wantCode(t, err, connect.CodeNotFound)
	v := must(put(a, flights, "f1", `{"hasTrack":true}`, create())).Version
	must(a.sync.PutOriginal(ctx, &pb.PutOriginalRequest{FlightId: "f1", Content: []byte("igc"), ContentType: "text/plain", Name: "a.igc"}))
	_, err = a.sync.PutOriginal(ctx, &pb.PutOriginalRequest{FlightId: "f1", Content: []byte("igc2")})
	wantCode(t, err, connect.CodeAlreadyExists)
	o := must(a.sync.GetOriginal(ctx, &pb.GetOriginalRequest{FlightId: "f1"}))
	if string(o.Content) != "igc" || o.ContentType != "text/plain" || o.Name != "a.igc" {
		t.Fatalf("original %v", o)
	}
	must(put(a, flights, "f2", `{}`, create()))
	_, err = a.sync.PutOriginal(ctx, &pb.PutOriginalRequest{FlightId: "f2", Content: make([]byte, maxTrackBytes+1)})
	wantCode(t, err, connect.CodeInvalidArgument)
	_, err = a.sync.PutFixes(ctx, &pb.PutFixesRequest{FlightId: "f1"})
	wantCode(t, err, connect.CodeInvalidArgument)
	fixes := []*pb.Fix{{Time: 1, Lat: 47.5, Lon: 8.25, Alt: 900}, {Time: 2, Lat: 47.6, Lon: 8.35, Alt: 950}}
	must(a.sync.PutFixes(ctx, &pb.PutFixesRequest{FlightId: "f1", Fixes: fixes}))
	_, err = a.sync.PutFixes(ctx, &pb.PutFixesRequest{FlightId: "f1", Fixes: fixes})
	wantCode(t, err, connect.CodeAlreadyExists)
	got := must(a.sync.GetFixes(ctx, &pb.GetFixesRequest{FlightId: "f1"}))
	if len(got.Fixes) != 2 || got.Fixes[1].Alt != 950 {
		t.Fatalf("fixes %v", got)
	}
	// Deleting the flight removes its tracks.
	must(a.sync.DeleteItem(ctx, &pb.DeleteItemRequest{Collection: flights, Id: "f1", Version: v}))
	_, err = a.sync.GetFixes(ctx, &pb.GetFixesRequest{FlightId: "f1"})
	wantCode(t, err, connect.CodeNotFound)
}

func TestClubs(t *testing.T) {
	e := newEnv(t)
	a, b, c := e.pilot("a"), e.pilot("b"), e.pilot("c")
	club := must(a.club.CreateClub(ctx, &pb.CreateClubRequest{Name: "Ridge"})).Club
	if club.Role != pb.Role_ROLE_OWNER {
		t.Fatal("owner")
	}
	_, err := b.club.ListMembers(ctx, &pb.ListMembersRequest{ClubId: club.Id})
	wantCode(t, err, connect.CodeNotFound)
	_, err = b.club.CreateInvite(ctx, &pb.CreateInviteRequest{ClubId: club.Id})
	wantCode(t, err, connect.CodeNotFound)
	inv := must(a.club.CreateInvite(ctx, &pb.CreateInviteRequest{ClubId: club.Id})).Invite
	if got := must(b.club.GetInvite(ctx, &pb.GetInviteRequest{Token: inv.Token})); got.ClubName != "Ridge" {
		t.Fatal("invite")
	}
	_, err = b.club.GetInvite(ctx, &pb.GetInviteRequest{Token: "nope"})
	wantCode(t, err, connect.CodeNotFound)
	j := must(b.club.JoinClub(ctx, &pb.JoinClubRequest{Token: inv.Token}))
	if j.GetClub().Role != pb.Role_ROLE_MEMBER {
		t.Fatal("member")
	}
	must(c.club.JoinClub(ctx, &pb.JoinClubRequest{Token: inv.Token}))

	// Role rules.
	_, err = b.club.CreateInvite(ctx, &pb.CreateInviteRequest{ClubId: club.Id})
	wantCode(t, err, connect.CodePermissionDenied)
	_, err = b.club.DeleteClub(ctx, &pb.DeleteClubRequest{ClubId: club.Id})
	wantCode(t, err, connect.CodePermissionDenied)
	_, err = b.club.SetRole(ctx, &pb.SetRoleRequest{ClubId: club.Id, UserId: c.id, Role: pb.Role_ROLE_ADMIN})
	wantCode(t, err, connect.CodePermissionDenied)
	_, err = a.club.SetRole(ctx, &pb.SetRoleRequest{ClubId: club.Id, UserId: b.id, Role: pb.Role_ROLE_OWNER})
	wantCode(t, err, connect.CodeInvalidArgument)
	must(a.club.SetRole(ctx, &pb.SetRoleRequest{ClubId: club.Id, UserId: b.id, Role: pb.Role_ROLE_ADMIN}))
	must(b.club.UpdateClub(ctx, &pb.UpdateClubRequest{ClubId: club.Id, Name: "Ridge 2"}))
	_, err = b.club.RemoveMember(ctx, &pb.RemoveMemberRequest{ClubId: club.Id, UserId: a.id})
	wantCode(t, err, connect.CodePermissionDenied)
	_, err = b.club.SetRole(ctx, &pb.SetRoleRequest{ClubId: club.Id, UserId: a.id, Role: pb.Role_ROLE_MEMBER})
	wantCode(t, err, connect.CodePermissionDenied)
	_, err = a.club.LeaveClub(ctx, &pb.LeaveClubRequest{ClubId: club.Id})
	wantCode(t, err, connect.CodeFailedPrecondition)
	if ms := must(a.club.ListMembers(ctx, &pb.ListMembersRequest{ClubId: club.Id})).Members; len(ms) != 3 {
		t.Fatalf("members %v", ms)
	}

	// Transfer, then the old owner is an admin and can leave. A removed member loses access.
	_, err = b.club.TransferOwnership(ctx, &pb.TransferOwnershipRequest{ClubId: club.Id, UserId: c.id})
	wantCode(t, err, connect.CodePermissionDenied)
	must(a.club.TransferOwnership(ctx, &pb.TransferOwnershipRequest{ClubId: club.Id, UserId: b.id}))
	if ls := must(a.club.ListClubs(ctx, &pb.ListClubsRequest{})).Clubs; ls[0].Role != pb.Role_ROLE_ADMIN || ls[0].Name != "Ridge 2" {
		t.Fatalf("clubs %v", ls)
	}
	must(a.club.LeaveClub(ctx, &pb.LeaveClubRequest{ClubId: club.Id}))
	must(b.club.RemoveMember(ctx, &pb.RemoveMemberRequest{ClubId: club.Id, UserId: c.id}))
	_, err = c.club.ListMembers(ctx, &pb.ListMembersRequest{ClubId: club.Id})
	wantCode(t, err, connect.CodeNotFound)
	// The owner must delete the club, which ends the invite too.
	must(b.club.DeleteClub(ctx, &pb.DeleteClubRequest{ClubId: club.Id}))
	_, err = a.club.JoinClub(ctx, &pb.JoinClubRequest{Token: inv.Token})
	wantCode(t, err, connect.CodeNotFound)
}

func clubFeed(t *testing.T, p *pilot, club, cursor string) []*pb.ClubFlight {
	t.Helper()
	st := must(p.feed.ListClubFlights(ctx, &pb.ListClubFlightsRequest{ClubId: club, Cursor: cursor}))
	var out []*pb.ClubFlight
	for st.Receive() {
		out = append(out, st.Msg().Flights...)
	}
	if st.Err() != nil {
		t.Fatal(st.Err())
	}
	return out
}

func TestSharing(t *testing.T) {
	e := newEnv(t)
	a, b, out := e.pilot("a"), e.pilot("b"), e.pilot("out")
	club := must(a.club.CreateClub(ctx, &pb.CreateClubRequest{Name: "Ridge"})).Club
	inv := must(a.club.CreateInvite(ctx, &pb.CreateInviteRequest{ClubId: club.Id})).Invite
	// A flight shared before the pilot is a member shows up on joining.
	data := func(clubs, allow string) string {
		return fmt.Sprintf(`{"clubs":[%q],"club":{"km":42},"hasTrack":true,"allowOriginal":%s}`, clubs, allow)
	}
	v := must(put(b, flights, "f1", data(club.Id, "false"), create())).Version
	if len(clubFeed(t, a, club.Id, "")) != 0 {
		t.Fatal("non member shares")
	}
	must(b.club.JoinClub(ctx, &pb.JoinClubRequest{Token: inv.Token}))
	feed := clubFeed(t, a, club.Id, "")
	if len(feed) != 1 || feed[0].Mine || feed[0].OwnerId != b.id || string(feed[0].Summary) != `{"km":42}` || !feed[0].HasTrack || feed[0].AllowOriginal {
		t.Fatalf("feed %v", feed)
	}
	if !clubFeed(t, b, club.Id, "")[0].Mine {
		t.Fatal("mine")
	}
	cursor := feed[0].Version
	key := feed[0].Key

	// Tracks and the original rule.
	must(b.sync.PutOriginal(ctx, &pb.PutOriginalRequest{FlightId: "f1", Content: []byte("igc"), Name: "b.igc"}))
	must(b.sync.PutFixes(ctx, &pb.PutFixesRequest{FlightId: "f1", Fixes: []*pb.Fix{{Lat: 1}}}))
	if f := must(a.feed.GetClubFixes(ctx, &pb.GetClubFixesRequest{ClubId: club.Id, Key: key})); len(f.Fixes) != 1 {
		t.Fatal("fixes")
	}
	_, err := a.feed.GetClubOriginal(ctx, &pb.GetClubOriginalRequest{ClubId: club.Id, Key: key})
	wantCode(t, err, connect.CodePermissionDenied)
	_, err = out.feed.GetClubFixes(ctx, &pb.GetClubFixesRequest{ClubId: club.Id, Key: key})
	wantCode(t, err, connect.CodeNotFound)
	v = must(put(b, flights, "f1", data(club.Id, "true"), ver(v))).Version
	if o := must(a.feed.GetClubOriginal(ctx, &pb.GetClubOriginalRequest{ClubId: club.Id, Key: key})); string(o.Content) != "igc" || o.Name != "b.igc" {
		t.Fatal("original")
	}

	// Unshare shows as a deleted entry after the cursor, and sharing again revives it.
	cursor = clubFeed(t, a, club.Id, cursor)[0].Version
	v = must(put(b, flights, "f1", `{"clubs":[]}`, ver(v))).Version
	if f := clubFeed(t, a, club.Id, cursor); len(f) != 1 || !f[0].Deleted || f[0].Key != key || len(f[0].Summary) != 0 {
		t.Fatalf("unshare %v", f)
	}
	_, err = a.feed.GetClubFixes(ctx, &pb.GetClubFixesRequest{ClubId: club.Id, Key: key})
	wantCode(t, err, connect.CodeNotFound)
	v = must(put(b, flights, "f1", data(club.Id, "false"), ver(v))).Version
	if f := clubFeed(t, a, club.Id, ""); len(f) != 1 || f[0].Deleted || f[0].Key != key {
		t.Fatalf("reshare %v", f)
	}

	// Deleting the flight and leaving the club both tombstone the entry.
	v = must(b.sync.DeleteItem(ctx, &pb.DeleteItemRequest{Collection: flights, Id: "f1", Version: v})).Version
	if f := clubFeed(t, a, club.Id, ""); !f[0].Deleted {
		t.Fatal("delete")
	}
	v = must(put(b, flights, "f1", data(club.Id, "false"), ver(v))).Version
	cursor = clubFeed(t, a, club.Id, "")[0].Version
	must(b.club.LeaveClub(ctx, &pb.LeaveClubRequest{ClubId: club.Id}))
	if f := clubFeed(t, a, club.Id, cursor); len(f) != 1 || !f[0].Deleted {
		t.Fatalf("leave %v", f)
	}
	// A pilot who left cannot share any more.
	cursor = clubFeed(t, a, club.Id, "")[0].Version
	must(put(b, flights, "f1", data(club.Id, "false"), ver(must(b.sync.GetItem(ctx, &pb.GetItemRequest{Collection: flights, Id: "f1"})).Item.Version)))
	if f := clubFeed(t, a, club.Id, cursor); len(f) != 0 {
		t.Fatalf("shared after leaving %v", f)
	}
	// Deleting the account also ends the shares, and the club owner is protected.
	_, err = a.acc.DeleteAccount(ctx, &pb.DeleteAccountRequest{ConfirmEmail: "a@test.local"})
	wantCode(t, err, connect.CodeFailedPrecondition)
	_, err = b.acc.DeleteAccount(ctx, &pb.DeleteAccountRequest{ConfirmEmail: "wrong@test.local"})
	wantCode(t, err, connect.CodeInvalidArgument)
	must(b.acc.DeleteAccount(ctx, &pb.DeleteAccountRequest{ConfirmEmail: "b@test.local"}))
	_, err = b.sync.GetItem(ctx, &pb.GetItemRequest{Collection: flights, Id: "f1"})
	wantCode(t, err, connect.CodeUnauthenticated)
}

// blockSync sends one message and then waits, to show that the router flushes a stream message by message.
type blockSync struct {
	*syncSvc
	release chan struct{}
}

func (b blockSync) ListChanges(ctx context.Context, _ *pb.ListChangesRequest, st *connect.ServerStream[pb.ListChangesResponse]) error {
	if err := st.Send(&pb.ListChangesResponse{Cursor: "first"}); err != nil {
		return err
	}
	select {
	case <-b.release:
	case <-ctx.Done():
	}
	return st.Send(&pb.ListChangesResponse{Cursor: "second"})
}

func TestStreamFlushesThroughRouter(t *testing.T) {
	e := newEnv(t)
	app := e.s.app.(*pocketbase.PocketBase)
	router, err := apis.NewRouter(app)
	if err != nil {
		t.Fatal(err)
	}
	b := blockSync{&syncSvc{server: e.s}, make(chan struct{})}
	path, h := pbc.NewSyncServiceHandler(b)
	router.Any(path+"{rpc}", e.s.wrap(h))
	mux, _ := router.BuildMux()
	ts := httptest.NewServer(mux)
	defer ts.Close()

	st, err := pbc.NewSyncServiceClient(ts.Client(), ts.URL).ListChanges(ctx, &pb.ListChangesRequest{})
	if err != nil {
		t.Fatal(err)
	}
	got := make(chan string, 1)
	go func() {
		if st.Receive() {
			got <- st.Msg().Cursor
		}
	}()
	select {
	case c := <-got:
		if c != "first" {
			t.Fatal(c)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("first message was not flushed before the stream ended")
	}
	close(b.release)
	if !st.Receive() || st.Msg().Cursor != "second" {
		t.Fatal("second message")
	}
}

func TestPrefsAndName(t *testing.T) {
	e := newEnv(t)
	a := e.pilot("alice")
	prefs := pb.Collection_COLLECTION_PREFS
	must(put(a, prefs, "account", `{"units":"si"}`, create()))
	_, err := put(a, prefs, "other", `{}`, create())
	wantCode(t, err, connect.CodeInvalidArgument)
	_, err = a.sync.GetItem(ctx, &pb.GetItemRequest{Collection: prefs, Id: "other"})
	wantCode(t, err, connect.CodeInvalidArgument)
	_, err = a.sync.DeleteItem(ctx, &pb.DeleteItemRequest{Collection: prefs, Id: "other", Version: "1"})
	wantCode(t, err, connect.CodeInvalidArgument)

	// The name is never taken from the email.
	r := must(e.client("").auth.SignIn(ctx, &pb.SignInRequest{Email: "alice@test.local", Password: "secret-pass-1"}))
	if r.Session.User.Name != "" {
		t.Fatalf("name %q", r.Session.User.Name)
	}
	club := must(a.club.CreateClub(ctx, &pb.CreateClubRequest{Name: "c"})).Club
	for _, m := range must(a.club.ListMembers(ctx, &pb.ListMembersRequest{ClubId: club.Id})).Members {
		if m.Pilot.Name != "" {
			t.Fatalf("member name %q", m.Pilot.Name)
		}
	}
}

func TestExportAccount(t *testing.T) {
	e := newEnv(t)
	a, b := e.pilot("a"), e.pilot("b")
	must(put(a, flights, "f1", `{"date":"2024-05-01","hasTrack":true}`, create()))
	must(put(a, flights, "f2", `{"date":"2024-05-02","hasTrack":true}`, create()))
	must(put(a, flights, "m1", `{"date":"2024-05-03","hasTrack":false}`, create()))
	gone := must(put(a, flights, "f3", `{"hasTrack":false}`, create())).Version
	must(a.sync.DeleteItem(ctx, &pb.DeleteItemRequest{Collection: flights, Id: "f3", Version: gone}))
	must(put(a, pb.Collection_COLLECTION_CAMERA_PATHS, "cp", `{"tracks":{"x":1}}`, create()))
	must(put(a, pb.Collection_COLLECTION_ROUTES, "r1", `{"name":"R"}`, create()))
	must(put(a, pb.Collection_COLLECTION_PREFS, "account", `{"units":"si"}`, create()))
	must(put(b, flights, "other", `{"hasTrack":false}`, create()))
	// f1 gets fixes, f2 is still waiting for its upload. Fixes are big enough for several chunks.
	var fx []*pb.Fix
	for i := range 3000 {
		fx = append(fx, &pb.Fix{Time: float64(i), Lat: 47.123456, Lon: 8.123456, Alt: 1000})
	}
	must(a.sync.PutFixes(ctx, &pb.PutFixesRequest{FlightId: "f1", Fixes: fx}))

	st := must(a.acc.ExportAccount(ctx, &pb.ExportAccountRequest{}))
	var buf []byte
	chunks := 0
	for st.Receive() {
		if len(st.Msg().Chunk) > exportChunk {
			t.Fatal("chunk too big")
		}
		buf = append(buf, st.Msg().Chunk...)
		chunks++
	}
	if err := st.Err(); err != nil {
		t.Fatal(err)
	}
	if chunks < 2 {
		t.Fatalf("chunks %d", chunks)
	}
	var got struct {
		App         string
		Version     int
		ExportedAt  string
		Flights     []map[string]any
		Manual      []map[string]any
		CameraPaths []map[string]any
		Routes      []map[string]any
		Prefs       map[string]any
	}
	if err := json.Unmarshal(buf, &got); err != nil {
		t.Fatal(err)
	}
	if got.App != "updraft" || got.Version != 1 || got.ExportedAt == "" {
		t.Fatalf("header %+v", got)
	}
	if len(got.Flights) != 1 || got.Flights[0]["id"] != "f1" || len(got.Flights[0]["fixes"].([]any)) != 3000 {
		t.Fatalf("flights %v", got.Flights)
	}
	if len(got.Manual) != 2 || got.Manual[0]["id"] != "f2" || got.Manual[1]["id"] != "m1" || got.Manual[1]["manual"] != true {
		t.Fatalf("manual %v", got.Manual)
	}
	if len(got.CameraPaths) != 1 || got.CameraPaths[0]["key"] != "cp" || len(got.Routes) != 1 || got.Routes[0]["id"] != "r1" {
		t.Fatalf("paths %v routes %v", got.CameraPaths, got.Routes)
	}
	if got.Prefs["units"] != "si" {
		t.Fatalf("prefs %v", got.Prefs)
	}
}

func TestExportMissingFixesAsManual(t *testing.T) {
	e := newEnv(t)
	a := e.pilot("a")
	must(put(a, flights, "lost", `{"date":"2024-05-01","hasTrack":true}`, create()))
	must(put(a, flights, "kept", `{"date":"2024-05-02","hasTrack":true}`, create()))
	must(a.sync.PutFixes(ctx, &pb.PutFixesRequest{FlightId: "kept", Fixes: []*pb.Fix{{Time: 1, Lat: 47, Lon: 8, Alt: 1000}}}))

	st := must(a.acc.ExportAccount(ctx, &pb.ExportAccountRequest{}))
	var buf []byte
	for st.Receive() {
		buf = append(buf, st.Msg().Chunk...)
	}
	if err := st.Err(); err != nil {
		t.Fatal(err)
	}
	var got struct {
		Flights []map[string]any
		Manual  []map[string]any
	}
	if err := json.Unmarshal(buf, &got); err != nil {
		t.Fatal(err)
	}
	if len(got.Flights) != 1 || got.Flights[0]["id"] != "kept" {
		t.Fatalf("flights %v", got.Flights)
	}
	if len(got.Manual) != 1 || got.Manual[0]["id"] != "lost" || got.Manual[0]["hasTrack"] != false || got.Manual[0]["manual"] != true {
		t.Fatalf("manual %v", got.Manual)
	}
	if _, ok := got.Manual[0]["fixes"]; ok {
		t.Fatal("manual entry has fixes")
	}
}

// violations lists the QuotaFailure subjects of a refused write.
func violations(t *testing.T, err error) []string {
	t.Helper()
	ce := wantCode(t, err, connect.CodeResourceExhausted)
	var out []string
	for _, d := range ce.Details() {
		m, err := d.Value()
		if err != nil {
			t.Fatal(err)
		}
		for _, v := range m.(*errdetails.QuotaFailure).Violations {
			out = append(out, v.Subject)
		}
	}
	return out
}

func TestUsageCounts(t *testing.T) {
	e := newEnv(t)
	a := e.pilot("a")
	u := must(a.acc.GetUsage(ctx, &pb.GetUsageRequest{}))
	if u.StorageBytes != 0 || u.Flights != 0 || u.StorageLimitBytes != 0 || u.FlightsLimit != 0 {
		t.Fatalf("empty %v", u)
	}
	v := must(put(a, flights, "f1", `{"a":1}`, create())).Version
	must(put(a, pb.Collection_COLLECTION_ROUTES, "r1", `{"b":2}`, create()))
	must(a.sync.PutOriginal(ctx, &pb.PutOriginalRequest{FlightId: "f1", Content: []byte("igc")}))
	u = must(a.acc.GetUsage(ctx, &pb.GetUsageRequest{}))
	if u.StorageBytes != 7+7+3 || u.Flights != 1 {
		t.Fatalf("usage %v", u)
	}
	// Another pilot does not count, a deleted flight and its track do not either.
	must(put(e.pilot("b"), flights, "x", `{}`, create()))
	must(a.sync.DeleteItem(ctx, &pb.DeleteItemRequest{Collection: flights, Id: "f1", Version: v}))
	u = must(a.acc.GetUsage(ctx, &pb.GetUsageRequest{}))
	if u.StorageBytes != 7 || u.Flights != 0 {
		t.Fatalf("after delete %v", u)
	}
	_, err := e.client("").acc.GetUsage(ctx, &pb.GetUsageRequest{})
	wantCode(t, err, connect.CodeUnauthenticated)
}

func TestStorageLimit(t *testing.T) {
	e := newEnv(t)
	e.s.limitBytes = 20
	a := e.pilot("a")
	v := must(put(a, flights, "f1", `{"a":"xxxxxxxx"}`, create())).Version // 16 bytes
	_, err := put(a, flights, "f2", `{"a":"xxxxxxxx"}`, create())
	if got := violations(t, err); len(got) != 1 || got[0] != "storage_bytes" {
		t.Fatalf("violations %v", got)
	}
	_, err = a.sync.PutOriginal(ctx, &pb.PutOriginalRequest{FlightId: "f1", Content: []byte("12345")})
	violations(t, err)
	if u := must(a.acc.GetUsage(ctx, &pb.GetUsageRequest{})); u.StorageBytes != 16 || u.StorageLimitBytes != 20 {
		t.Fatalf("usage %v", u)
	}
	// Writes that shrink the size pass, a grow past the limit does not.
	v = must(put(a, flights, "f1", `{"a":"xxxx"}`, ver(v))).Version
	_, err = put(a, flights, "f1", `{"a":"xxxxxxxxxxxxxxxxxxxxxxxx"}`, ver(v))
	violations(t, err)
	must(a.sync.DeleteItem(ctx, &pb.DeleteItemRequest{Collection: flights, Id: "f1", Version: v}))
	must(put(a, flights, "f2", `{"a":"xxxxxxxx"}`, create()))
	// The limit is per account.
	must(put(e.pilot("b"), flights, "f1", `{"a":"xxxxxxxx"}`, create()))
}

func TestFlightsLimit(t *testing.T) {
	e := newEnv(t)
	e.s.limitFlights = 1
	a := e.pilot("a")
	v := must(put(a, flights, "f1", `{}`, create())).Version
	_, err := put(a, flights, "f2", `{}`, create())
	if got := violations(t, err); len(got) != 1 || got[0] != "flights" {
		t.Fatalf("violations %v", got)
	}
	// Other collections and updates of the flight are not new flights.
	must(put(a, pb.Collection_COLLECTION_ROUTES, "r1", `{}`, create()))
	v = must(put(a, flights, "f1", `{"a":1}`, ver(v))).Version
	// A deleted flight frees its place.
	must(a.sync.DeleteItem(ctx, &pb.DeleteItemRequest{Collection: flights, Id: "f1", Version: v}))
	must(put(a, flights, "f2", `{}`, create()))
}

func TestNoLimitNoRefusal(t *testing.T) {
	e := newEnv(t)
	a := e.pilot("a")
	for i := range 5 {
		must(put(a, flights, fmt.Sprint("f", i), `{"a":"xxxxxxxx"}`, create()))
	}
}
