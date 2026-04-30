package domain

import "time"

type User struct {
	ID           string `json:"id"`
	NumericID    string `json:"numericId"`
	Email        string `json:"email,omitempty"`
	DisplayName  string `json:"displayName,omitempty"`
	IsRegistered bool   `json:"isRegistered"`
}

type Session struct {
	Token     string
	UserID    string
	ExpiresAt time.Time
}

type CallStatus string

const (
	CallStatusRinging     CallStatus = "ringing"
	CallStatusAccepted    CallStatus = "accepted"
	CallStatusUnavailable CallStatus = "unavailable"
)

type Call struct {
	ID        string     `json:"callId"`
	RoomID    string     `json:"roomId"`
	CallerID  string     `json:"callerId"`
	CalleeID  string     `json:"calleeId"`
	Status    CallStatus `json:"status"`
	CreatedAt time.Time  `json:"createdAt"`
}

type Event struct {
	Type string `json:"type"`
	Data any    `json:"data,omitempty"`
}

type RoomCredentials struct {
	RoomID string `json:"roomId"`
	URL    string `json:"url"`
	Token  string `json:"token"`
}
