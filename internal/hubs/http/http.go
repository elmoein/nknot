package httphub

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"sync"
	"time"

	"nknot/internal/config"
	"nknot/internal/hub"
)

type options struct {
	Mode           string `json:"mode"`
	UpstreamServer string `json:"upstreamServer"`
	UpstreamPort   int    `json:"upstreamPort"`
	Username       string `json:"username"`
	Password       string `json:"password"`
}

// Hub implements an HTTP and HTTPS CONNECT proxy node.
type Hub struct {
	id       string
	listen   string
	opts     options
	mu       sync.RWMutex
	next     hub.Hub
	listener net.Listener
	counter  hub.Counter
}

// New constructs an HTTP proxy Hub.
func New(spec config.HubSpec) (*Hub, error) {
	var opts options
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
func (h *Hub) Type() string          { return "http" }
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
		return fmt.Errorf("http proxy listen %s: %w", h.listen, err)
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
			go h.handleConn(ctx, conn)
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
	next := h.next
	h.mu.RUnlock()
	if next != nil {
		return next.Dial(ctx, network, address)
	}
	d := net.Dialer{Timeout: 15 * time.Second}
	return d.DialContext(ctx, network, address)
}

func (h *Hub) handleConn(ctx context.Context, conn net.Conn) {
	defer conn.Close()
	req, err := http.ReadRequest(bufio.NewReader(conn))
	if err != nil {
		return
	}
	target := req.Host
	if _, _, err := net.SplitHostPort(target); err != nil {
		target = net.JoinHostPort(target, "80")
	}
	upstream, err := h.Dial(ctx, "tcp", target)
	if err != nil {
		_, _ = conn.Write([]byte("HTTP/1.1 502 Bad Gateway\r\n\r\n"))
		return
	}
	defer upstream.Close()

	if req.Method == http.MethodConnect {
		_, _ = conn.Write([]byte("HTTP/1.1 200 Connection Established\r\n\r\n"))
	} else {
		_ = req.Write(upstream)
	}
	hub.Pipe(conn, upstream, &h.counter)
}
