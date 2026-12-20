package direct

import (
	"context"
	"encoding/json"
	"net"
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
	opts    options
	dialer  net.Dialer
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
		id:   spec.ID,
		opts: opts,
		dialer: net.Dialer{
			Timeout:   time.Duration(opts.TimeoutSeconds) * time.Second,
			KeepAlive: 30 * time.Second,
		},
	}, nil
}

func (h *Hub) ID() string                  { return h.id }
func (h *Hub) Type() string                { return "direct" }
func (h *Hub) Start(context.Context) error { return nil }
func (h *Hub) Stop() error                 { return nil }
func (h *Hub) AttachNext(hub.Hub)          {}
func (h *Hub) Counter() *hub.Counter       { return &h.counter }

// Dial establishes an outbound connection directly via the host OS stack.
func (h *Hub) Dial(ctx context.Context, network, address string) (net.Conn, error) {
	if h.opts.PreferIPv4 && network == "tcp" {
		network = "tcp4"
	}
	return h.dialer.DialContext(ctx, network, address)
}
