package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"connectrpc.com/connect"
	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"

	pb "github.com/linogics/updraft/server/gen/updraft/v1alpha1"
	pbc "github.com/linogics/updraft/server/gen/updraft/v1alpha1/updraftv1alpha1connect"
)

// exportChunk is the size of one ExportAccountResponse.
const exportChunk = 64 << 10

type accountSvc struct {
	*server
	pbc.UnimplementedAccountServiceHandler
}

func (s *accountSvc) GetUsage(ctx context.Context, _ *pb.GetUsageRequest) (*pb.GetUsageResponse, error) {
	u, err := s.user(ctx)
	if err != nil {
		return nil, err
	}
	b, f, err := usage(s.app, u.Id)
	if err != nil {
		return nil, internal(err)
	}
	return &pb.GetUsageResponse{StorageBytes: b, StorageLimitBytes: s.limitBytes, Flights: f, FlightsLimit: s.limitFlights}, nil
}

func (s *accountSvc) DeleteAccount(ctx context.Context, r *pb.DeleteAccountRequest) (*pb.DeleteAccountResponse, error) {
	u, err := s.user(ctx)
	if err != nil {
		return nil, err
	}
	if !strings.EqualFold(r.ConfirmEmail, u.Email()) {
		return nil, fail(connect.CodeInvalidArgument, "confirm_email does not match")
	}
	err = s.app.RunInTransaction(func(tx core.App) error {
		ms, err := tx.FindRecordsByFilter("club_members", "user = {:u}", "", 0, 0, dbx.Params{"u": u.Id})
		if err != nil {
			return err
		}
		for _, m := range ms {
			if m.GetString("role") == "owner" {
				return fail(connect.CodeFailedPrecondition, "transfer or delete your clubs first")
			}
			// The tombstones stay, so the other members see the flights go.
			if err := leaveSync(tx, m.GetString("club"), u.Id); err != nil {
				return err
			}
		}
		if _, err := tx.DB().NewQuery("DELETE FROM counters WHERE id = {:id}").Bind(dbx.Params{"id": u.Id}).Execute(); err != nil {
			return err
		}
		return tx.Delete(u)
	})
	return &pb.DeleteAccountResponse{}, internal(err)
}

// chunker sends what is written to it as stream messages of at most exportChunk bytes.
type chunker struct {
	st  *connect.ServerStream[pb.ExportAccountResponse]
	buf bytes.Buffer
}

func (c *chunker) Write(p []byte) (int, error) {
	c.buf.Write(p)
	for c.buf.Len() >= exportChunk {
		if err := c.st.Send(&pb.ExportAccountResponse{Chunk: bytes.Clone(c.buf.Next(exportChunk))}); err != nil {
			return 0, err
		}
	}
	return len(p), nil
}

func (c *chunker) flush() error {
	if c.buf.Len() == 0 {
		return nil
	}
	return c.st.Send(&pb.ExportAccountResponse{Chunk: bytes.Clone(c.buf.Bytes())})
}

// obj reads the JSON object of an item.
func obj(r *core.Record) map[string]json.RawMessage {
	var m map[string]json.RawMessage
	_ = json.Unmarshal([]byte(r.GetString("data")), &m)
	if m == nil {
		m = map[string]json.RawMessage{}
	}
	return m
}

// exportFixes is the fixes of a flight in the app format.
func exportFixes(f *pb.GetFixesResponse) ([]byte, error) {
	type fix struct {
		T   float64 `json:"t"`
		Lat float64 `json:"lat"`
		Lon float64 `json:"lon"`
		Alt float64 `json:"alt"`
	}
	out := make([]fix, len(f.Fixes))
	for i, x := range f.Fixes {
		out[i] = fix{x.Time, x.Lat, x.Lon, x.Alt}
	}
	return json.Marshal(out)
}

// ExportAccount streams the app backup file, see the spec for the mapping. It never includes secrets.
func (s *accountSvc) ExportAccount(ctx context.Context, _ *pb.ExportAccountRequest, st *connect.ServerStream[pb.ExportAccountResponse]) error {
	u, err := s.user(ctx)
	if err != nil {
		return err
	}
	w := &chunker{st: st}
	if err := s.export(u.Id, w); err != nil {
		return internal(err)
	}
	return w.flush()
}

func (s *accountSvc) export(owner string, w *chunker) error {
	rows := func(coll string) ([]*core.Record, error) {
		return s.app.FindRecordsByFilter("items", "owner = {:o} && coll = {:c} && deleted = false", "seq", 0, 0, dbx.Params{"o": owner, "c": coll})
	}
	// list writes `"name":[...]`. A nil entry from fn skips the item.
	list := func(name, coll string, fn func(*core.Record) (any, error)) error {
		recs, err := rows(coll)
		if err != nil {
			return err
		}
		_, _ = w.Write([]byte(`,"` + name + `":[`))
		n := 0
		for _, r := range recs {
			v, err := fn(r)
			if err != nil {
				return err
			}
			if v == nil {
				continue
			}
			b, err := json.Marshal(v)
			if err != nil {
				return err
			}
			if n++; n > 1 {
				_, _ = w.Write([]byte(","))
			}
			if _, err := w.Write(b); err != nil {
				return err
			}
		}
		_, err = w.Write([]byte("]"))
		return err
	}
	// A flight is split in two lists, so the flights collection is read twice.
	// A flight flagged with a track but without uploaded fixes is exported as manual.
	missing := map[string]bool{}
	flight := func(wantTrack bool) func(*core.Record) (any, error) {
		return func(r *core.Record) (any, error) {
			m := obj(r)
			m["id"], _ = json.Marshal(r.GetString("iid"))
			var has bool
			_ = json.Unmarshal(m["hasTrack"], &has)

			if !wantTrack {
				if has && !missing[r.GetString("iid")] {
					return nil, nil
				}
				m["hasTrack"], m["manual"] = json.RawMessage("false"), json.RawMessage("true")
				return m, nil
			}
			if !has {
				return nil, nil
			}
			f, err := s.fixes(owner, r.GetString("iid"))
			var ce *connect.Error
			if errors.As(err, &ce) && ce.Code() == connect.CodeNotFound {
				missing[r.GetString("iid")] = true
				return nil, nil
			}
			if err != nil {
				return nil, err
			}
			m["fixes"], err = exportFixes(f)
			return m, err
		}
	}

	ts, _ := json.Marshal(time.Now().UTC().Format(time.RFC3339Nano))
	_, _ = w.Write(append([]byte(`{"app":"updraft","version":1,"exportedAt":`), ts...))
	if err := list("flights", "flights", flight(true)); err != nil {
		return err
	}
	if err := list("manual", "flights", flight(false)); err != nil {
		return err
	}
	if err := list("cameraPaths", "camera_paths", func(r *core.Record) (any, error) {
		t, ok := obj(r)["tracks"]
		if !ok {
			return nil, nil
		}
		k, _ := json.Marshal(r.GetString("iid"))
		return map[string]json.RawMessage{"key": k, "tracks": t}, nil
	}); err != nil {
		return err
	}
	if err := list("routes", "routes", func(r *core.Record) (any, error) {
		m := obj(r)
		m["id"], _ = json.Marshal(r.GetString("iid"))
		return m, nil
	}); err != nil {
		return err
	}
	prefs, err := rows("prefs")
	if err != nil {
		return err
	}
	p := json.RawMessage("{}")
	for _, r := range prefs {
		if r.GetString("iid") == "account" {
			p = json.RawMessage(r.GetString("data"))
		}
	}
	_, _ = w.Write([]byte(`,"prefs":`))
	_, _ = w.Write(p)
	_, err = w.Write([]byte("}"))
	return err
}
