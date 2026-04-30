package service

import (
	"errors"
	"time"

	"webcall/apps/api/internal/domain"
	"webcall/apps/api/internal/realtime"
)

var ErrUserUnavailable = errors.New("user unavailable")

type CallService struct {
	store *MemoryStore
	hub   *realtime.Hub
}

func NewCallService(store *MemoryStore, hub *realtime.Hub) *CallService {
	return &CallService{store: store, hub: hub}
}

func (s *CallService) CreateCall(caller domain.User, target string) (domain.Call, error) {
	callee, ok := s.store.FindUser(target)
	if !ok || !s.hub.IsOnline(callee.ID) || callee.ID == caller.ID {
		return domain.Call{}, ErrUserUnavailable
	}

	call := domain.Call{
		ID:        "call_" + randomHex(8),
		RoomID:    "room_" + randomHex(8),
		CallerID:  caller.ID,
		CalleeID:  callee.ID,
		Status:    domain.CallStatusRinging,
		CreatedAt: time.Now().UTC(),
	}
	s.store.SaveCall(call)
	s.hub.Send(callee.ID, domain.Event{
		Type: "call.incoming",
		Data: map[string]any{
			"callId":          call.ID,
			"roomId":          call.RoomID,
			"callerId":        caller.ID,
			"callerNumericId": caller.NumericID,
		},
	})
	return call, nil
}
