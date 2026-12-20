package hub

import (
	"context"
	"fmt"
	"io"
	"net"
	"sync"
	"sync/atomic"

	"nknot/internal/config"
)

// Hub represents an isolated, chainable protocol node.
type Hub interface {
	// ID returns the unique identifier of the hub.
	ID() string

	// Type returns the protocol type (e.g., "socks5", "http", "wireguard", "vless", "direct").
	Type() string

	// Start initializes the hub engine and any configured inbound listeners (e.g., 0.0.0.0:1080).
	Start(ctx context.Context) error

	// Stop gracefully shuts down the hub and closes active connections.
	Stop() error

	// Dial opens an outbound connection through this hub's protocol.
	// If a previous layer (underlay) is attached, this hub MUST dial its transport strictly via it.
	Dial(ctx context.Context, network, address string) (net.Conn, error)

	// AttachNext attaches the previous layer (underlay provider) that supplies this hub's connection.
	AttachNext(underlay Hub)
}

// RouterCapable is optionally implemented by Hubs that route to multiple downstream Hubs.
type RouterCapable interface {
	AttachRouteTarget(id string, target Hub)
}

// Stats tracks traffic counters for a single Hub.
type Stats struct {
	ID          string `json:"id"`
	Type        string `json:"type"`
	Listen      string `json:"listen"`
	Next        string `json:"next"`
	BytesIn     int64  `json:"bytesIn"`
	BytesOut    int64  `json:"bytesOut"`
	ActiveConns int64  `json:"activeConns"`
}

// Counter tracks atomic counters for a Hub implementation.
type Counter struct {
	BytesIn     atomic.Int64
	BytesOut    atomic.Int64
	ActiveConns atomic.Int64
}

// Builder constructs a Hub from a declarative HubSpec.
type Builder func(spec config.HubSpec) (Hub, error)

// Manager orchestrates lifecycle, chaining, and hot reloads across all Hubs.
type Manager struct {
	mu      sync.RWMutex
	builder Builder
	hubs    map[string]Hub
	specs   map[string]config.HubSpec
}

// NewManager creates a HubManager backed by the provided Hub builder function.
func NewManager(builder Builder) *Manager {
	return &Manager{
		builder: builder,
		hubs:    make(map[string]Hub),
		specs:   make(map[string]config.HubSpec),
	}
}

// Apply reconciles the running Hub graph with a validated Config.
// Unchanged Hubs stay active during hot reloads to avoid dropping connections.
func (m *Manager) Apply(ctx context.Context, cfg *config.Config) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	nextSpecs := make(map[string]config.HubSpec, len(cfg.Hubs))
	nextHubs := make(map[string]Hub, len(cfg.Hubs))

	// Step 1: instantiate new or modified Hubs.
	for _, spec := range cfg.Hubs {
		nextSpecs[spec.ID] = spec
		if existing, ok := m.hubs[spec.ID]; ok && specsEqual(m.specs[spec.ID], spec) {
			nextHubs[spec.ID] = existing
			continue
		}
		h, err := m.builder(spec)
		if err != nil {
			return fmt.Errorf("build hub %q (%s): %w", spec.ID, spec.Type, err)
		}
		nextHubs[spec.ID] = h
	}

	// Step 2: wire layered protocol stacks (provider -> consumer) and router targets.
	// Clear previous underlay links first so removed edges do not linger on reused Hubs.
	for _, h := range nextHubs {
		h.AttachNext(nil)
	}
	// On the canvas, A -> B (A.Next == B) means layer A provides the transport connection
	// for layer B, so B dials exclusively through A (B.AttachNext(A)).
	for _, spec := range cfg.Hubs {
		h := nextHubs[spec.ID]
		if spec.Next != "" {
			if consumer, ok := nextHubs[spec.Next]; ok {
				if _, isRouter := consumer.(RouterCapable); !isRouter {
					consumer.AttachNext(h)
				}
			}
		}
		if rc, ok := h.(RouterCapable); ok {
			for id, target := range nextHubs {
				if id != spec.ID {
					rc.AttachRouteTarget(id, target)
				}
			}
		}
	}

	// Step 3: stop removed or replaced Hubs.
	for id, oldHub := range m.hubs {
		if nextHubs[id] != oldHub {
			_ = oldHub.Stop()
		}
	}

	// Step 4: start newly created Hubs.
	for _, spec := range cfg.Hubs {
		h := nextHubs[spec.ID]
		if m.hubs[spec.ID] != h {
			if err := h.Start(ctx); err != nil {
				return fmt.Errorf("start hub %q: %w", spec.ID, err)
			}
		}
	}

	m.hubs = nextHubs
	m.specs = nextSpecs
	return nil
}

// Get returns a running Hub by ID.
func (m *Manager) Get(id string) (Hub, bool) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	h, ok := m.hubs[id]
	return h, ok
}

// Stats returns a snapshot of all configured Hubs.
func (m *Manager) Stats() []Stats {
	m.mu.RLock()
	defer m.mu.RUnlock()

	out := make([]Stats, 0, len(m.specs))
	for id, spec := range m.specs {
		s := Stats{
			ID:     id,
			Type:   spec.Type,
			Listen: spec.Listen,
			Next:   spec.Next,
		}
		if counterHub, ok := m.hubs[id].(interface{ Counter() *Counter }); ok {
			c := counterHub.Counter()
			s.BytesIn = c.BytesIn.Load()
			s.BytesOut = c.BytesOut.Load()
			s.ActiveConns = c.ActiveConns.Load()
		}
		out = append(out, s)
	}
	return out
}

// StopAll gracefully shuts down every running Hub.
func (m *Manager) StopAll() error {
	m.mu.Lock()
	defer m.mu.Unlock()

	var firstErr error
	for id, h := range m.hubs {
		if err := h.Stop(); err != nil && firstErr == nil {
			firstErr = fmt.Errorf("stop hub %q: %w", id, err)
		}
	}
	m.hubs = make(map[string]Hub)
	m.specs = make(map[string]config.HubSpec)
	return firstErr
}

// Pipe copies data bidirectionally between two net.Conn streams and updates counters.
func Pipe(client, upstream net.Conn, counter *Counter) {
	if counter != nil {
		counter.ActiveConns.Add(1)
		defer counter.ActiveConns.Add(-1)
	}

	var wg sync.WaitGroup
	wg.Add(2)

	go func() {
		defer wg.Done()
		n, _ := io.Copy(upstream, client)
		if counter != nil {
			counter.BytesIn.Add(n)
		}
		_ = upstream.Close()
	}()

	go func() {
		defer wg.Done()
		n, _ := io.Copy(client, upstream)
		if counter != nil {
			counter.BytesOut.Add(n)
		}
		_ = client.Close()
	}()

	wg.Wait()
}

func specsEqual(a, b config.HubSpec) bool {
	return a.ID == b.ID && a.Type == b.Type && a.Listen == b.Listen && a.Next == b.Next && string(a.Config) == string(b.Config)
}
