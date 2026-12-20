package store

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestSingleActiveChainPerHub(t *testing.T) {
	dir := t.TempDir()
	st, err := New(dir)
	if err != nil {
		t.Fatalf("new store: %v", err)
	}

	hubA := HubRecord{
		ID:     "wg-main",
		Type:   "wireguard",
		Label:  "WG Main",
		Listen: "127.0.0.1:1081",
		Config: json.RawMessage(`{}`),
	}
	if err := st.SaveHub(hubA); err != nil {
		t.Fatalf("save hub: %v", err)
	}

	chain1 := ChainRecord{
		ID:     "chain-a",
		Name:   "Chain A",
		Active: true,
		Nodes:  []ChainNode{{HubID: "wg-main", Position: Position{X: 0, Y: 0}}},
	}
	if err := st.SaveChain(chain1); err != nil {
		t.Fatalf("save chain1: %v", err)
	}

	// Same hub may appear in an inactive chain.
	chain2Inactive := ChainRecord{
		ID:     "chain-b",
		Name:   "Chain B",
		Active: false,
		Nodes:  []ChainNode{{HubID: "wg-main", Position: Position{X: 0, Y: 0}}},
	}
	if err := st.SaveChain(chain2Inactive); err != nil {
		t.Fatalf("save inactive chain2: %v", err)
	}

	// Activating chain-b must fail because wg-main is already active in chain-a.
	chain2Active := chain2Inactive
	chain2Active.Active = true
	err = st.SaveChain(chain2Active)
	if err == nil || !strings.Contains(err.Error(), "already active in chain") {
		t.Fatalf("expected active hub conflict error, got %v", err)
	}
}

func TestUserConfigAndSnapshotRoundTrip(t *testing.T) {
	dir := t.TempDir()
	st, err := New(dir)
	if err != nil {
		t.Fatalf("new store: %v", err)
	}

	if err := st.SaveUserConfig(UserConfig{
		Theme:          "dark",
		ActiveChainID:  "primary",
		TargetPlatform: "darwin/arm64",
	}); err != nil {
		t.Fatalf("save config: %v", err)
	}

	snap, err := st.Load()
	if err != nil {
		t.Fatalf("load snapshot: %v", err)
	}
	if snap.Config.Theme != "dark" || snap.Config.ActiveChainID != "primary" {
		t.Fatalf("unexpected user config: %+v", snap.Config)
	}
}
