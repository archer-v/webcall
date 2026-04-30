package httpapi

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"webcall/apps/api/internal/domain"
	"webcall/apps/api/internal/realtime"
	"webcall/apps/api/internal/service"
)

func testServer() http.Handler {
	store := service.NewMemoryStore()
	hub := realtime.NewHub()
	return NewRouter(store, service.NewCallService(store, hub, fakeHTTPTokenIssuer{}), hub)
}

type fakeHTTPTokenIssuer struct{}

func (fakeHTTPTokenIssuer) IssueRoomCredentials(roomID string, user domain.User) (domain.RoomCredentials, error) {
	return domain.RoomCredentials{RoomID: roomID, URL: "ws://livekit.test", Token: "token_" + user.ID}, nil
}

func TestHealth(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "/healthz", nil)
	rec := httptest.NewRecorder()
	testServer().ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}
}

func TestAnonymousSession(t *testing.T) {
	req := httptest.NewRequest(http.MethodPost, "/api/sessions/anonymous", nil)
	rec := httptest.NewRecorder()
	testServer().ServeHTTP(rec, req)

	if rec.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d", rec.Code)
	}
	var body map[string]string
	if err := json.NewDecoder(rec.Body).Decode(&body); err != nil {
		t.Fatal(err)
	}
	if body["userId"] == "" || body["numericId"] == "" || body["sessionToken"] == "" {
		t.Fatalf("incomplete response: %#v", body)
	}
}

func TestCreateCallRequiresAuth(t *testing.T) {
	req := httptest.NewRequest(http.MethodPost, "/api/calls", bytes.NewBufferString(`{"target":"12345678"}`))
	rec := httptest.NewRecorder()
	testServer().ServeHTTP(rec, req)

	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d", rec.Code)
	}
}

func TestAcceptCallRequiresAuth(t *testing.T) {
	req := httptest.NewRequest(http.MethodPost, "/api/calls/call_1/accept", nil)
	rec := httptest.NewRecorder()
	testServer().ServeHTTP(rec, req)

	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d", rec.Code)
	}
}
