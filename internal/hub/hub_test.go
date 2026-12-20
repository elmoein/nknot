package hub_test

import (
	"context"
	"io"
	"net"
	"testing"
	"time"

	"nknot/internal/config"
	"nknot/internal/hub"
	"nknot/internal/hubs/direct"
	"nknot/internal/hubs/forwarder"
	"nknot/internal/hubs/socks5"
)

func TestCycleDetectionRejectsLoop(t *testing.T) {
	cfg := &config.Config{
		Name: "cycle-test",
		Hubs: []config.HubSpec{
			{ID: "hub-a", Type: "socks5", Next: "hub-b"},
			{ID: "hub-b", Type: "forwarder", Next: "hub-a"},
		},
	}
	if err := config.Validate(cfg); err == nil {
		t.Fatal("expected DFS cycle detection error for hub-a -> hub-b -> hub-a")
	}
}

func TestDuplicateListenerRejected(t *testing.T) {
	cfg := &config.Config{
		Name: "port-conflict-test",
		Hubs: []config.HubSpec{
			{ID: "a", Type: "socks5", Listen: "127.0.0.1:1080"},
			{ID: "b", Type: "http", Listen: "127.0.0.1:1080"},
		},
	}
	if err := config.Validate(cfg); err == nil {
		t.Fatal("expected port conflict validation error")
	}
}

func TestSocks5ForwarderDirectChain(t *testing.T) {
	// Start a local TCP echo target representing the remote destination.
	echoLn, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen echo: %v", err)
	}
	defer echoLn.Close()

	go func() {
		for {
			c, err := echoLn.Accept()
			if err != nil {
				return
			}
			go func(conn net.Conn) {
				defer conn.Close()
				_, _ = io.Copy(conn, conn)
			}(c)
		}
	}()

	manager := hub.NewManager(func(spec config.HubSpec) (hub.Hub, error) {
		switch spec.Type {
		case "direct":
			return direct.New(spec)
		case "forwarder":
			return forwarder.New(spec)
		case "socks5":
			return socks5.New(spec)
		default:
			t.Fatalf("unexpected type: %s", spec.Type)
			return nil, nil
		}
	})

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	cfg := &config.Config{
		Name: "integration-chain",
		Hubs: []config.HubSpec{
			{ID: "entry-socks", Type: "socks5", Listen: "127.0.0.1:0", Next: "mid-fwd"},
			{ID: "mid-fwd", Type: "forwarder", Listen: "127.0.0.1:0", Next: "exit-direct"},
			{ID: "exit-direct", Type: "direct"},
		},
	}
	if err := config.Validate(cfg); err != nil {
		t.Fatalf("validate: %v", err)
	}
	if err := manager.Apply(ctx, cfg); err != nil {
		t.Fatalf("apply: %v", err)
	}
	defer manager.StopAll()

	entry, ok := manager.Get("entry-socks")
	if !ok {
		t.Fatal("missing entry-socks hub")
	}
	conn, err := entry.Dial(ctx, "tcp", echoLn.Addr().String())
	if err != nil {
		t.Fatalf("dial through chain: %v", err)
	}
	defer conn.Close()

	payload := []byte("nknot-chain-ok")
	if _, err := conn.Write(payload); err != nil {
		t.Fatalf("write: %v", err)
	}
	buf := make([]byte, len(payload))
	if _, err := io.ReadFull(conn, buf); err != nil {
		t.Fatalf("read echo: %v", err)
	}
	if string(buf) != string(payload) {
		t.Fatalf("expected %q, got %q", payload, buf)
	}
}
