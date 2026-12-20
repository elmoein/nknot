package config

import (
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"os"
	"strings"
)

// Config represents a .nknot topology document.
type Config struct {
	SchemaVersion string    `json:"schemaVersion"`
	Name          string    `json:"name"`
	Description   string    `json:"description"`
	API           APIConfig `json:"api"`
	Hubs          []HubSpec `json:"hubs"`
}

// APIConfig configures the local control plane endpoint.
type APIConfig struct {
	Listen         string `json:"listen"`
	Transport      string `json:"transport"`
	UnixSocketPath string `json:"unixSocketPath"`
	AuthToken      string `json:"authToken"`
}

// HubSpec declares one Hub node in the topology graph.
type HubSpec struct {
	ID     string          `json:"id"`
	Type   string          `json:"type"`
	Label  string          `json:"label"`
	Listen string          `json:"listen"`
	Next   string          `json:"next"`
	Config json.RawMessage `json:"config"`
}

// RouterConfig is inspected during graph validation to detect multi-branch cycles.
type RouterConfig struct {
	DefaultTarget string       `json:"defaultTarget"`
	Rules         []RouterRule `json:"rules"`
}

// RouterRule maps a match pattern to a downstream Hub ID.
type RouterRule struct {
	ID        string `json:"id"`
	MatchType string `json:"matchType"`
	Pattern   string `json:"pattern"`
	Target    string `json:"target"`
}

// Load reads and parses a .nknot JSON file from disk.
func Load(path string) (*Config, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("read config %s: %w", path, err)
	}
	return ParseJSON(data)
}

// ParseJSON unmarshals raw .nknot JSON bytes into a Config.
func ParseJSON(data []byte) (*Config, error) {
	var cfg Config
	if err := json.Unmarshal(data, &cfg); err != nil {
		return nil, fmt.Errorf("decode .nknot json: %w", err)
	}
	if cfg.API.Listen == "" {
		cfg.API.Listen = "127.0.0.1:9090"
	}
	return &cfg, nil
}

// Validate checks unique IDs, valid listener addresses, target references, and DFS cycles.
func Validate(cfg *Config) error {
	if cfg == nil {
		return errors.New("config is nil")
	}

	hubMap := make(map[string]HubSpec, len(cfg.Hubs))
	listenMap := make(map[string]string, len(cfg.Hubs))

	for _, h := range cfg.Hubs {
		if strings.TrimSpace(h.ID) == "" {
			return errors.New("hub id must not be empty")
		}
		if _, exists := hubMap[h.ID]; exists {
			return fmt.Errorf("duplicate hub id %q", h.ID)
		}
		hubMap[h.ID] = h

		if h.Listen != "" {
			_, port, err := net.SplitHostPort(h.Listen)
			if err != nil {
				return fmt.Errorf("invalid listen address %q on hub %q: %w", h.Listen, h.ID, err)
			}
			// Port 0 requests an OS-assigned ephemeral port, so multiple hubs may specify it.
			if port != "0" {
				if prev, used := listenMap[h.Listen]; used {
					return fmt.Errorf("listen address %q already bound by hub %q (conflict with %q)", h.Listen, prev, h.ID)
				}
				listenMap[h.Listen] = h.ID
			}
		}
	}

	adj := make(map[string][]string, len(cfg.Hubs))
	for _, h := range cfg.Hubs {
		if h.Type == "router" && len(h.Config) > 0 {
			var rc RouterConfig
			if err := json.Unmarshal(h.Config, &rc); err != nil {
				return fmt.Errorf("invalid router config on hub %q: %w", h.ID, err)
			}
			for _, r := range rc.Rules {
				if r.Target == "" {
					continue
				}
				if _, ok := hubMap[r.Target]; !ok {
					return fmt.Errorf("hub %q rule %q references missing target %q", h.ID, r.ID, r.Target)
				}
				adj[h.ID] = append(adj[h.ID], r.Target)
			}
			if rc.DefaultTarget != "" {
				if _, ok := hubMap[rc.DefaultTarget]; !ok {
					return fmt.Errorf("hub %q defaultTarget references missing hub %q", h.ID, rc.DefaultTarget)
				}
				adj[h.ID] = append(adj[h.ID], rc.DefaultTarget)
			}
			continue
		}
		if h.Next != "" {
			if _, ok := hubMap[h.Next]; !ok {
				return fmt.Errorf("hub %q references missing next hub %q", h.ID, h.Next)
			}
			adj[h.ID] = append(adj[h.ID], h.Next)
		}
	}

	// DFS cycle detection across the directed Hub graph.
	const (
		unvisited = 0
		visiting  = 1
		visited   = 2
	)
	state := make(map[string]int, len(cfg.Hubs))
	stack := make([]string, 0, len(cfg.Hubs))

	var dfs func(id string) error
	dfs = func(id string) error {
		state[id] = visiting
		stack = append(stack, id)
		for _, target := range adj[id] {
			switch state[target] {
			case visiting:
				start := 0
				for i, v := range stack {
					if v == target {
						start = i
						break
					}
				}
				cycle := append(append([]string{}, stack[start:]...), target)
				return fmt.Errorf("cycle detected in hub graph: %s", strings.Join(cycle, " -> "))
			case unvisited:
				if err := dfs(target); err != nil {
					return err
				}
			}
		}
		stack = stack[:len(stack)-1]
		state[id] = visited
		return nil
	}

	for _, h := range cfg.Hubs {
		if state[h.ID] == unvisited {
			if err := dfs(h.ID); err != nil {
				return err
			}
		}
	}

	return nil
}
