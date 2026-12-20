package forwarder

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

type options struct {
	Network        string `json:"network"`
	TargetAddress  string `json:"targetAddress"`
	TimeoutSeconds int    `json:"timeoutSeconds"`
}

// Hub forwards TCP traffic from its inbound listener to TargetAddress via nextHub.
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
	opts := options{Network: "tcp", TimeoutSeconds: 30}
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
func (h *Hub) Type() string          { return "forwarder" }
func (h *Hub) Counter() *hub.Counter { return &h.counter }

func (h *Hub) AttachNext(next hub.Hub) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.next = next
}

func (h *Hub) Start(ctx context.Context) error {
	if h.listen == "" {
		return nil
	}
	ln, err := net.Listen("tcp", h.listen)
	if err != nil {
		return fmt.Errorf("forwarder listen %s: %w", h.listen, err)
	}
	h.mu.Lock()
	h.listener = ln
	h.mu.Unlock()

	go func() {
		<-ctx.Done()
		_ = ln.Close()
	}()

	go func() {
		for {
			conn, err := ln.Accept()
			if err != nil {
				return
			}
			go func(c net.Conn) {
				defer c.Close()
				up, err := h.Dial(ctx, "tcp", h.opts.TargetAddress)
				if err != nil {
					return
				}
				defer up.Close()
				hub.Pipe(c, up, &h.counter)
			}(conn)
		}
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

func (h *Hub) Dial(ctx context.Context, network, address string) (net.Conn, error) {
	h.mu.RLock()
	underlay := h.next
	h.mu.RUnlock()

	target := address
	if h.opts.TargetAddress != "" {
		target = h.opts.TargetAddress
	}
	if underlay != nil {
		return underlay.Dial(ctx, network, target)
	}
	timeout := time.Duration(h.opts.TimeoutSeconds) * time.Second
	if timeout <= 0 {
		timeout = 30 * time.Second
	}
	d := net.Dialer{Timeout: timeout}
	return d.DialContext(ctx, network, target)
}
