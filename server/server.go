package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"strconv"
	"sync"
	"time"

	"connectrpc.com/connect"
	connectcors "connectrpc.com/cors"
	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/router"
	"google.golang.org/genproto/googleapis/rpc/errdetails"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/types/known/durationpb"

	pb "github.com/linogics/updraft/server/gen/updraft/v1alpha1"
	pbc "github.com/linogics/updraft/server/gen/updraft/v1alpha1/updraftv1alpha1connect"
)

const (
	maxPage       = 200
	maxItemBytes  = 1000000
	maxTrackBytes = 20000000
	maxSummary    = 16384
)

// server holds what every service needs. The services embed it.
type server struct {
	app    core.App
	authRL *limiter
	signup func() bool
	// limitBytes and limitFlights cap the usage of an account, 0 means no limit.
	limitBytes, limitFlights int64
}

func newServer(app core.App) *server {
	return &server{
		app:    app,
		authRL: &limiter{window: 3 * time.Second, max: 2},
		signup: func() bool { return os.Getenv("UPDRAFT_SIGNUP") == "true" },

		limitBytes:   envInt("UPDRAFT_LIMIT_STORAGE_BYTES"),
		limitFlights: envInt("UPDRAFT_LIMIT_FLIGHTS"),
	}
}

// envInt reads a non-negative number. Unset means 0.
func envInt(name string) int64 {
	v := os.Getenv(name)
	if v == "" {
		return 0
	}
	n, err := strconv.ParseInt(v, 10, 64)
	if err != nil || n < 0 {
		log.Fatalf("%s must be a number of 0 or more, got %q", name, v)
	}
	return n
}

type reqKey struct{}

// reqInfo is what the router knows about a request: the signed in record and the client IP.
type reqInfo struct {
	auth *core.Record
	ip   string
}

// register mounts the Connect handlers and the OAuth routes on the PocketBase router.
func (s *server) register() {
	s.app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		if err := s.seed(); err != nil {
			return err
		}
		s.mount(e.Router)
		return e.Next()
	})
}

func (s *server) mount(r *router.Router[*core.RequestEvent]) {
	// Replace the stock CORS layer, the Connect protocol needs its own methods and headers.
	r.Unbind(apis.DefaultCorsMiddlewareId)
	r.Bind(apis.CORS(apis.CORSConfig{
		AllowOrigins:  []string{"*"},
		AllowMethods:  append([]string{http.MethodPut, http.MethodPatch, http.MethodDelete, http.MethodHead}, connectcors.AllowedMethods()...),
		AllowHeaders:  append([]string{"Authorization", "Content-Type"}, connectcors.AllowedHeaders()...),
		ExposeHeaders: connectcors.ExposedHeaders(),
		MaxAge:        7200,
	}))

	// Large enough for the track limit plus the message framing.
	opts := []connect.HandlerOption{connect.WithReadMaxBytes(maxTrackBytes + 1<<20)}
	for _, mk := range []func() (string, http.Handler){
		func() (string, http.Handler) { return pbc.NewMetaServiceHandler(&metaSvc{s}, opts...) },
		func() (string, http.Handler) { return pbc.NewAuthServiceHandler(&authSvc{server: s}, opts...) },
		func() (string, http.Handler) { return pbc.NewSyncServiceHandler(&syncSvc{server: s}, opts...) },
		func() (string, http.Handler) { return pbc.NewClubServiceHandler(&clubSvc{server: s}, opts...) },
		func() (string, http.Handler) { return pbc.NewFeedServiceHandler(&feedSvc{server: s}, opts...) },
		func() (string, http.Handler) { return pbc.NewAccountServiceHandler(&accountSvc{server: s}, opts...) },
		func() (string, http.Handler) {
			return pbc.NewSocialServiceHandler(pbc.UnimplementedSocialServiceHandler{}, opts...)
		},
		func() (string, http.Handler) {
			return pbc.NewLeagueServiceHandler(pbc.UnimplementedLeagueServiceHandler{}, opts...)
		},
	} {
		path, h := mk()
		r.Any(path+"{rpc}", s.wrap(h))
	}
	r.GET("/auth/redirect/{provider}", s.oauthRedirect)
	r.GET("/auth/callback", s.oauthCallback)
}

// wrap hands the signed in record and the client IP to the Connect handlers through the context.
func (s *server) wrap(h http.Handler) func(*core.RequestEvent) error {
	return func(e *core.RequestEvent) error {
		ctx := context.WithValue(e.Request.Context(), reqKey{}, &reqInfo{e.Auth, e.RealIP()})
		h.ServeHTTP(e.Response, e.Request.WithContext(ctx))
		return nil
	}
}

func info(ctx context.Context) *reqInfo {
	i, _ := ctx.Value(reqKey{}).(*reqInfo)
	if i == nil {
		i = &reqInfo{}
	}
	return i
}

// user returns the signed in pilot.
func (s *server) user(ctx context.Context) (*core.Record, error) {
	u := info(ctx).auth
	if u == nil || u.Collection().Name != "users" {
		return nil, connect.NewError(connect.CodeUnauthenticated, errors.New("sign in first"))
	}
	return u, nil
}

func fail(code connect.Code, msg string) error { return connect.NewError(code, errors.New(msg)) }

// failWith adds a proto message as error detail.
func failWith(code connect.Code, msg string, detail proto.Message) error {
	err := connect.NewError(code, errors.New(msg))
	if d, derr := connect.NewErrorDetail(detail); derr == nil {
		err.AddDetail(d)
	}
	return err
}

func tooLarge(what string, limit int64) error {
	return failWith(connect.CodeInvalidArgument, what+" is over the limit of "+strconv.FormatInt(limit, 10)+" bytes",
		&errdetails.ErrorInfo{Reason: "LIMIT_EXCEEDED", Domain: "updraft", Metadata: map[string]string{"limit": strconv.FormatInt(limit, 10)}})
}

func internal(err error) error {
	if err == nil {
		return nil
	}
	var ce *connect.Error
	if errors.As(err, &ce) {
		return err
	}
	return connect.NewError(connect.CodeInternal, err)
}

// next takes the next number of the counter of an account or club. Call it inside a transaction.
// The number follows the clock in microseconds, so a counter that a restore from a backup rolled back
// never hands out a number again.
func next(tx core.App, id string) (int64, error) {
	var n int64
	err := tx.DB().NewQuery("INSERT INTO counters (id, n) VALUES ({:id}, {:now}) ON CONFLICT(id) DO UPDATE SET n = max(n + 1, {:now}) RETURNING n").
		Bind(dbx.Params{"id": id, "now": time.Now().UnixMicro()}).Row(&n)
	return n, err
}

func current(app core.App, id string) int64 {
	var n int64
	_ = app.DB().NewQuery("SELECT n FROM counters WHERE id = {:id}").Bind(dbx.Params{"id": id}).Row(&n)
	return n
}

func find(app core.App, collection, filter string, params dbx.Params) *core.Record {
	r, err := app.FindFirstRecordByFilter(collection, filter, params)
	if err != nil {
		return nil
	}
	return r
}

// paging checks the cursor of a feed and the page size. The cursor is a counter value of this account or club.
func paging(cursor string, size int32, head int64) (after int64, limit int, err error) {
	if size < 0 || size > maxPage {
		return 0, 0, fail(connect.CodeInvalidArgument, "page_size must be 0 to "+strconv.Itoa(maxPage))
	}
	limit = int(size)
	if limit == 0 {
		limit = maxPage
	}
	if cursor == "" {
		return 0, limit, nil
	}
	after, perr := strconv.ParseInt(cursor, 10, 64)
	if perr != nil || after < 0 || after > head || strconv.FormatInt(after, 10) != cursor {
		return 0, 0, failWith(connect.CodeInvalidArgument, "unknown cursor",
			&errdetails.ErrorInfo{Reason: "CURSOR_EXPIRED", Domain: "updraft"})
	}
	return after, limit, nil
}

// limiter is a fixed window per client IP, in memory.
// shortcut: a restart resets it and a second server process counts alone, use a proxy rule then.
type limiter struct {
	mu      sync.Mutex
	window  time.Duration
	max     int
	buckets map[string]*bucket
}

type bucket struct {
	start time.Time
	count int
}

// wait returns zero when the request may go on, else how long to wait.
func (l *limiter) wait(ip string) time.Duration {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	if l.buckets == nil {
		l.buckets = map[string]*bucket{}
	}
	if len(l.buckets) > 1000 {
		for k, b := range l.buckets {
			if now.Sub(b.start) >= l.window {
				delete(l.buckets, k)
			}
		}
	}
	b := l.buckets[ip]
	if b == nil || now.Sub(b.start) >= l.window {
		l.buckets[ip] = &bucket{now, 1}
		return 0
	}
	if b.count >= l.max {
		return b.start.Add(l.window).Sub(now)
	}
	b.count++
	return 0
}

// limited answers RESOURCE_EXHAUSTED with RetryInfo when the client is over the auth limit.
func (s *server) limited(ctx context.Context) error {
	w := s.authRL.wait(info(ctx).ip)
	if w <= 0 {
		return nil
	}
	secs := int64((w + time.Second - 1) / time.Second)
	return failWith(connect.CodeResourceExhausted, "too many requests",
		&errdetails.RetryInfo{RetryDelay: durationpb.New(time.Duration(secs) * time.Second)})
}

// pbUser is the public view of a pilot. The name is only what the pilot set, never derived from the email.
func (s *server) pbUser(u *core.Record) *pb.User {
	return &pb.User{Id: u.Id, Name: u.GetString("name")}
}

func contextTimeout(e *core.RequestEvent, d time.Duration) (context.Context, context.CancelFunc) {
	return context.WithTimeout(e.Request.Context(), d)
}
