package httpapi

import (
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/gorilla/websocket"

	"webcall/apps/api/internal/domain"
	"webcall/apps/api/internal/realtime"
	"webcall/apps/api/internal/service"
)

type Router struct {
	store *service.MemoryStore
	calls *service.CallService
	hub   *realtime.Hub
}

func NewRouter(store *service.MemoryStore, calls *service.CallService, hub *realtime.Hub) http.Handler {
	return NewRouterWithStatic(store, calls, hub, "")
}

func NewRouterWithStatic(store *service.MemoryStore, calls *service.CallService, hub *realtime.Hub, staticDir string) http.Handler {
	api := &Router{store: store, calls: calls, hub: hub}
	r := chi.NewRouter()
	r.Use(middleware.RequestID)
	r.Use(middleware.Recoverer)

	r.Get("/healthz", api.health)
	r.Post("/api/sessions/anonymous", api.createAnonymousSession)
	r.Get("/api/sessions/current", api.currentSession)
	r.Post("/api/calls", api.createCall)
	r.Post("/api/calls/{callID}/accept", api.acceptCall)
	r.Post("/api/calls/{callID}/end", api.endCall)
	r.Post("/api/client-events", api.clientEvent)
	r.Get("/ws", api.websocket)
	if staticDir != "" {
		r.NotFound(staticFallback(staticDir))
	}
	return r
}

func staticFallback(staticDir string) http.HandlerFunc {
	fileServer := http.FileServer(http.Dir(staticDir))
	return func(w http.ResponseWriter, req *http.Request) {
		if req.Method != http.MethodGet && req.Method != http.MethodHead {
			writeError(w, http.StatusNotFound, "not_found")
			return
		}
		requestedPath := strings.TrimPrefix(filepath.Clean(req.URL.Path), string(filepath.Separator))
		if requestedPath == "." || requestedPath == "" {
			req.URL.Path = "/"
			fileServer.ServeHTTP(w, req)
			return
		}
		if _, err := os.Stat(filepath.Join(staticDir, requestedPath)); err == nil {
			fileServer.ServeHTTP(w, req)
			return
		}
		http.ServeFile(w, req, filepath.Join(staticDir, "index.html"))
	}
}

func (r *Router) health(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (r *Router) createAnonymousSession(w http.ResponseWriter, _ *http.Request) {
	user, session, err := r.store.CreateAnonymousSession()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "session_create_failed")
		return
	}
	writeJSON(w, http.StatusCreated, map[string]string{
		"userId":       user.ID,
		"numericId":    user.NumericID,
		"sessionToken": session.Token,
	})
}

func (r *Router) currentSession(w http.ResponseWriter, req *http.Request) {
	user, ok := r.authenticate(req)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{
		"userId":    user.ID,
		"numericId": user.NumericID,
	})
}

func (r *Router) createCall(w http.ResponseWriter, req *http.Request) {
	user, ok := r.authenticate(req)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}

	var body struct {
		Target string `json:"target"`
	}
	if err := json.NewDecoder(req.Body).Decode(&body); err != nil || body.Target == "" {
		writeError(w, http.StatusBadRequest, "invalid_target")
		return
	}

	call, err := r.calls.CreateCall(user, body.Target)
	if errors.Is(err, service.ErrUserUnavailable) {
		writeError(w, http.StatusConflict, "user_unavailable")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "call_create_failed")
		return
	}
	writeJSON(w, http.StatusCreated, call)
}

func (r *Router) acceptCall(w http.ResponseWriter, req *http.Request) {
	user, ok := r.authenticate(req)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}

	credentials, err := r.calls.AcceptCall(user, chi.URLParam(req, "callID"))
	if errors.Is(err, service.ErrCallNotFound) {
		writeError(w, http.StatusNotFound, "call_not_found")
		return
	}
	if errors.Is(err, service.ErrCallForbidden) {
		writeError(w, http.StatusForbidden, "call_forbidden")
		return
	}
	if errors.Is(err, service.ErrCallNotRinging) {
		writeError(w, http.StatusConflict, "call_not_ringing")
		return
	}
	if errors.Is(err, service.ErrUserUnavailable) {
		writeError(w, http.StatusConflict, "user_unavailable")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "call_accept_failed")
		return
	}
	writeJSON(w, http.StatusOK, map[string]domain.RoomCredentials{"room": credentials})
}

func (r *Router) endCall(w http.ResponseWriter, req *http.Request) {
	user, ok := r.authenticate(req)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}

	call, err := r.calls.EndCall(user, chi.URLParam(req, "callID"))
	if errors.Is(err, service.ErrCallNotFound) {
		writeError(w, http.StatusNotFound, "call_not_found")
		return
	}
	if errors.Is(err, service.ErrCallForbidden) {
		writeError(w, http.StatusForbidden, "call_forbidden")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "call_end_failed")
		return
	}
	writeJSON(w, http.StatusOK, call)
}

func (r *Router) clientEvent(w http.ResponseWriter, req *http.Request) {
	user, ok := r.authenticate(req)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}

	var event struct {
		EventID   string         `json:"eventId"`
		ClientID  string         `json:"clientId"`
		Timestamp string         `json:"timestamp"`
		Type      string         `json:"type"`
		CallID    string         `json:"callId"`
		RoomID    string         `json:"roomId"`
		Data      map[string]any `json:"data"`
	}
	if err := json.NewDecoder(req.Body).Decode(&event); err != nil || event.Type == "" {
		writeError(w, http.StatusBadRequest, "invalid_client_event")
		return
	}

	slog.Info("client event",
		"eventId", event.EventID,
		"clientId", event.ClientID,
		"timestamp", event.Timestamp,
		"type", event.Type,
		"userId", user.ID,
		"numericId", user.NumericID,
		"callId", event.CallID,
		"roomId", event.RoomID,
		"data", event.Data,
	)
	writeJSON(w, http.StatusAccepted, map[string]string{"status": "accepted"})
}

func (r *Router) websocket(w http.ResponseWriter, req *http.Request) {
	token := req.URL.Query().Get("token")
	user, ok := r.store.UserBySession(token)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}

	upgrader := websocket.Upgrader{
		CheckOrigin: func(*http.Request) bool { return true },
	}
	conn, err := upgrader.Upgrade(w, req, nil)
	if err != nil {
		return
	}
	client := newWSClient(conn)
	r.hub.Register(user.ID, client)
	defer r.hub.Unregister(user.ID, client)

	client.Send(domain.Event{Type: "presence.online", Data: map[string]string{"userId": user.ID}})
	client.readLoop()
}

func (r *Router) authenticate(req *http.Request) (domain.User, bool) {
	token := req.Header.Get("Authorization")
	const prefix = "Bearer "
	if len(token) > len(prefix) && token[:len(prefix)] == prefix {
		return r.store.UserBySession(token[len(prefix):])
	}
	return domain.User{}, false
}

func writeJSON(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(data)
}

func writeError(w http.ResponseWriter, status int, code string) {
	writeJSON(w, status, map[string]string{"error": code})
}
