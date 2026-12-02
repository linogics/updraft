package main

import (
	"context"
	"encoding/json"
	"slices"
	"time"

	"connectrpc.com/connect"
	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/security"
	"github.com/pocketbase/pocketbase/tools/types"
	"google.golang.org/protobuf/types/known/timestamppb"

	pb "github.com/linogics/updraft/server/gen/updraft/v1alpha1"
	pbc "github.com/linogics/updraft/server/gen/updraft/v1alpha1/updraftv1alpha1connect"
)

const inviteLife = 7 * 24 * time.Hour

var roles = map[string]pb.Role{"member": pb.Role_ROLE_MEMBER, "admin": pb.Role_ROLE_ADMIN, "owner": pb.Role_ROLE_OWNER}

// syncClubs keeps the club entries of one flight in step with its data. body is nil for a tombstone.
// An entry exists once a flight was shared with a club the owner belongs to, and is only ever marked deleted.
func syncClubs(tx core.App, owner, flight string, body map[string]json.RawMessage) error {
	var shared []string
	if raw, ok := body["clubs"]; ok {
		_ = json.Unmarshal(raw, &shared)
	}
	var live []string
	for _, c := range shared {
		if !slices.Contains(live, c) && find(tx, "club_members", "club = {:c} && user = {:u}", dbx.Params{"c": c, "u": owner}) != nil {
			live = append(live, c)
		}
	}
	entries, err := tx.FindRecordsByFilter("club_entries", "owner = {:o} && flight = {:f}", "", 0, 0, dbx.Params{"o": owner, "f": flight})
	if err != nil {
		return err
	}
	for _, e := range entries {
		if !slices.Contains(live, e.GetString("club")) && !e.GetBool("deleted") {
			if err := tombstone(tx, e); err != nil {
				return err
			}
		}
	}
	var hasTrack, allowOriginal bool
	_ = json.Unmarshal(body["hasTrack"], &hasTrack)
	_ = json.Unmarshal(body["allowOriginal"], &allowOriginal)
	for _, c := range live {
		i := slices.IndexFunc(entries, func(e *core.Record) bool { return e.GetString("club") == c })
		var e *core.Record
		if i >= 0 {
			e = entries[i]
		} else {
			e = core.NewRecord(mustCollection(tx, "club_entries"))
			e.Set("club", c)
			e.Set("owner", owner)
			e.Set("flight", flight)
		}
		e.Set("deleted", false)
		if sum := body["club"]; len(sum) > 0 && string(sum) != "null" {
			e.Set("summary", types.JSONRaw(sum))
		} else {
			e.Set("summary", nil)
		}
		e.Set("hasTrack", hasTrack)
		e.Set("allowOriginal", allowOriginal)
		n, err := next(tx, c)
		if err != nil {
			return err
		}
		e.Set("seq", n)
		if err := tx.Save(e); err != nil {
			return err
		}
	}
	return nil
}

func tombstone(tx core.App, e *core.Record) error {
	n, err := next(tx, e.GetString("club"))
	if err != nil {
		return err
	}
	e.Set("deleted", true)
	e.Set("summary", nil)
	e.Set("hasTrack", false)
	e.Set("allowOriginal", false)
	e.Set("seq", n)
	return tx.Save(e)
}

// joinSync shows the flights a new member already shared with the club.
func joinSync(tx core.App, club, uid string) error {
	flights, err := tx.FindRecordsByFilter("items", "owner = {:o} && coll = 'flights' && deleted = false", "", 0, 0, dbx.Params{"o": uid})
	if err != nil {
		return err
	}
	for _, f := range flights {
		var body map[string]json.RawMessage
		var shared []string
		_ = json.Unmarshal([]byte(f.GetString("data")), &body)
		_ = json.Unmarshal(body["clubs"], &shared)
		if slices.Contains(shared, club) {
			if err := syncClubs(tx, uid, f.GetString("iid"), body); err != nil {
				return err
			}
		}
	}
	return nil
}

// leaveSync takes the flights of a pilot out of the feed of a club.
func leaveSync(tx core.App, club, uid string) error {
	entries, err := tx.FindRecordsByFilter("club_entries", "club = {:c} && owner = {:o} && deleted = false", "", 0, 0, dbx.Params{"c": club, "o": uid})
	if err != nil {
		return err
	}
	for _, e := range entries {
		if err := tombstone(tx, e); err != nil {
			return err
		}
	}
	return nil
}

type clubSvc struct {
	*server
	pbc.UnimplementedClubServiceHandler
}

// member returns the membership of the pilot. A non member gets NOT_FOUND, a role below min gets PERMISSION_DENIED.
func member(app core.App, club, uid string, min pb.Role) (*core.Record, error) {
	m := find(app, "club_members", "club = {:c} && user = {:u}", dbx.Params{"c": club, "u": uid})
	if m == nil {
		return nil, fail(connect.CodeNotFound, "club not found")
	}
	if roles[m.GetString("role")] < min {
		return nil, fail(connect.CodePermissionDenied, "your role does not allow this")
	}
	return m, nil
}

func clubMsg(c *core.Record, role string) *pb.Club {
	return &pb.Club{Id: c.Id, Name: c.GetString("name"), Description: c.GetString("description"), Role: roles[role]}
}

func checkClub(name, desc string, questions []string) error {
	if n := len(name); n < 1 || n > 200 || len(desc) > 2000 {
		return fail(connect.CodeInvalidArgument, "name is 1 to 200 bytes, description at most 2000")
	}
	if len(questions) > 0 {
		return fail(connect.CodeInvalidArgument, "this server has no question forms")
	}
	return nil
}

func (s *clubSvc) ListClubs(ctx context.Context, _ *pb.ListClubsRequest) (*pb.ListClubsResponse, error) {
	u, err := s.user(ctx)
	if err != nil {
		return nil, err
	}
	ms, err := s.app.FindRecordsByFilter("club_members", "user = {:u}", "created", 0, 0, dbx.Params{"u": u.Id})
	if err != nil {
		return nil, internal(err)
	}
	out := &pb.ListClubsResponse{}
	for _, m := range ms {
		if c, err := s.app.FindRecordById("clubs", m.GetString("club")); err == nil {
			out.Clubs = append(out.Clubs, clubMsg(c, m.GetString("role")))
		}
	}
	return out, nil
}

func (s *clubSvc) CreateClub(ctx context.Context, r *pb.CreateClubRequest) (*pb.CreateClubResponse, error) {
	u, err := s.user(ctx)
	if err != nil {
		return nil, err
	}
	if err := checkClub(r.Name, r.Description, r.Questions); err != nil {
		return nil, err
	}
	var c *core.Record
	err = s.app.RunInTransaction(func(tx core.App) error {
		c = core.NewRecord(mustCollection(tx, "clubs"))
		c.Set("name", r.Name)
		c.Set("description", r.Description)
		if err := tx.Save(c); err != nil {
			return err
		}
		return addMember(tx, c.Id, u.Id, "owner")
	})
	if err != nil {
		return nil, internal(err)
	}
	return &pb.CreateClubResponse{Club: clubMsg(c, "owner")}, nil
}

func addMember(tx core.App, club, uid, role string) error {
	m := core.NewRecord(mustCollection(tx, "club_members"))
	m.Set("club", club)
	m.Set("user", uid)
	m.Set("role", role)
	return tx.Save(m)
}

func (s *clubSvc) UpdateClub(ctx context.Context, r *pb.UpdateClubRequest) (*pb.UpdateClubResponse, error) {
	u, err := s.user(ctx)
	if err != nil {
		return nil, err
	}
	m, err := member(s.app, r.ClubId, u.Id, pb.Role_ROLE_ADMIN)
	if err != nil {
		return nil, err
	}
	if err := checkClub(r.Name, r.Description, r.Questions); err != nil {
		return nil, err
	}
	c, err := s.app.FindRecordById("clubs", r.ClubId)
	if err != nil {
		return nil, internal(err)
	}
	c.Set("name", r.Name)
	c.Set("description", r.Description)
	if err := s.app.Save(c); err != nil {
		return nil, internal(err)
	}
	return &pb.UpdateClubResponse{Club: clubMsg(c, m.GetString("role"))}, nil
}

func (s *clubSvc) DeleteClub(ctx context.Context, r *pb.DeleteClubRequest) (*pb.DeleteClubResponse, error) {
	u, err := s.user(ctx)
	if err != nil {
		return nil, err
	}
	if _, err := member(s.app, r.ClubId, u.Id, pb.Role_ROLE_OWNER); err != nil {
		return nil, err
	}
	err = s.app.RunInTransaction(func(tx core.App) error {
		c, err := tx.FindRecordById("clubs", r.ClubId)
		if err != nil {
			return err
		}
		if err := tx.Delete(c); err != nil {
			return err
		}
		_, err = tx.DB().NewQuery("DELETE FROM counters WHERE id = {:id}").Bind(dbx.Params{"id": r.ClubId}).Execute()
		return err
	})
	return &pb.DeleteClubResponse{}, internal(err)
}

func invite(r *core.Record) *pb.Invite {
	return &pb.Invite{Token: r.GetString("token"), ExpireTime: timestamppb.New(r.GetDateTime("expires").Time())}
}

func (s *clubSvc) CreateInvite(ctx context.Context, r *pb.CreateInviteRequest) (*pb.CreateInviteResponse, error) {
	u, err := s.user(ctx)
	if err != nil {
		return nil, err
	}
	if _, err := member(s.app, r.ClubId, u.Id, pb.Role_ROLE_ADMIN); err != nil {
		return nil, err
	}
	exp := time.Now().Add(inviteLife)
	if r.ExpireTime != nil {
		exp = r.ExpireTime.AsTime()
		if !exp.After(time.Now()) {
			return nil, fail(connect.CodeInvalidArgument, "expire_time is in the past")
		}
	}
	inv := core.NewRecord(mustCollection(s.app, "invites"))
	inv.Set("club", r.ClubId)
	inv.Set("token", security.RandomString(32))
	inv.Set("expires", exp)
	if err := s.app.Save(inv); err != nil {
		return nil, internal(err)
	}
	return &pb.CreateInviteResponse{Invite: invite(inv)}, nil
}

func (s *clubSvc) ListInvites(ctx context.Context, r *pb.ListInvitesRequest) (*pb.ListInvitesResponse, error) {
	u, err := s.user(ctx)
	if err != nil {
		return nil, err
	}
	if _, err := member(s.app, r.ClubId, u.Id, pb.Role_ROLE_ADMIN); err != nil {
		return nil, err
	}
	rows, err := s.app.FindRecordsByFilter("invites", "club = {:c} && expires > {:now}", "expires", 0, 0,
		dbx.Params{"c": r.ClubId, "now": types.NowDateTime().String()})
	if err != nil {
		return nil, internal(err)
	}
	out := &pb.ListInvitesResponse{}
	for _, i := range rows {
		out.Invites = append(out.Invites, invite(i))
	}
	return out, nil
}

func (s *clubSvc) RevokeInvite(ctx context.Context, r *pb.RevokeInviteRequest) (*pb.RevokeInviteResponse, error) {
	u, err := s.user(ctx)
	if err != nil {
		return nil, err
	}
	if _, err := member(s.app, r.ClubId, u.Id, pb.Role_ROLE_ADMIN); err != nil {
		return nil, err
	}
	inv := find(s.app, "invites", "club = {:c} && token = {:t}", dbx.Params{"c": r.ClubId, "t": r.Token})
	if inv == nil {
		return nil, fail(connect.CodeNotFound, "invite not found")
	}
	return &pb.RevokeInviteResponse{}, internal(s.app.Delete(inv))
}

// liveInvite finds a token that is not revoked or expired.
func (s *server) liveInvite(token string) (*core.Record, *core.Record, error) {
	inv := find(s.app, "invites", "token = {:t} && expires > {:now}", dbx.Params{"t": token, "now": types.NowDateTime().String()})
	if inv == nil {
		return nil, nil, fail(connect.CodeNotFound, "invite not found")
	}
	c, err := s.app.FindRecordById("clubs", inv.GetString("club"))
	return inv, c, internal(err)
}

func (s *clubSvc) GetInvite(ctx context.Context, r *pb.GetInviteRequest) (*pb.GetInviteResponse, error) {
	if _, err := s.user(ctx); err != nil {
		return nil, err
	}
	_, c, err := s.liveInvite(r.Token)
	if err != nil {
		return nil, err
	}
	return &pb.GetInviteResponse{ClubName: c.GetString("name"), ClubDescription: c.GetString("description")}, nil
}

func (s *clubSvc) JoinClub(ctx context.Context, r *pb.JoinClubRequest) (*pb.JoinClubResponse, error) {
	u, err := s.user(ctx)
	if err != nil {
		return nil, err
	}
	_, c, err := s.liveInvite(r.Token)
	if err != nil {
		return nil, err
	}
	role := "member"
	err = s.app.RunInTransaction(func(tx core.App) error {
		if m := find(tx, "club_members", "club = {:c} && user = {:u}", dbx.Params{"c": c.Id, "u": u.Id}); m != nil {
			role = m.GetString("role")
			return nil
		}
		if err := addMember(tx, c.Id, u.Id, role); err != nil {
			return err
		}
		return joinSync(tx, c.Id, u.Id)
	})
	if err != nil {
		return nil, internal(err)
	}
	return &pb.JoinClubResponse{Result: &pb.JoinClubResponse_Club{Club: clubMsg(c, role)}}, nil
}

func (s *clubSvc) ListMembers(ctx context.Context, r *pb.ListMembersRequest) (*pb.ListMembersResponse, error) {
	u, err := s.user(ctx)
	if err != nil {
		return nil, err
	}
	if _, err := member(s.app, r.ClubId, u.Id, pb.Role_ROLE_MEMBER); err != nil {
		return nil, err
	}
	ms, err := s.app.FindRecordsByFilter("club_members", "club = {:c}", "created", 0, 0, dbx.Params{"c": r.ClubId})
	if err != nil {
		return nil, internal(err)
	}
	out := &pb.ListMembersResponse{}
	for _, m := range ms {
		p, err := s.app.FindRecordById("users", m.GetString("user"))
		if err != nil {
			continue
		}
		out.Members = append(out.Members, &pb.Member{Pilot: s.pbUser(p), Role: roles[m.GetString("role")], JoinTime: timestamppb.New(m.GetDateTime("created").Time())})
	}
	return out, nil
}

// target finds another member for the admin calls. The owner cannot be the target.
func (s *clubSvc) target(club, uid string) (*core.Record, error) {
	t := find(s.app, "club_members", "club = {:c} && user = {:u}", dbx.Params{"c": club, "u": uid})
	if t == nil {
		return nil, fail(connect.CodeNotFound, "member not found")
	}
	if t.GetString("role") == "owner" {
		return nil, fail(connect.CodePermissionDenied, "the owner cannot be changed or removed")
	}
	return t, nil
}

func (s *clubSvc) SetRole(ctx context.Context, r *pb.SetRoleRequest) (*pb.SetRoleResponse, error) {
	u, err := s.user(ctx)
	if err != nil {
		return nil, err
	}
	if _, err := member(s.app, r.ClubId, u.Id, pb.Role_ROLE_ADMIN); err != nil {
		return nil, err
	}
	if r.Role != pb.Role_ROLE_MEMBER && r.Role != pb.Role_ROLE_ADMIN {
		return nil, fail(connect.CodeInvalidArgument, "role must be member or admin")
	}
	t, err := s.target(r.ClubId, r.UserId)
	if err != nil {
		return nil, err
	}
	t.Set("role", map[pb.Role]string{pb.Role_ROLE_MEMBER: "member", pb.Role_ROLE_ADMIN: "admin"}[r.Role])
	return &pb.SetRoleResponse{}, internal(s.app.Save(t))
}

func (s *clubSvc) drop(m *core.Record) error {
	return internal(s.app.RunInTransaction(func(tx core.App) error {
		if err := tx.Delete(m); err != nil {
			return err
		}
		return leaveSync(tx, m.GetString("club"), m.GetString("user"))
	}))
}

func (s *clubSvc) RemoveMember(ctx context.Context, r *pb.RemoveMemberRequest) (*pb.RemoveMemberResponse, error) {
	u, err := s.user(ctx)
	if err != nil {
		return nil, err
	}
	if _, err := member(s.app, r.ClubId, u.Id, pb.Role_ROLE_ADMIN); err != nil {
		return nil, err
	}
	t, err := s.target(r.ClubId, r.UserId)
	if err != nil {
		return nil, err
	}
	return &pb.RemoveMemberResponse{}, s.drop(t)
}

func (s *clubSvc) LeaveClub(ctx context.Context, r *pb.LeaveClubRequest) (*pb.LeaveClubResponse, error) {
	u, err := s.user(ctx)
	if err != nil {
		return nil, err
	}
	m, err := member(s.app, r.ClubId, u.Id, pb.Role_ROLE_MEMBER)
	if err != nil {
		return nil, err
	}
	if m.GetString("role") == "owner" {
		return nil, fail(connect.CodeFailedPrecondition, "transfer the club before you leave")
	}
	return &pb.LeaveClubResponse{}, s.drop(m)
}

func (s *clubSvc) TransferOwnership(ctx context.Context, r *pb.TransferOwnershipRequest) (*pb.TransferOwnershipResponse, error) {
	u, err := s.user(ctx)
	if err != nil {
		return nil, err
	}
	me, err := member(s.app, r.ClubId, u.Id, pb.Role_ROLE_OWNER)
	if err != nil {
		return nil, err
	}
	if r.UserId == u.Id {
		return nil, fail(connect.CodeInvalidArgument, "pick another member")
	}
	t, err := s.target(r.ClubId, r.UserId)
	if err != nil {
		return nil, err
	}
	me.Set("role", "admin")
	t.Set("role", "owner")
	return &pb.TransferOwnershipResponse{}, internal(s.app.RunInTransaction(func(tx core.App) error {
		if err := tx.Save(me); err != nil {
			return err
		}
		return tx.Save(t)
	}))
}
