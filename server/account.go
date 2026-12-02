package main

import (
	"context"
	"strings"

	"connectrpc.com/connect"
	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"

	pb "github.com/linogics/updraft/server/gen/updraft/v1alpha1"
	pbc "github.com/linogics/updraft/server/gen/updraft/v1alpha1/updraftv1alpha1connect"
)

// accountSvc leaves ExportAccount and GetUsage to the UNIMPLEMENTED default.
type accountSvc struct {
	*server
	pbc.UnimplementedAccountServiceHandler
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
