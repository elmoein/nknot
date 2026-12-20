package proxycore

import (
	"context"
	"encoding/json"
	"fmt"
	"net"
	"sync"

	"nknot/internal/config"
	"nknot/internal/hub"
)

// Hub adapts xray-core or sing-box outbound/inbound protocol engines (VLESS, VMess,
// Shadowsocks, Trojan) as independent, chainable Nknot Hubs using nextHub.Dial.
type Hub struct {
	id       string
	proto    string
	listen   string
	rawCfg   json.RawMessage
	mu       sync.RWMutex
	next     hub.Hub
	listener net.Listener
	counter  hub.Counter
}

// New constructs a proxycore adapter Hub for vless, vmess, shadowsocks, or trojan.
func New(spec config.HubSpec) (*Hub, error) {
	switch spec.Type {
	case "vless", "vmess", "shadowsocks", "trojan":
	default:
		return nil, fmt.Errorf("proxycore does not handle protocol %q", spec.Type)
	}
	return &Hub{
		id:     spec.ID,
		proto:  spec.Type,
		listen: spec.Listen,
		rawCfg: spec.Config,
	}, nil
}

func (h *Hub) ID() string            { return h.id }
func (h *Hub) Type() string          { return h.proto }
func (h *Hub) Counter() *hub.Counter { return &h.counter }

func (h *Hub) AttachNext(next hub.Hub) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.next = next
}

// Start opens an optional intermediate listener on this Hub so clients can enter mid-chain.
func (h *Hub) Start(ctx context.Context) error {
	if h.listen == "" {
		return nil
	}
	ln, err := net.Listen("tcp", h.listen)
	if err != nil {
		return fmt.Errorf("%s listen %s: %w", h.proto, h.listen, err)
	}
	h.mu.Lock()
	h.listener = ln
	h.mu.Unlock()

	go func() {
		<-ctx.Done()
		_ = ln.Close()
	}()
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

// Dial fails closed instead of silently bypassing encryption when sing-box/xray-core is not
// yet compiled into go.mod.
// Integration point: dial the remote server strictly via h.next (previous layer / underlay)
// and run the protocol handshake on top of that net.Conn.
func (h *Hub) Dial(_ context.Context, _, _ string) (net.Conn, error) {
	return nil, fmt.Errorf("%s hub %q cannot pass traffic yet: Go protocol engine (sing-box / xray-core) is not compiled into this build (failing closed to prevent unencrypted leak)", h.proto, h.id)
}
