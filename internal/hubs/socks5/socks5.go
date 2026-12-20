package socks5

import (
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"strconv"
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
	AllowUDP       bool   `json:"allowUdp"`
}

// Hub implements a chainable SOCKS5 server and optional upstream client.
type Hub struct {
	id       string
	listen   string
	opts     options
	mu       sync.RWMutex
	next     hub.Hub
	listener net.Listener
	counter  hub.Counter
}

// New constructs a SOCKS5 Hub.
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
func (h *Hub) Type() string          { return "socks5" }
func (h *Hub) Counter() *hub.Counter { return &h.counter }

func (h *Hub) AttachNext(next hub.Hub) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.next = next
}

// Start binds the optional inbound SOCKS5 listener until ctx is cancelled.
func (h *Hub) Start(ctx context.Context) error {
	if h.listen == "" {
		return nil
	}
	ln, err := net.Listen("tcp", h.listen)
	if err != nil {
		return fmt.Errorf("socks5 listen %s: %w", h.listen, err)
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
			go h.handleClient(ctx, conn)
		}
	}()
	return nil
}

// Stop closes the inbound listener.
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

// Dial opens an outbound connection through the next Hub or directly.
func (h *Hub) Dial(ctx context.Context, network, address string) (net.Conn, error) {
	h.mu.RLock()
	next := h.next
	h.mu.RUnlock()

	if h.opts.UpstreamServer != "" && h.opts.UpstreamPort > 0 && h.opts.Mode != "inbound" {
		upstreamAddr := net.JoinHostPort(h.opts.UpstreamServer, strconv.Itoa(h.opts.UpstreamPort))
		var conn net.Conn
		var err error
		if next != nil {
			conn, err = next.Dial(ctx, "tcp", upstreamAddr)
		} else {
			var d net.Dialer
			conn, err = d.DialContext(ctx, "tcp", upstreamAddr)
		}
		if err != nil {
			return nil, err
		}
		if err := h.clientHandshake(conn, address); err != nil {
			_ = conn.Close()
			return nil, err
		}
		return conn, nil
	}

	if next != nil {
		return next.Dial(ctx, network, address)
	}
	d := net.Dialer{Timeout: 15 * time.Second}
	return d.DialContext(ctx, network, address)
}

func (h *Hub) handleClient(ctx context.Context, conn net.Conn) {
	defer conn.Close()
	header := make([]byte, 2)
	if _, err := io.ReadFull(conn, header); err != nil || header[0] != 0x05 {
		return
	}
	methods := make([]byte, int(header[1]))
	if _, err := io.ReadFull(conn, methods); err != nil {
		return
	}
	needAuth := h.opts.Username != ""
	if needAuth {
		_, _ = conn.Write([]byte{0x05, 0x02})
		if !h.verifyAuth(conn) {
			return
		}
	} else {
		_, _ = conn.Write([]byte{0x05, 0x00})
	}

	req := make([]byte, 4)
	if _, err := io.ReadFull(conn, req); err != nil || req[0] != 0x05 || req[1] != 0x01 {
		_, _ = conn.Write([]byte{0x05, 0x07, 0x00, 0x01, 0, 0, 0, 0, 0, 0})
		return
	}

	target, err := readTargetAddr(conn, req[3])
	if err != nil {
		return
	}
	upstream, err := h.Dial(ctx, "tcp", target)
	if err != nil {
		_, _ = conn.Write([]byte{0x05, 0x04, 0x00, 0x01, 0, 0, 0, 0, 0, 0})
		return
	}
	defer upstream.Close()

	_, _ = conn.Write([]byte{0x05, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0})
	hub.Pipe(conn, upstream, &h.counter)
}

func (h *Hub) verifyAuth(conn net.Conn) bool {
	hdr := make([]byte, 2)
	if _, err := io.ReadFull(conn, hdr); err != nil || hdr[0] != 0x01 {
		return false
	}
	ubuf := make([]byte, int(hdr[1]))
	if _, err := io.ReadFull(conn, ubuf); err != nil {
		return false
	}
	plen := make([]byte, 1)
	if _, err := io.ReadFull(conn, plen); err != nil {
		return false
	}
	pbuf := make([]byte, int(plen[0]))
	if _, err := io.ReadFull(conn, pbuf); err != nil {
		return false
	}
	ok := string(ubuf) == h.opts.Username && string(pbuf) == h.opts.Password
	if ok {
		_, _ = conn.Write([]byte{0x01, 0x00})
		return true
	}
	_, _ = conn.Write([]byte{0x01, 0x01})
	return false
}

func (h *Hub) clientHandshake(conn net.Conn, address string) error {
	host, portStr, err := net.SplitHostPort(address)
	if err != nil {
		return err
	}
	port, err := strconv.Atoi(portStr)
	if err != nil {
		return err
	}
	if h.opts.Username != "" {
		_, err = conn.Write([]byte{0x05, 0x02, 0x00, 0x02})
	} else {
		_, err = conn.Write([]byte{0x05, 0x01, 0x00})
	}
	if err != nil {
		return err
	}
	resp := make([]byte, 2)
	if _, err := io.ReadFull(conn, resp); err != nil || resp[0] != 0x05 {
		return errors.New("socks5 upstream negotiation rejected")
	}
	switch resp[1] {
	case 0x00:
		// No authentication required.
	case 0x02:
		authReq := make([]byte, 0, 3+len(h.opts.Username)+len(h.opts.Password))
		authReq = append(authReq, 0x01, byte(len(h.opts.Username)))
		authReq = append(authReq, []byte(h.opts.Username)...)
		authReq = append(authReq, byte(len(h.opts.Password)))
		authReq = append(authReq, []byte(h.opts.Password)...)
		if _, err := conn.Write(authReq); err != nil {
			return err
		}
		authResp := make([]byte, 2)
		if _, err := io.ReadFull(conn, authResp); err != nil || authResp[1] != 0x00 {
			return errors.New("socks5 upstream authentication failed")
		}
	default:
		return fmt.Errorf("socks5 upstream rejected auth methods (0x%02x)", resp[1])
	}

	req := make([]byte, 0, 10+len(host))
	if ip := net.ParseIP(host); ip != nil {
		if ip4 := ip.To4(); ip4 != nil {
			req = append(req, 0x05, 0x01, 0x00, 0x01)
			req = append(req, ip4...)
		} else {
			req = append(req, 0x05, 0x01, 0x00, 0x04)
			req = append(req, ip.To16()...)
		}
	} else {
		req = append(req, 0x05, 0x01, 0x00, 0x03, byte(len(host)))
		req = append(req, []byte(host)...)
	}
	portBytes := make([]byte, 2)
	binary.BigEndian.PutUint16(portBytes, uint16(port))
	req = append(req, portBytes...)
	if _, err := conn.Write(req); err != nil {
		return err
	}
	reply := make([]byte, 4)
	if _, err := io.ReadFull(conn, reply); err != nil || reply[1] != 0x00 {
		return errors.New("socks5 upstream connect failed")
	}
	_, err = readTargetAddr(conn, reply[3])
	return err
}

func readTargetAddr(r io.Reader, atyp byte) (string, error) {
	var host string
	switch atyp {
	case 0x01:
		ip := make([]byte, 4)
		if _, err := io.ReadFull(r, ip); err != nil {
			return "", err
		}
		host = net.IP(ip).String()
	case 0x03:
		l := make([]byte, 1)
		if _, err := io.ReadFull(r, l); err != nil {
			return "", err
		}
		name := make([]byte, int(l[0]))
		if _, err := io.ReadFull(r, name); err != nil {
			return "", err
		}
		host = string(name)
	case 0x04:
		ip := make([]byte, 16)
		if _, err := io.ReadFull(r, ip); err != nil {
			return "", err
		}
		host = net.IP(ip).String()
	default:
		return "", fmt.Errorf("unsupported socks5 address type %d", atyp)
	}
	portBuf := make([]byte, 2)
	if _, err := io.ReadFull(r, portBuf); err != nil {
		return "", err
	}
	return net.JoinHostPort(host, strconv.Itoa(int(binary.BigEndian.Uint16(portBuf)))), nil
}
