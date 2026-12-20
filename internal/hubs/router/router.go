package router

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"strings"
	"sync"

	"nknot/internal/config"
	"nknot/internal/hub"
)

// Hub dispatches outbound Dial calls across multiple downstream Hubs based on rules.
type Hub struct {
	id      string
	opts    config.RouterConfig
	mu      sync.RWMutex
	targets map[string]hub.Hub
	defaultNext hub.Hub
	counter hub.Counter
}

func New(spec config.HubSpec) (*Hub, error) {
	var opts config.RouterConfig
	if len(spec.Config) > 0 {
		_ = json.Unmarshal(spec.Config, &opts)
	}
	return &Hub{
		id:      spec.ID,
		opts:    opts,
		targets: make(map[string]hub.Hub),
	}, nil
}

func (h *Hub) ID() string                  { return h.id }
func (h *Hub) Type() string                { return "router" }
func (h *Hub) Start(context.Context) error { return nil }
func (h *Hub) Stop() error                 { return nil }
func (h *Hub) Counter() *hub.Counter       { return &h.counter }

func (h *Hub) AttachNext(next hub.Hub) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.defaultNext = next
}

func (h *Hub) AttachRouteTarget(id string, target hub.Hub) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.targets[id] = target
}

func (h *Hub) Dial(ctx context.Context, network, address string) (net.Conn, error) {
	host, _, err := net.SplitHostPort(address)
	if err != nil {
		host = address
	}
	selected := h.selectTarget(host)
	if selected == nil {
		return nil, errors.New("router hub has no matching downstream target")
	}
	return selected.Dial(ctx, network, address)
}

func (h *Hub) selectTarget(host string) hub.Hub {
	h.mu.RLock()
	defer h.mu.RUnlock()

	lowerHost := strings.ToLower(host)
	ip := net.ParseIP(host)

	for _, r := range h.opts.Rules {
		target, ok := h.targets[r.Target]
		if !ok {
			continue
		}
		switch r.MatchType {
		case "domain_suffix":
			if strings.HasSuffix(lowerHost, strings.ToLower(r.Pattern)) {
				return target
			}
		case "domain_keyword":
			if strings.Contains(lowerHost, strings.ToLower(r.Pattern)) {
				return target
			}
		case "cidr":
			if ip != nil {
				if _, cidr, err := net.ParseCIDR(r.Pattern); err == nil && cidr.Contains(ip) {
					return target
				}
			}
		case "ip_exact":
			if host == r.Pattern {
				return target
			}
		}
	}

	if h.opts.DefaultTarget != "" {
		if t, ok := h.targets[h.opts.DefaultTarget]; ok {
			return t
		}
	}
	return h.defaultNext
}
