package mobile

import (
	"context"
	"encoding/json"
	"fmt"
	"sync"

	"nknot/internal/config"
	"nknot/internal/hub"
	"nknot/internal/hubs/registry"
)

// Engine wraps HubManager with gomobile-friendly primitive types.
type Engine struct {
	mu      sync.Mutex
	cancel  context.CancelFunc
	manager *hub.Manager
	running bool
}

// NewEngine creates a new mobile-embeddable Nknot engine.
func NewEngine() *Engine {
	return &Engine{
		manager: hub.NewManager(registry.BuildHub),
	}
}

// StartJSON parses a .nknot JSON configuration string and boots all Hubs in userspace.
func (e *Engine) StartJSON(configJSON string) error {
	e.mu.Lock()
	defer e.mu.Unlock()

	cfg, err := config.ParseJSON([]byte(configJSON))
	if err != nil {
		return fmt.Errorf("parse config: %w", err)
	}
	if err := config.Validate(cfg); err != nil {
		return fmt.Errorf("validate config: %w", err)
	}

	if e.cancel != nil {
		e.cancel()
	}
	ctx, cancel := context.WithCancel(context.Background())
	if err := e.manager.Apply(ctx, cfg); err != nil {
		cancel()
		return err
	}
	e.cancel = cancel
	e.running = true
	return nil
}

// Stop shuts down all running Hubs gracefully.
func (e *Engine) Stop() error {
	e.mu.Lock()
	defer e.mu.Unlock()

	if e.cancel != nil {
		e.cancel()
		e.cancel = nil
	}
	e.running = false
	return e.manager.StopAll()
}

// StatsJSON returns live Hub statistics serialized as JSON.
func (e *Engine) StatsJSON() string {
	snap := e.manager.Stats()
	b, err := json.Marshal(snap)
	if err != nil {
		return "{}"
	}
	return string(b)
}
