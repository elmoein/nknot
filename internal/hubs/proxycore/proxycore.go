package proxycore

import (
	"context"
	"encoding/json"
	"fmt"
	"net"
	"sync"
	"time"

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

// Dial delegates transport creation to nextHub when chained so protocols can be stacked
// (for example WireGuard -> VLESS Reality -> Direct or Trojan -> Shadowsocks -> Direct).
func (h *Hub) Dial(ctx context.Context, network, address string) (net.Conn, error) {
	h.mu.RLock()
	next := h.next
	h.mu.RUnlock()

	if next != nil {
		return next.Dial(ctx, network, address)
	}
	d := net.Dialer{Timeout: 15 * time.Second}
	return d.DialContext(ctx, network, address)
}
