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
	CallStatusEnded       CallStatus = "ended"
	CallStatusUnavailable CallStatus = "unavailable"
)

type Call struct {
	ID              string     `json:"callId"`
	RoomID          string     `json:"roomId"`
	CallerID        string     `json:"callerId"`
	CallerNumericID string     `json:"callerNumericId"`
	CalleeID        string     `json:"calleeId"`
	CalleeNumericID string     `json:"calleeNumericId"`
	Status          CallStatus `json:"status"`
	CreatedAt       time.Time  `json:"createdAt"`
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
