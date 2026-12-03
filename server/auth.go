package main

import (
	"context"
	"errors"
	"net/mail"
	"os"

	"connectrpc.com/connect"
	"github.com/pocketbase/pocketbase/core"

	pb "github.com/linogics/updraft/server/gen/updraft/v1alpha1"
	pbc "github.com/linogics/updraft/server/gen/updraft/v1alpha1/updraftv1alpha1connect"
)

type metaSvc struct {
	*server
}

func (s *metaSvc) GetCapabilities(context.Context, *pb.GetCapabilitiesRequest) (*pb.GetCapabilitiesResponse, error) {
	auth := &pb.AuthMethods{Password: true, Signup: s.signup()}
	for _, p := range s.oauthProviders() {
		auth.Oauth = append(auth.Oauth, &pb.OAuthProvider{Id: p.id, Label: p.label})
	}
	return &pb.GetCapabilitiesResponse{
		Auth:     auth,
		Limits:   &pb.Limits{MaxPage: maxPage, MaxItemBytes: maxItemBytes, MaxTrackBytes: maxTrackBytes},
		Features: []pb.Feature{pb.Feature_FEATURE_CLUBS, pb.Feature_FEATURE_USAGE},
	}, nil
}

type authSvc struct {
	*server
	pbc.UnimplementedAuthServiceHandler
}

// session issues a PocketBase auth token for the account.
func (s *server) session(u *core.Record) (*pb.Session, error) {
	tok, err := u.NewAuthToken()
	if err != nil {
		return nil, internal(err)
	}
	return &pb.Session{Token: tok, User: s.pbUser(u)}, nil
}

func (s *authSvc) SignIn(ctx context.Context, r *pb.SignInRequest) (*pb.SignInResponse, error) {
	if err := s.limited(ctx); err != nil {
		return nil, err
	}
	u, err := s.app.FindAuthRecordByEmail("users", r.Email)
	// An unknown email gets the same answer as a wrong password.
	if err != nil || !u.ValidatePassword(r.Password) {
		return nil, fail(connect.CodeUnauthenticated, "wrong email or password")
	}
	sess, err := s.session(u)
	return &pb.SignInResponse{Session: sess}, err
}

func (s *authSvc) SignUp(ctx context.Context, r *pb.SignUpRequest) (*pb.SignUpResponse, error) {
	if err := s.limited(ctx); err != nil {
		return nil, err
	}
	if !s.signup() {
		return nil, fail(connect.CodePermissionDenied, "signup is disabled")
	}
	if _, err := mail.ParseAddress(r.Email); err != nil || len(r.Password) < 8 || len(r.Password) > 72 {
		return nil, fail(connect.CodeInvalidArgument, "invalid email or password")
	}
	if _, err := s.app.FindAuthRecordByEmail("users", r.Email); err == nil {
		return nil, fail(connect.CodeAlreadyExists, "email is taken")
	}
	u := core.NewRecord(mustCollection(s.app, "users"))
	u.SetEmail(r.Email)
	u.SetPassword(r.Password)
	if err := s.app.Save(u); err != nil {
		return nil, fail(connect.CodeInvalidArgument, "invalid email or password")
	}
	sess, err := s.session(u)
	return &pb.SignUpResponse{Session: sess}, err
}

// SignOut only checks the token. A PocketBase token is stateless, so the client drops it and it ends at its expiry.
func (s *authSvc) SignOut(ctx context.Context, _ *pb.SignOutRequest) (*pb.SignOutResponse, error) {
	_, err := s.user(ctx)
	return &pb.SignOutResponse{}, err
}

func mustCollection(app core.App, name string) *core.Collection {
	c, err := app.FindCachedCollectionByNameOrId(name)
	if err != nil {
		panic(err)
	}
	return c
}

// seed creates two test pilots in an empty server when UPDRAFT_SEED is true.
func (s *server) seed() error {
	if os.Getenv("UPDRAFT_SEED") != "true" {
		return nil
	}
	n, err := s.app.CountRecords("users")
	if err != nil || n > 0 {
		return err
	}
	for _, email := range []string{"pilot-a@test.local", "pilot-b@test.local"} {
		u := core.NewRecord(mustCollection(s.app, "users"))
		u.SetEmail(email)
		u.SetPassword("secret-pass-1")
		u.SetVerified(true)
		if err := s.app.Save(u); err != nil {
			return errors.Join(errors.New("seed"), err)
		}
	}
	return nil
}
