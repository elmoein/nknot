package wireguard

import (
	"context"
	"encoding/json"
	"fmt"
	"net"
	"sync"

	"nknot/internal/config"
	"nknot/internal/hub"
)

type options struct {
	PrivateKey          string `json:"privateKey"`
	Address             string `json:"address"`
	DNS                 string `json:"dns"`
	MTU                 int    `json:"mtu"`
	PeerPublicKey       string `json:"peerPublicKey"`
	PresharedKey        string `json:"presharedKey"`
	Endpoint            string `json:"endpoint"`
	AllowedIPs          string `json:"allowedIps"`
	PersistentKeepalive int    `json:"persistentKeepalive"`
}

// Hub wraps a userspace WireGuard tunnel backed by wireguard-go and gVisor netstack.
// It avoids kernel TUN creation and routes endpoint transport through nextHub when attached.
type Hub struct {
	id       string
	listen   string
	opts     options
	mu       sync.RWMutex
	next     hub.Hub
	listener net.Listener
	counter  hub.Counter
}

func New(spec config.HubSpec) (*Hub, error) {
	opts := options{MTU: 1420, PersistentKeepalive: 25}
	if len(spec.Config) > 0 {
		_ = json.Unmarshal(spec.Config, &opts)
	}
	return &Hub{
		id:     spec.ID,
		listen: spec.Listen,
		opts:   opts,
	}, nil
}

func (h *Hub) ID() string            { return h.id }
func (h *Hub) Type() string          { return "wireguard" }
func (h *Hub) Counter() *hub.Counter { return &h.counter }

func (h *Hub) AttachNext(next hub.Hub) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.next = next
}

// Start initializes the optional intermediate listener and prepares the netstack engine.
func (h *Hub) Start(ctx context.Context) error {
	if h.listen != "" {
		ln, err := net.Listen("tcp", h.listen)
		if err != nil {
			return fmt.Errorf("wireguard intermediate listen %s: %w", h.listen, err)
		}
		h.mu.Lock()
		h.listener = ln
		h.mu.Unlock()
		go func() {
			<-ctx.Done()
			_ = ln.Close()
		}()
	}
	return nil
}

func (h *Hub) Stop() error {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.listener != nil {
		err := h.listener.Close()
		h.listener = nil
		return err
	}
	return nil
}

// Dial fails closed instead of silently leaking plaintext traffic when the userspace
// WireGuard engine is not yet linked.
// Integration point: construct a wireguard-go device + gVisor netstack whose endpoint
// transport dials strictly via h.next (the previous layer / underlay provider).
func (h *Hub) Dial(_ context.Context, _, _ string) (net.Conn, error) {
	return nil, fmt.Errorf("wireguard hub %q cannot pass traffic yet: userspace wireguard-go netstack engine is not compiled into this build (failing closed to prevent unencrypted leak)", h.id)
}
