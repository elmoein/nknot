package ssh

import (
	"context"
	"encoding/json"
	"fmt"
	"net"
	"os"
	"strconv"
	"sync"
	"time"

	"golang.org/x/crypto/ssh"

	"nknot/internal/config"
	"nknot/internal/hub"
)

type options struct {
	Server           string `json:"server"`
	Port             int    `json:"port"`
	Username         string `json:"username"`
	AuthMethod       string `json:"authMethod"`
	Password         string `json:"password"`
	PrivateKeyPath   string `json:"privateKeyPath"`
	KeepaliveSeconds int    `json:"keepaliveSeconds"`
}

// Hub tunnels outbound connections over an SSH session without external processes.
type Hub struct {
	id      string
	listen  string
	opts    options
	mu      sync.RWMutex
	next    hub.Hub
	access  *hub.AccessPort
	client  *ssh.Client
	counter hub.Counter
}

func New(spec config.HubSpec) (*Hub, error) {
	opts := options{Port: 22, AuthMethod: "private_key", KeepaliveSeconds: 30}
	if len(spec.Config) > 0 {
		_ = json.Unmarshal(spec.Config, &opts)
	}
	return &Hub{id: spec.ID, listen: spec.Listen, opts: opts}, nil
}

func (h *Hub) ID() string            { return h.id }
func (h *Hub) Type() string          { return "ssh" }
func (h *Hub) Counter() *hub.Counter { return &h.counter }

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

func (h *Hub) AttachNext(next hub.Hub) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.next = next
}

func (h *Hub) Stop() error {
	h.mu.Lock()
	defer h.mu.Unlock()
	var firstErr error
	if h.access != nil {
		if err := h.access.Close(); err != nil && firstErr == nil {
			firstErr = err
		}
		h.access = nil
	}
	if h.client != nil {
		if err := h.client.Close(); err != nil && firstErr == nil {
			firstErr = err
		}
		h.client = nil
	}
	return firstErr
}

func (h *Hub) Dial(ctx context.Context, network, address string) (net.Conn, error) {
	client, err := h.ensureClient(ctx)
	if err != nil {
		return nil, err
	}
	return client.Dial(network, address)
}

func (h *Hub) ensureClient(ctx context.Context) (*ssh.Client, error) {
	h.mu.RLock()
	if h.client != nil {
		c := h.client
		h.mu.RUnlock()
		return c, nil
	}
	next := h.next
	h.mu.RUnlock()

	var authMethods []ssh.AuthMethod
	if h.opts.AuthMethod == "password" {
		authMethods = append(authMethods, ssh.Password(h.opts.Password))
	} else if h.opts.PrivateKeyPath != "" {
		keyBytes, err := os.ReadFile(h.opts.PrivateKeyPath)
		if err != nil {
			return nil, fmt.Errorf("read ssh private key: %w", err)
		}
		signer, err := ssh.ParsePrivateKey(keyBytes)
		if err != nil {
			return nil, fmt.Errorf("parse ssh private key: %w", err)
		}
		authMethods = append(authMethods, ssh.PublicKeys(signer))
	}

	cfg := &ssh.ClientConfig{
		User:            h.opts.Username,
		Auth:            authMethods,
		HostKeyCallback: ssh.InsecureIgnoreHostKey(), // Replace with known_hosts in production.
		Timeout:         15 * time.Second,
	}

	serverAddr := net.JoinHostPort(h.opts.Server, strconv.Itoa(h.opts.Port))
	var rawConn net.Conn
	var err error
	if next != nil {
		rawConn, err = next.Dial(ctx, "tcp", serverAddr)
	} else {
		var d net.Dialer
		rawConn, err = d.DialContext(ctx, "tcp", serverAddr)
	}
	if err != nil {
		return nil, err
	}

	c, chans, reqs, err := ssh.NewClientConn(rawConn, serverAddr, cfg)
	if err != nil {
		_ = rawConn.Close()
		return nil, err
	}
	client := ssh.NewClient(c, chans, reqs)

	h.mu.Lock()
	h.client = client
	h.mu.Unlock()
	return client, nil
}
