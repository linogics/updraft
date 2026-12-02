package main

import (
	"context"
	"strconv"

	"connectrpc.com/connect"
	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"

	pb "github.com/linogics/updraft/server/gen/updraft/v1alpha1"
	pbc "github.com/linogics/updraft/server/gen/updraft/v1alpha1/updraftv1alpha1connect"
)

type feedSvc struct {
	*server
	pbc.UnimplementedFeedServiceHandler
}

func (s *feedSvc) ListClubFlights(ctx context.Context, req *pb.ListClubFlightsRequest, st *connect.ServerStream[pb.ListClubFlightsResponse]) error {
	u, err := s.user(ctx)
	if err != nil {
		return err
	}
	if _, err := member(s.app, req.ClubId, u.Id, pb.Role_ROLE_MEMBER); err != nil {
		return err
	}
	after, limit, err := paging(req.Cursor, req.PageSize, current(s.app, req.ClubId))
	if err != nil {
		return err
	}
	for first := true; ; first = false {
		rows, err := s.app.FindRecordsByFilter("club_entries", "club = {:c} && seq > {:s}", "seq", limit, 0, dbx.Params{"c": req.ClubId, "s": after})
		if err != nil {
			return internal(err)
		}
		if len(rows) == 0 && !first {
			return nil
		}
		out := &pb.ListClubFlightsResponse{Cursor: req.Cursor}
		for _, r := range rows {
			after = int64(r.GetInt("seq"))
			out.Cursor = strconv.FormatInt(after, 10)
			f := &pb.ClubFlight{Key: r.Id, Version: out.Cursor, Deleted: r.GetBool("deleted")}
			if !f.Deleted {
				f.OwnerId = r.GetString("owner")
				f.Mine = f.OwnerId == u.Id
				f.Summary = []byte(r.GetString("summary"))
				f.HasTrack = r.GetBool("hasTrack")
				f.AllowOriginal = r.GetBool("allowOriginal")
			}
			out.Flights = append(out.Flights, f)
		}
		if err := st.Send(out); err != nil {
			return err
		}
		if len(rows) < limit {
			return nil
		}
	}
}

// entry finds a live club entry for a member. Everything else is NOT_FOUND.
func (s *feedSvc) entry(ctx context.Context, club, key string) (*core.Record, error) {
	u, err := s.user(ctx)
	if err != nil {
		return nil, err
	}
	if _, err := member(s.app, club, u.Id, pb.Role_ROLE_MEMBER); err != nil {
		return nil, err
	}
	e := find(s.app, "club_entries", "id = {:k} && club = {:c} && deleted = false", dbx.Params{"k": key, "c": club})
	if e == nil {
		return nil, fail(connect.CodeNotFound, "flight not found")
	}
	return e, nil
}

func (s *feedSvc) GetClubFixes(ctx context.Context, r *pb.GetClubFixesRequest) (*pb.GetClubFixesResponse, error) {
	e, err := s.entry(ctx, r.ClubId, r.Key)
	if err != nil {
		return nil, err
	}
	f, err := s.fixes(e.GetString("owner"), e.GetString("flight"))
	if err != nil {
		return nil, err
	}
	return &pb.GetClubFixesResponse{Fixes: f.Fixes}, nil
}

func (s *feedSvc) GetClubOriginal(ctx context.Context, r *pb.GetClubOriginalRequest) (*pb.GetClubOriginalResponse, error) {
	e, err := s.entry(ctx, r.ClubId, r.Key)
	if err != nil {
		return nil, err
	}
	if !e.GetBool("allowOriginal") {
		return nil, fail(connect.CodePermissionDenied, "the pilot did not allow the original")
	}
	t, b, err := s.getTrack(e.GetString("owner"), e.GetString("flight"), "original")
	if err != nil {
		return nil, err
	}
	return &pb.GetClubOriginalResponse{Content: b, ContentType: t.GetString("mime"), Name: t.GetString("name")}, nil
}
