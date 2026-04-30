package service

import (
	"testing"

	"webcall/apps/api/internal/domain"
	"webcall/apps/api/internal/realtime"
)

func TestAcceptCallIssuesRoomCredentials(t *testing.T) {
	store := NewMemoryStore()
	hub := realtime.NewHub()
	calls := NewCallService(store, hub, testTokenIssuer{})

	caller, _, err := store.CreateAnonymousSession()
	if err != nil {
		t.Fatal(err)
	}
	callee, _, err := store.CreateAnonymousSession()
	if err != nil {
		t.Fatal(err)
	}
	hub.Register(caller.ID, testClient{})
	hub.Register(callee.ID, testClient{})

	call, err := calls.CreateCall(caller, callee.NumericID)
	if err != nil {
		t.Fatal(err)
	}
	credentials, err := calls.AcceptCall(callee, call.ID)
	if err != nil {
		t.Fatal(err)
	}

	if credentials.RoomID != call.RoomID {
		t.Fatalf("expected room %q, got %q", call.RoomID, credentials.RoomID)
	}
	if credentials.Token == "" || credentials.URL == "" {
		t.Fatalf("incomplete credentials: %#v", credentials)
	}
}

func TestEndCallNotifiesPeer(t *testing.T) {
	store := NewMemoryStore()
	hub := realtime.NewHub()
	calls := NewCallService(store, hub, testTokenIssuer{})

	caller, _, err := store.CreateAnonymousSession()
	if err != nil {
		t.Fatal(err)
	}
	callee, _, err := store.CreateAnonymousSession()
	if err != nil {
		t.Fatal(err)
	}
	callerClient := &recordingClient{}
	calleeClient := &recordingClient{}
	hub.Register(caller.ID, callerClient)
	hub.Register(callee.ID, calleeClient)

	call, err := calls.CreateCall(caller, callee.NumericID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := calls.EndCall(caller, call.ID); err != nil {
		t.Fatal(err)
	}

	if len(calleeClient.events) == 0 || calleeClient.events[len(calleeClient.events)-1].Type != "call.ended" {
		t.Fatalf("expected callee to receive call.ended, got %#v", calleeClient.events)
	}
	if len(callerClient.events) != 0 {
		t.Fatalf("caller should not receive own end event, got %#v", callerClient.events)
	}
}

type testTokenIssuer struct{}

func (testTokenIssuer) IssueRoomCredentials(roomID string, user domain.User) (domain.RoomCredentials, error) {
	return domain.RoomCredentials{RoomID: roomID, URL: "ws://livekit.test", Token: "token_" + user.ID}, nil
}

type testClient struct{}

func (testClient) Send(domain.Event) bool {
	return true
}

func (testClient) Close() {}

type recordingClient struct {
	events []domain.Event
}

func (c *recordingClient) Send(event domain.Event) bool {
	c.events = append(c.events, event)
	return true
}

func (c *recordingClient) Close() {}
