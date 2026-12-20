package singbox_test

import (
	"encoding/json"
	"testing"

	"nknot/internal/config"
	"nknot/internal/singbox"
)

func TestCompileLayeredDetourChain(t *testing.T) {
	fwdCfg, _ := json.Marshal(map[string]any{"targetAddress": "198.51.100.10:51820"})
	wgCfg, _ := json.Marshal(map[string]any{
		"privateKey":    "AAAA",
		"peerPublicKey": "BBBB",
		"endpoint":      "198.51.100.20:51820",
		"address":       "10.0.0.2/32",
		"mtu":           1420,
	})
	vlessCfg, _ := json.Marshal(map[string]any{
		"server":      "edge.example.net",
		"port":        443,
		"uuid":        "8f1c9b2e-4d7a-4c3b-9e6f-1a2b3c4d5e6f",
		"security":    "reality",
		"transport":   "tcp",
		"sni":         "www.cloudflare.com",
		"publicKey":   "PUBKEY",
		"shortId":     "abcd",
		"fingerprint": "chrome",
	})
	sshCfg, _ := json.Marshal(map[string]any{
		"server":   "server-d.internal",
		"port":     22,
		"username": "ops",
	})

	cfg := &config.Config{
		Name: "4-layer-test",
		Hubs: []config.HubSpec{
			{ID: "server-a", Type: "forwarder", Next: "server-b", Config: fwdCfg},
			{ID: "server-b", Type: "wireguard", Next: "server-c", Config: wgCfg},
			{ID: "server-c", Type: "vless", Next: "server-d", Config: vlessCfg},
			{ID: "server-d", Type: "ssh", Listen: "127.0.0.1:1084", Config: sshCfg},
		},
	}

	compiled, err := singbox.Compile(cfg)
	if err != nil {
		t.Fatalf("Compile: %v", err)
	}

	if len(compiled.Endpoints) != 1 {
		t.Fatalf("expected 1 wireguard endpoint, got %d", len(compiled.Endpoints))
	}
	ep := compiled.Endpoints[0]
	if ep["type"] != "wireguard" || ep["tag"] != "server-b" || ep["system"] != false {
		t.Fatalf("unexpected wireguard endpoint: %+v", ep)
	}
	if got := ep["detour"]; got != "server-a" {
		t.Fatalf("expected server-b detour server-a, got %v", got)
	}
	peers, ok := ep["peers"].([]map[string]any)
	if !ok || len(peers) != 1 {
		t.Fatalf("expected 1 wireguard peer, got %+v", ep["peers"])
	}
	if peers[0]["address"] != "198.51.100.20" || peers[0]["port"] != 51820 || peers[0]["public_key"] != "BBBB" {
		t.Fatalf("unexpected wireguard peer: %+v", peers[0])
	}
	allowed, _ := peers[0]["allowed_ips"].([]string)
	if len(allowed) != 2 || allowed[0] != "0.0.0.0/0" || allowed[1] != "::/0" {
		t.Fatalf("unexpected wireguard allowed_ips: %+v", peers[0]["allowed_ips"])
	}

	byTag := map[string]map[string]any{}
	for _, ob := range compiled.Outbounds {
		byTag[ob["tag"].(string)] = ob
	}

	if _, exists := byTag["server-b"]; exists {
		t.Fatalf("wireguard hub server-b must not be emitted in legacy outbounds")
	}
	if got := byTag["server-c"]["detour"]; got != "server-b" {
		t.Fatalf("expected server-c detour server-b, got %v", got)
	}
	if got := byTag["server-d"]["detour"]; got != "server-c" {
		t.Fatalf("expected server-d detour server-c, got %v", got)
	}

	if len(compiled.Inbounds) != 1 {
		t.Fatalf("expected 1 mixed inbound for server-d:1084, got %d", len(compiled.Inbounds))
	}
	in := compiled.Inbounds[0]
	if in["type"] != "mixed" || in["listen"] != "127.0.0.1" || in["listen_port"] != 1084 {
		t.Fatalf("unexpected inbound config: %+v", in)
	}

	rules, _ := compiled.Route["rules"].([]map[string]any)
	if len(rules) != 1 || rules[0]["outbound"] != "server-d" {
		t.Fatalf("expected route rule pointing in-server-d -> server-d, got %+v", rules)
	}
}
