package health

import (
	"context"
	"encoding/json"
	"net"
	"strconv"
	"testing"

	"nknot/internal/store"
)

func TestProbeTCPReachableAndUnreachable(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen: %v", err)
	}
	defer func() { _ = ln.Close() }()

	_, portStr, _ := net.SplitHostPort(ln.Addr().String())
	port, _ := strconv.Atoi(portStr)

	cfg, _ := json.Marshal(map[string]any{"server": "127.0.0.1", "port": port})
	res := Probe(context.Background(), store.HubRecord{
		ID:     "vless-ok",
		Type:   "vless",
		Config: cfg,
	}, false)
	if res.Status != "ok" {
		t.Fatalf("expected ok, got %+v", res)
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
