package service

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"

	"webcall/apps/api/internal/domain"
)

var ErrNotFound = errors.New("not found")

type MemoryStore struct {
	mu        sync.RWMutex
	users     map[string]domain.User
	byNumeric map[string]string
	byEmail   map[string]string
	sessions  map[string]domain.Session
	calls     map[string]domain.Call
}

func NewMemoryStore() *MemoryStore {
	return &MemoryStore{
		users:     make(map[string]domain.User),
		byNumeric: make(map[string]string),
		byEmail:   make(map[string]string),
		sessions:  make(map[string]domain.Session),
		calls:     make(map[string]domain.Call),
	}
}

func (s *MemoryStore) CreateAnonymousSession() (domain.User, domain.Session, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	user := domain.User{
		ID:        "usr_" + randomHex(8),
		NumericID: s.nextNumericID(),
	}
	session := domain.Session{
		Token:     "sess_" + randomHex(24),
		UserID:    user.ID,
		ExpiresAt: time.Now().Add(24 * time.Hour),
	}

	s.users[user.ID] = user
	s.byNumeric[user.NumericID] = user.ID
	s.sessions[session.Token] = session
	return user, session, nil
}

func (s *MemoryStore) UserBySession(token string) (domain.User, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()

	session, ok := s.sessions[token]
	if !ok || time.Now().After(session.ExpiresAt) {
		return domain.User{}, false
	}
	user, ok := s.users[session.UserID]
	return user, ok
}

func (s *MemoryStore) FindUser(target string) (domain.User, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()

	if id, ok := s.byNumeric[target]; ok {
		return s.users[id], true
	}
	if strings.Contains(target, "@") {
		if id, ok := s.byEmail[strings.ToLower(target)]; ok {
			return s.users[id], true
		}
	}
	return domain.User{}, false
}

func (s *MemoryStore) SaveCall(call domain.Call) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.calls[call.ID] = call
}

func (s *MemoryStore) CallByID(id string) (domain.Call, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	call, ok := s.calls[id]
	return call, ok
}

func (s *MemoryStore) UpdateCall(call domain.Call) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.calls[call.ID] = call
}

func (s *MemoryStore) UserByID(id string) (domain.User, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	user, ok := s.users[id]
	return user, ok
}

func (s *MemoryStore) nextNumericID() string {
	for {
		id := fmt.Sprintf("%08d", 10000000+int(time.Now().UnixNano()%89999999))
		if _, exists := s.byNumeric[id]; !exists {
			return id
		}
	}
}

func randomHex(bytesCount int) string {
	buf := make([]byte, bytesCount)
	if _, err := rand.Read(buf); err != nil {
		panic(err)
	}
	return hex.EncodeToString(buf)
}
