package httphub

import (
	"bufio"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"strconv"
	"strings"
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
	underlay := h.next
	h.mu.RUnlock()

	if h.opts.Mode != "inbound" && h.opts.UpstreamServer != "" && h.opts.UpstreamPort > 0 {
		upstreamAddr := net.JoinHostPort(h.opts.UpstreamServer, strconv.Itoa(h.opts.UpstreamPort))
		var conn net.Conn
		var err error
		if underlay != nil {
			conn, err = underlay.Dial(ctx, "tcp", upstreamAddr)
		} else {
			d := net.Dialer{Timeout: 15 * time.Second}
			conn, err = d.DialContext(ctx, "tcp", upstreamAddr)
		}
		if err != nil {
			return nil, fmt.Errorf("http upstream via previous layer failed: %w", err)
		}
		if err := h.httpConnectHandshake(conn, address); err != nil {
			_ = conn.Close()
			return nil, err
		}
		return conn, nil
	}

	if underlay != nil {
		return underlay.Dial(ctx, network, address)
	}
	d := net.Dialer{Timeout: 15 * time.Second}
	return d.DialContext(ctx, network, address)
}

func (h *Hub) httpConnectHandshake(conn net.Conn, target string) error {
	var b strings.Builder
	fmt.Fprintf(&b, "CONNECT %s HTTP/1.1\r\nHost: %s\r\n", target, target)
	if h.opts.Username != "" {
		token := base64.StdEncoding.EncodeToString([]byte(h.opts.Username + ":" + h.opts.Password))
		fmt.Fprintf(&b, "Proxy-Authorization: Basic %s\r\n", token)
	}
	b.WriteString("\r\n")
	if _, err := conn.Write([]byte(b.String())); err != nil {
		return err
	}
	resp, err := http.ReadResponse(bufio.NewReader(conn), &http.Request{Method: http.MethodConnect})
	if err != nil {
		return fmt.Errorf("http upstream CONNECT failed: %w", err)
	}
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("http upstream proxy rejected CONNECT: %s", resp.Status)
	}
	return nil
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
