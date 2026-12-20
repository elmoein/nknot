package health

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"net"
	"strconv"
	"testing"

	"nknot/internal/store"
)

func TestProbeProxycoreHonestStatus(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen: %v", err)
	}
	defer func() { _ = ln.Close() }()

	_, portStr, _ := net.SplitHostPort(ln.Addr().String())
	port, _ := strconv.Atoi(portStr)

	cfg, _ := json.Marshal(map[string]any{"server": "127.0.0.1", "port": port})
	res := Probe(context.Background(), store.HubRecord{
		ID:     "vless-stub",
		Type:   "vless",
		Config: cfg,
	}, false)
	if res.Status != "warn" {
		t.Fatalf("expected warn (passthrough stub not verified), got %+v", res)
	}

	_ = ln.Close()
	resFail := Probe(context.Background(), store.HubRecord{
		ID:     "vless-down",
		Type:   "vless",
		Config: cfg,
	}, false)
	if resFail.Status != "fail" {
		t.Fatalf("expected fail on closed port, got %+v", resFail)
	}
}

func TestProbeWireGuardNeverFakeOK(t *testing.T) {
	validKey := base64.StdEncoding.EncodeToString(make([]byte, 32))
	cfg, _ := json.Marshal(map[string]any{
		"privateKey":    validKey,
		"peerPublicKey": validKey,
		"endpoint":      "127.0.0.1:51820",
	})
	res := Probe(context.Background(), store.HubRecord{
		ID:     "wg-1",
		Type:   "wireguard",
		Config: cfg,
	}, true)
	if res.Status == "ok" {
		t.Fatalf("expected WireGuard probe NOT to return fake green ok, got %+v", res)
	}

	badCfg, _ := json.Marshal(map[string]any{
		"privateKey":    "not-a-key",
		"peerPublicKey": validKey,
		"endpoint":      "127.0.0.1:51820",
	})
	resBad := Probe(context.Background(), store.HubRecord{
		ID:     "wg-bad",
		Type:   "wireguard",
		Config: badCfg,
	}, true)
	if resBad.Status != "fail" {
		t.Fatalf("expected fail for invalid WireGuard key, got %+v", resBad)
	}
}
