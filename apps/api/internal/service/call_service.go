package service

import (
	"errors"
	"time"

	"webcall/apps/api/internal/domain"
	"webcall/apps/api/internal/realtime"
)

var (
	ErrUserUnavailable = errors.New("user unavailable")
	ErrCallNotFound    = errors.New("call not found")
	ErrCallForbidden   = errors.New("call forbidden")
	ErrCallNotRinging  = errors.New("call not ringing")
)

type CallService struct {
	store  *MemoryStore
	hub    *realtime.Hub
	tokens TokenIssuer
}

func NewCallService(store *MemoryStore, hub *realtime.Hub, tokens TokenIssuer) *CallService {
	return &CallService{store: store, hub: hub, tokens: tokens}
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

func (s *CallService) AcceptCall(callee domain.User, callID string) (domain.RoomCredentials, error) {
	call, ok := s.store.CallByID(callID)
	if !ok {
		return domain.RoomCredentials{}, ErrCallNotFound
	}
	if call.CalleeID != callee.ID {
		return domain.RoomCredentials{}, ErrCallForbidden
	}
	if call.Status != domain.CallStatusRinging {
		return domain.RoomCredentials{}, ErrCallNotRinging
	}

	caller, ok := s.store.UserByID(call.CallerID)
	if !ok || !s.hub.IsOnline(caller.ID) {
		return domain.RoomCredentials{}, ErrUserUnavailable
	}

	callerCredentials, err := s.tokens.IssueRoomCredentials(call.RoomID, caller)
	if err != nil {
		return domain.RoomCredentials{}, err
	}
	calleeCredentials, err := s.tokens.IssueRoomCredentials(call.RoomID, callee)
	if err != nil {
		return domain.RoomCredentials{}, err
	}

	call.Status = domain.CallStatusAccepted
	s.store.UpdateCall(call)
	s.hub.Send(caller.ID, domain.Event{
		Type: "call.accepted",
		Data: map[string]any{
			"callId": call.ID,
			"room":   callerCredentials,
		},
	})
	return calleeCredentials, nil
}
