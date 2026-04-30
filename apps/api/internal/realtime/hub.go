package realtime

import (
	"sync"

	"webcall/apps/api/internal/domain"
)

type Client interface {
	Send(domain.Event) bool
	Close()
}

type Hub struct {
	mu      sync.RWMutex
	clients map[string]Client
}

func NewHub() *Hub {
	return &Hub{clients: make(map[string]Client)}
}

func (h *Hub) Register(userID string, client Client) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if old := h.clients[userID]; old != nil {
		old.Close()
	}
	h.clients[userID] = client
}

func (h *Hub) Unregister(userID string, client Client) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.clients[userID] == client {
		delete(h.clients, userID)
	}
}

func (h *Hub) IsOnline(userID string) bool {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return h.clients[userID] != nil
}

func (h *Hub) Send(userID string, event domain.Event) bool {
	h.mu.RLock()
	client := h.clients[userID]
	h.mu.RUnlock()
	return client != nil && client.Send(event)
}
