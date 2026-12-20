package direct

import (
	"context"
	"encoding/json"
	"net"
	"sync"
	"time"

	"nknot/internal/config"
	"nknot/internal/hub"
)

type options struct {
	TimeoutSeconds int  `json:"timeoutSeconds"`
	PreferIPv4     bool `json:"preferIpv4"`
}

// Hub dials target addresses directly through the host network stack.
type Hub struct {
	id      string
	listen  string
	opts    options
	dialer  net.Dialer
	mu      sync.Mutex
	access  *hub.AccessPort
	counter hub.Counter
}

// New constructs a Direct exit Hub.
func New(spec config.HubSpec) (*Hub, error) {
	opts := options{TimeoutSeconds: 15}
	if len(spec.Config) > 0 {
		_ = json.Unmarshal(spec.Config, &opts)
	}
	if opts.TimeoutSeconds <= 0 {
		opts.TimeoutSeconds = 15
	}
	return &Hub{
		id:     spec.ID,
		listen: spec.Listen,
		opts:   opts,
		dialer: net.Dialer{
			Timeout:   time.Duration(opts.TimeoutSeconds) * time.Second,
			KeepAlive: 30 * time.Second,
		},
	}, nil
}

func (h *Hub) ID() string            { return h.id }
func (h *Hub) Type() string          { return "direct" }
func (h *Hub) AttachNext(hub.Hub)    {}
func (h *Hub) Counter() *hub.Counter { return &h.counter }

// Start binds an optional local SOCKS5/HTTP access port backed by this Direct layer.
func (h *Hub) Start(ctx context.Context) error {
	if h.listen == "" {
		return nil
	}
	ap, err := hub.StartAccessPort(ctx, h.listen, h.Dial, &h.counter)
	if err != nil {
		return err
	}
	h.mu.Lock()
	h.access = ap
	h.mu.Unlock()
	return nil
}

// Stop closes the optional local access port listener.
func (h *Hub) Stop() error {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.access == nil {
		return nil
	}
	err := h.access.Close()
	h.access = nil
	return err
}

// Dial establishes an outbound connection directly via the host OS stack.
func (h *Hub) Dial(ctx context.Context, network, address string) (net.Conn, error) {
	if h.opts.PreferIPv4 && network == "tcp" {
		network = "tcp4"
	}
	return h.dialer.DialContext(ctx, network, address)
}
