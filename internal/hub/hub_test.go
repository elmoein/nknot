package hub_test

import (
	"context"
	"encoding/json"
	"io"
	"net"
	"strings"
	"testing"
	"time"

	"nknot/internal/config"
	"nknot/internal/hub"
	"nknot/internal/hubs/direct"
	"nknot/internal/hubs/forwarder"
	"nknot/internal/hubs/proxycore"
	"nknot/internal/hubs/socks5"
	"nknot/internal/hubs/wireguard"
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

// TestLayeredProviderChain verifies that A -> B -> C means:
// Layer 1 (A: Direct) provides connection to Layer 2 (B: Forwarder),
// which provides connection to Layer 3 (C: SOCKS5 inbound entry).
func TestLayeredProviderChain(t *testing.T) {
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

	fwdCfg, _ := json.Marshal(map[string]any{
		"network":        "tcp",
		"targetAddress":  echoLn.Addr().String(),
		"timeoutSeconds": 10,
	})

	cfg := &config.Config{
		Name: "layered-chain",
		Hubs: []config.HubSpec{
			{ID: "base-direct", Type: "direct", Next: "layer2-fwd"},
			{ID: "layer2-fwd", Type: "forwarder", Listen: "127.0.0.1:0", Next: "layer3-socks", Config: fwdCfg},
			{ID: "layer3-socks", Type: "socks5", Listen: "127.0.0.1:0"},
		},
	}
	if err := config.Validate(cfg); err != nil {
		t.Fatalf("validate: %v", err)
	}
	if err := manager.Apply(ctx, cfg); err != nil {
		t.Fatalf("apply: %v", err)
	}
	defer manager.StopAll()

	top, ok := manager.Get("layer3-socks")
	if !ok {
		t.Fatal("missing layer3-socks hub")
	}
	// Dialing layer3-socks must route through layer2-fwd (to echoLn) via base-direct.
	conn, err := top.Dial(ctx, "tcp", "ignored.invalid:9999")
	if err != nil {
		t.Fatalf("dial through layered chain: %v", err)
	}
	defer conn.Close()

	payload := []byte("nknot-layer-ok")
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

func TestStubbedEnginesFailClosed(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()

	wg, err := wireguard.New(config.HubSpec{ID: "wg-1", Type: "wireguard"})
	if err != nil {
		t.Fatalf("wireguard.New: %v", err)
	}
	if _, err := wg.Dial(ctx, "tcp", "1.1.1.1:443"); err == nil || !strings.Contains(err.Error(), "wireguard-go") {
		t.Fatalf("expected fail-closed wireguard error, got %v", err)
	}

	vl, err := proxycore.New(config.HubSpec{ID: "vless-1", Type: "vless"})
	if err != nil {
		t.Fatalf("proxycore.New: %v", err)
	}
	if _, err := vl.Dial(ctx, "tcp", "1.1.1.1:443"); err == nil || !strings.Contains(err.Error(), "sing-box") {
		t.Fatalf("expected fail-closed vless error, got %v", err)
	}
}
