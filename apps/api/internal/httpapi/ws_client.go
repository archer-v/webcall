package httpapi

import (
	"github.com/gorilla/websocket"

	"webcall/apps/api/internal/domain"
)

type wsClient struct {
	conn *websocket.Conn
	send chan domain.Event
}

func newWSClient(conn *websocket.Conn) *wsClient {
	client := &wsClient{
		conn: conn,
		send: make(chan domain.Event, 8),
	}
	go client.writeLoop()
	return client
}

func (c *wsClient) Send(event domain.Event) bool {
	select {
	case c.send <- event:
		return true
	default:
		return false
	}
}

func (c *wsClient) Close() {
	_ = c.conn.Close()
}

func (c *wsClient) readLoop() {
	defer c.Close()
	for {
		if _, _, err := c.conn.NextReader(); err != nil {
			return
		}
	}
}

func (c *wsClient) writeLoop() {
	for event := range c.send {
		if err := c.conn.WriteJSON(event); err != nil {
			c.Close()
			return
		}
	}
}
