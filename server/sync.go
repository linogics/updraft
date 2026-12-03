package main

import (
	"context"
	"encoding/json"
	"io"
	"strconv"
	"unicode/utf8"

	"connectrpc.com/connect"
	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/filesystem"
	"github.com/pocketbase/pocketbase/tools/types"
	"google.golang.org/genproto/googleapis/rpc/errdetails"
	"google.golang.org/protobuf/proto"

	pb "github.com/linogics/updraft/server/gen/updraft/v1alpha1"
	pbc "github.com/linogics/updraft/server/gen/updraft/v1alpha1/updraftv1alpha1connect"
)

type syncSvc struct {
	*server
	pbc.UnimplementedSyncServiceHandler
}

func collName(c pb.Collection) (string, error) {
	switch c {
	case pb.Collection_COLLECTION_FLIGHTS:
		return "flights", nil
	case pb.Collection_COLLECTION_CAMERA_PATHS:
		return "camera_paths", nil
	case pb.Collection_COLLECTION_ROUTES:
		return "routes", nil
	case pb.Collection_COLLECTION_PREFS:
		return "prefs", nil
	}
	return "", fail(connect.CodeInvalidArgument, "unknown collection")
}

// itemRef checks the collection and id of a single item call. The prefs collection holds one item, `account`.
func itemRef(c pb.Collection, id string) (string, error) {
	coll, err := collName(c)
	if err != nil {
		return "", err
	}
	if coll == "prefs" && id != "account" {
		return "", fail(connect.CodeInvalidArgument, "the prefs item has the id account")
	}
	return coll, nil
}

func checkID(id string) error {
	if n := utf8.RuneCountInString(id); n < 1 || n > 200 {
		return fail(connect.CodeInvalidArgument, "id must be 1 to 200 characters")
	}
	return nil
}

func version(seq int64) string { return strconv.FormatInt(seq, 10) }

func itemOf(r *core.Record) *pb.Item {
	it := &pb.Item{Id: r.GetString("iid"), Version: version(int64(r.GetInt("seq"))), Deleted: r.GetBool("deleted")}
	if !it.Deleted {
		it.Data = []byte(r.GetString("data"))
		_ = json.Unmarshal([]byte(r.GetString("times")), &it.Times)
	}
	return it
}

func (s *syncSvc) ListChanges(ctx context.Context, req *pb.ListChangesRequest, st *connect.ServerStream[pb.ListChangesResponse]) error {
	u, err := s.user(ctx)
	if err != nil {
		return err
	}
	coll, err := collName(req.Collection)
	if err != nil {
		return err
	}
	after, limit, err := paging(req.Cursor, req.PageSize, current(s.app, u.Id))
	if err != nil {
		return err
	}
	for {
		rows, err := s.app.FindRecordsByFilter("items", "owner = {:o} && coll = {:c} && seq > {:s}", "seq", limit, 0,
			dbx.Params{"o": u.Id, "c": coll, "s": after})
		if err != nil {
			return internal(err)
		}
		if len(rows) == 0 {
			return nil
		}
		out := &pb.ListChangesResponse{Cursor: req.Cursor}
		for _, r := range rows {
			out.Items = append(out.Items, itemOf(r))
			after = int64(r.GetInt("seq"))
			out.Cursor = version(after)
		}
		if err := st.Send(out); err != nil {
			return err
		}
		if len(rows) < limit {
			return nil
		}
	}
}

func (s *syncSvc) GetItem(ctx context.Context, req *pb.GetItemRequest) (*pb.GetItemResponse, error) {
	u, err := s.user(ctx)
	if err != nil {
		return nil, err
	}
	coll, err := itemRef(req.Collection, req.Id)
	if err != nil {
		return nil, err
	}
	r := find(s.app, "items", "owner = {:o} && coll = {:c} && iid = {:i}", dbx.Params{"o": u.Id, "c": coll, "i": req.Id})
	if r == nil {
		return nil, fail(connect.CodeNotFound, "not found")
	}
	return &pb.GetItemResponse{Item: itemOf(r)}, nil
}

// usage is the storage in bytes (items and track files) and the number of flights of an account.
func usage(app core.App, owner string) (bytes, flights int64, err error) {
	err = app.DB().NewQuery(`SELECT
		COALESCE((SELECT SUM(LENGTH(CAST(data AS BLOB))) FROM items WHERE owner = {:o}), 0) + COALESCE((SELECT SUM(size) FROM tracks WHERE owner = {:o}), 0),
		(SELECT COUNT(*) FROM items WHERE owner = {:o} AND coll = 'flights' AND deleted = false)`).
		Bind(dbx.Params{"o": owner}).Row(&bytes, &flights)
	return
}

// over refuses a write that grows the usage past a limit. Writes that shrink it always pass.
func (s *server) over(app core.App, owner string, addBytes int64, addFlight bool) error {
	// The usage query scans the account, so skip it when this write cannot cross a limit.
	if !(s.limitBytes > 0 && addBytes > 0) && !(s.limitFlights > 0 && addFlight) {
		return nil
	}
	b, f, err := usage(app, owner)
	if err != nil {
		return err
	}
	var v []*errdetails.QuotaFailure_Violation
	if l := s.limitBytes; l > 0 && addBytes > 0 && b+addBytes > l {
		v = append(v, &errdetails.QuotaFailure_Violation{Subject: "storage_bytes", Description: "the storage limit of " + strconv.FormatInt(l, 10) + " bytes is reached"})
	}
	if l := s.limitFlights; l > 0 && addFlight && f+1 > l {
		v = append(v, &errdetails.QuotaFailure_Violation{Subject: "flights", Description: "the limit of " + strconv.FormatInt(l, 10) + " flights is reached"})
	}
	if len(v) > 0 {
		return failWith(connect.CodeResourceExhausted, "quota exceeded", &errdetails.QuotaFailure{Violations: v})
	}
	return nil
}

// write is the conditional write of PutItem (data not nil) and DeleteItem (data nil). It never merges.
func (s *server) write(u *core.Record, coll, id string, data []byte, times map[string]float64, pre *pb.Precondition) (string, error) {
	var ver string
	err := s.app.RunInTransaction(func(tx core.App) error {
		cur := find(tx, "items", "owner = {:o} && coll = {:c} && iid = {:i}", dbx.Params{"o": u.Id, "c": coll, "i": id})
		switch k := pre.GetKind().(type) {
		case *pb.Precondition_Create:
			if cur != nil {
				return failWith(connect.CodeAlreadyExists, "item exists", itemOf(cur))
			}
		case *pb.Precondition_Version:
			if cur == nil {
				return fail(connect.CodeNotFound, "not found")
			}
			if k.Version != version(int64(cur.GetInt("seq"))) {
				return failWith(connect.CodeFailedPrecondition, "stale version", itemOf(cur))
			}
		default:
			return fail(connect.CodeInvalidArgument, "precondition is required")
		}
		rec := cur
		if rec == nil {
			rec = core.NewRecord(mustCollection(tx, "items"))
			rec.Set("owner", u.Id)
			rec.Set("coll", coll)
			rec.Set("iid", id)
		}
		var body map[string]json.RawMessage
		if data == nil {
			rec.Set("deleted", true)
			rec.Set("data", nil)
			rec.Set("times", nil)
		} else {
			var old int
			if cur != nil {
				old = len(cur.GetString("data"))
			}
			if err := s.over(tx, u.Id, int64(len(data)-old), coll == "flights" && (cur == nil || cur.GetBool("deleted"))); err != nil {
				return err
			}
			_ = json.Unmarshal(data, &body)
			t, _ := json.Marshal(times)
			rec.Set("deleted", false)
			rec.Set("data", types.JSONRaw(data))
			rec.Set("times", types.JSONRaw(t))
		}
		n, err := next(tx, u.Id)
		if err != nil {
			return err
		}
		rec.Set("seq", n)
		if err := tx.Save(rec); err != nil {
			return err
		}
		ver = version(n)
		if coll != "flights" {
			return nil
		}
		if data == nil {
			tracks, err := tx.FindRecordsByFilter("tracks", "owner = {:o} && flight = {:f}", "", 0, 0, dbx.Params{"o": u.Id, "f": id})
			if err != nil {
				return err
			}
			for _, t := range tracks {
				if err := tx.Delete(t); err != nil {
					return err
				}
			}
		}
		return syncClubs(tx, u.Id, id, body)
	})
	return ver, internal(err)
}

func (s *syncSvc) PutItem(ctx context.Context, req *pb.PutItemRequest) (*pb.PutItemResponse, error) {
	u, err := s.user(ctx)
	if err != nil {
		return nil, err
	}
	coll, err := itemRef(req.Collection, req.Id)
	if err != nil {
		return nil, err
	}
	if err := checkID(req.Id); err != nil {
		return nil, err
	}
	if len(req.Data) > maxItemBytes {
		return nil, tooLarge("data", maxItemBytes)
	}
	var obj map[string]json.RawMessage
	if json.Unmarshal(req.Data, &obj) != nil || obj == nil {
		return nil, fail(connect.CodeInvalidArgument, "data must be a JSON object")
	}
	if coll == "flights" {
		if raw, ok := obj["club"]; ok && len(raw) > maxSummary {
			return nil, tooLarge("the club summary", maxSummary)
		}
	}
	v, err := s.write(u, coll, req.Id, req.Data, req.Times, req.Precondition)
	return &pb.PutItemResponse{Version: v}, err
}

func (s *syncSvc) DeleteItem(ctx context.Context, req *pb.DeleteItemRequest) (*pb.DeleteItemResponse, error) {
	u, err := s.user(ctx)
	if err != nil {
		return nil, err
	}
	coll, err := itemRef(req.Collection, req.Id)
	if err != nil {
		return nil, err
	}
	v, err := s.write(u, coll, req.Id, nil, nil, &pb.Precondition{Kind: &pb.Precondition_Version{Version: req.Version}})
	return &pb.DeleteItemResponse{Version: v}, err
}

// putTrack stores a track file once. Kinds are "original" and "fixes".
func (s *server) putTrack(u *core.Record, flight, kind, mime, name string, content []byte) error {
	if len(content) == 0 {
		return fail(connect.CodeInvalidArgument, "empty content")
	}
	if len(content) > maxTrackBytes {
		return tooLarge("track", maxTrackBytes)
	}
	return internal(s.app.RunInTransaction(func(tx core.App) error {
		f := find(tx, "items", "owner = {:o} && coll = 'flights' && iid = {:i}", dbx.Params{"o": u.Id, "i": flight})
		if f == nil || f.GetBool("deleted") {
			return fail(connect.CodeNotFound, "no such flight")
		}
		if find(tx, "tracks", "owner = {:o} && flight = {:f} && kind = {:k}", dbx.Params{"o": u.Id, "f": flight, "k": kind}) != nil {
			return fail(connect.CodeAlreadyExists, "track exists")
		}
		if err := s.over(tx, u.Id, int64(len(content)), false); err != nil {
			return err
		}
		file, err := filesystem.NewFileFromBytes(content, kind)
		if err != nil {
			return err
		}
		t := core.NewRecord(mustCollection(tx, "tracks"))
		t.Set("owner", u.Id)
		t.Set("flight", flight)
		t.Set("kind", kind)
		t.Set("name", name)
		t.Set("mime", mime)
		t.Set("file", file)
		t.Set("size", len(content))
		return tx.Save(t)
	}))
}

// getTrack reads a stored track file.
func (s *server) getTrack(owner, flight, kind string) (*core.Record, []byte, error) {
	t := find(s.app, "tracks", "owner = {:o} && flight = {:f} && kind = {:k}", dbx.Params{"o": owner, "f": flight, "k": kind})
	if t == nil {
		return nil, nil, fail(connect.CodeNotFound, "no track")
	}
	fsys, err := s.app.NewFilesystem()
	if err != nil {
		return nil, nil, internal(err)
	}
	defer fsys.Close()
	rd, err := fsys.GetReader(t.BaseFilesPath() + "/" + t.GetString("file"))
	if err != nil {
		return nil, nil, internal(err)
	}
	defer rd.Close()
	b, err := io.ReadAll(rd)
	return t, b, internal(err)
}

func (s *syncSvc) PutOriginal(ctx context.Context, r *pb.PutOriginalRequest) (*pb.PutOriginalResponse, error) {
	u, err := s.user(ctx)
	if err != nil {
		return nil, err
	}
	if len(r.ContentType) > 200 || len(r.Name) > 500 {
		return nil, fail(connect.CodeInvalidArgument, "content_type or name too long")
	}
	return &pb.PutOriginalResponse{}, s.putTrack(u, r.FlightId, "original", r.ContentType, r.Name, r.Content)
}

func (s *syncSvc) GetOriginal(ctx context.Context, r *pb.GetOriginalRequest) (*pb.GetOriginalResponse, error) {
	u, err := s.user(ctx)
	if err != nil {
		return nil, err
	}
	t, b, err := s.getTrack(u.Id, r.FlightId, "original")
	if err != nil {
		return nil, err
	}
	return &pb.GetOriginalResponse{Content: b, ContentType: t.GetString("mime"), Name: t.GetString("name")}, nil
}

// The fixes are stored as a protobuf encoded GetFixesResponse.
func (s *syncSvc) PutFixes(ctx context.Context, r *pb.PutFixesRequest) (*pb.PutFixesResponse, error) {
	u, err := s.user(ctx)
	if err != nil {
		return nil, err
	}
	if len(r.Fixes) == 0 {
		return nil, fail(connect.CodeInvalidArgument, "at least one fix")
	}
	b, err := proto.Marshal(&pb.GetFixesResponse{Fixes: r.Fixes})
	if err != nil {
		return nil, internal(err)
	}
	return &pb.PutFixesResponse{}, s.putTrack(u, r.FlightId, "fixes", "application/x-protobuf", "", b)
}

func (s *syncSvc) GetFixes(ctx context.Context, r *pb.GetFixesRequest) (*pb.GetFixesResponse, error) {
	u, err := s.user(ctx)
	if err != nil {
		return nil, err
	}
	return s.fixes(u.Id, r.FlightId)
}

func (s *server) fixes(owner, flight string) (*pb.GetFixesResponse, error) {
	_, b, err := s.getTrack(owner, flight, "fixes")
	if err != nil {
		return nil, err
	}
	out := &pb.GetFixesResponse{}
	return out, internal(proto.Unmarshal(b, out))
}
