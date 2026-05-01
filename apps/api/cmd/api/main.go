package main

import (
	"log/slog"
	"net/http"
	"os"
	"time"

	"webcall/apps/api/internal/httpapi"
	"webcall/apps/api/internal/realtime"
	"webcall/apps/api/internal/service"
)

func main() {
	logger := slog.New(slog.NewTextHandler(os.Stdout, nil))
	store := service.NewMemoryStore()
	hub := realtime.NewHub()
	tokens := service.NewLiveKitTokenIssuer(service.LiveKitConfig{
		URL:       env("LIVEKIT_URL", "ws://localhost:7880"),
		APIKey:    env("LIVEKIT_API_KEY", "devkey"),
		APISecret: env("LIVEKIT_API_SECRET", "devsecret"),
	})
	calls := service.NewCallService(store, hub, tokens)

	server := &http.Server{
		Addr:              env("ADDR", ":8080"),
		Handler:           httpapi.NewRouterWithStatic(store, calls, hub, env("STATIC_DIR", "")),
		ReadHeaderTimeout: 5 * time.Second,
	}

	logger.Info("api listening", "addr", server.Addr)
	if err := server.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		logger.Error("api stopped", "error", err)
		os.Exit(1)
	}
}

func env(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}
