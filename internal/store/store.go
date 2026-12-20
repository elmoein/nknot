package store

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"nknot/internal/config"
)

// UserConfig represents ~/.nknot/nknot.config and holds user preferences only.
type UserConfig struct {
	SchemaVersion  string `json:"schemaVersion"`
	Theme          string `json:"theme"`
	ActiveChainID  string `json:"activeChainId"`
	TargetPlatform string `json:"targetPlatform"`
	UpdatedAt      string `json:"updatedAt"`
}

// HubRecord represents one hub file under ~/.nknot/hubs/<id>.json.
type HubRecord struct {
	ID     string          `json:"id"`
	Type   string          `json:"type"`
	Label  string          `json:"label"`
	Listen string          `json:"listen"`
	Config json.RawMessage `json:"config"`
}

// Position stores node coordinates on the chain canvas.
type Position struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
}

// ChainNode links a hub ID into a chain with its outbound connections and canvas position.
type ChainNode struct {
	HubID               string            `json:"hubId"`
	Next                string            `json:"next"`
	Position            Position          `json:"position"`
	RouterDefaultTarget string            `json:"routerDefaultTarget,omitempty"`
	RouterRuleTargets   map[string]string `json:"routerRuleTargets,omitempty"`
}

// ChainRecord represents one chain file under ~/.nknot/chains/<id>.json.
type ChainRecord struct {
	ID          string      `json:"id"`
	Name        string      `json:"name"`
	Description string      `json:"description"`
	Active      bool        `json:"active"`
	Nodes       []ChainNode `json:"nodes"`
	UpdatedAt   string      `json:"updatedAt"`
}

// WorkspaceSnapshot contains the full synchronized state from ~/.nknot/.
type WorkspaceSnapshot struct {
	StorePath string        `json:"storePath"`
	Config    UserConfig    `json:"config"`
	Hubs      []HubRecord   `json:"hubs"`
	Chains    []ChainRecord `json:"chains"`
}

// Store persists user config, hubs, and chains under a base directory (~/.nknot).
type Store struct {
	mu      sync.Mutex
	baseDir string
}

// DefaultBaseDir returns ~/.nknot for the current OS user.
func DefaultBaseDir() (string, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return "", fmt.Errorf("resolve home directory: %w", err)
	}
	return filepath.Join(home, ".nknot"), nil
}

// New opens or initializes a Store at baseDir.
func New(baseDir string) (*Store, error) {
	s := &Store{baseDir: baseDir}
	if err := s.ensureDirs(); err != nil {
		return nil, err
	}
	return s, nil
}

// BaseDir returns the root directory path (~/.nknot).
func (s *Store) BaseDir() string {
	return s.baseDir
}

func (s *Store) configPath() string {
	return filepath.Join(s.baseDir, "nknot.config")
}

func (s *Store) hubsDir() string {
	return filepath.Join(s.baseDir, "hubs")
}

func (s *Store) chainsDir() string {
	return filepath.Join(s.baseDir, "chains")
}

func (s *Store) hubPath(id string) (string, error) {
	clean, err := sanitizeID(id)
	if err != nil {
		return "", err
	}
	return filepath.Join(s.hubsDir(), clean+".json"), nil
}

func (s *Store) chainPath(id string) (string, error) {
	clean, err := sanitizeID(id)
	if err != nil {
		return "", err
	}
	return filepath.Join(s.chainsDir(), clean+".json"), nil
}

func sanitizeID(id string) (string, error) {
	trimmed := strings.TrimSpace(id)
	if trimmed == "" {
		return "", errors.New("identifier must not be empty")
	}
	for _, r := range trimmed {
		ok := (r >= 'a' && r <= 'z') ||
			(r >= 'A' && r <= 'Z') ||
			(r >= '0' && r <= '9') ||
			r == '-' || r == '_'
		if !ok {
			return "", fmt.Errorf("invalid identifier %q: use letters, numbers, hyphens, or underscores", id)
		}
	}
	return trimmed, nil
}

func (s *Store) ensureDirs() error {
	for _, dir := range []string{s.baseDir, s.hubsDir(), s.chainsDir()} {
		if err := os.MkdirAll(dir, 0o700); err != nil {
			return fmt.Errorf("create directory %s: %w", dir, err)
		}
	}
	return nil
}

func writeAtomic(path string, data []byte) error {
	dir := filepath.Dir(path)
	tmp, err := os.CreateTemp(dir, ".tmp-*")
	if err != nil {
		return fmt.Errorf("create temp file: %w", err)
	}
	tmpName := tmp.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpName)
		}
	}()

	if _, err := tmp.Write(data); err != nil {
		_ = tmp.Close()
		return fmt.Errorf("write temp file: %w", err)
	}
	if err := tmp.Chmod(0o600); err != nil {
		_ = tmp.Close()
		return fmt.Errorf("chmod temp file: %w", err)
	}
	if err := tmp.Close(); err != nil {
		return fmt.Errorf("close temp file: %w", err)
	}
	if err := os.Rename(tmpName, path); err != nil {
		return fmt.Errorf("rename temp file to %s: %w", path, err)
	}
	cleanup = false
	return nil
}

func defaultUserConfig() UserConfig {
	return UserConfig{
		SchemaVersion:  "1.0",
		Theme:          "system",
		ActiveChainID:  "",
		TargetPlatform: "darwin/arm64",
		UpdatedAt:      time.Now().UTC().Format(time.RFC3339),
	}
}

// Load loads ~/.nknot/nknot.config, all hubs under hubs/, and all chains under chains/.
func (s *Store) Load() (WorkspaceSnapshot, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if err := s.ensureDirs(); err != nil {
		return WorkspaceSnapshot{}, err
	}

	cfg := defaultUserConfig()
	if raw, err := os.ReadFile(s.configPath()); err == nil {
		if err := json.Unmarshal(raw, &cfg); err != nil {
			return WorkspaceSnapshot{}, fmt.Errorf("parse %s: %w", s.configPath(), err)
		}
		if cfg.SchemaVersion == "" {
			cfg.SchemaVersion = "1.0"
		}
		if cfg.Theme == "" {
			cfg.Theme = "system"
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		return WorkspaceSnapshot{}, fmt.Errorf("read %s: %w", s.configPath(), err)
	}

	hubs, err := s.loadHubsLocked()
	if err != nil {
		return WorkspaceSnapshot{}, err
	}
	chains, err := s.loadChainsLocked()
	if err != nil {
		return WorkspaceSnapshot{}, err
	}

	return WorkspaceSnapshot{
		StorePath: s.baseDir,
		Config:    cfg,
		Hubs:      hubs,
		Chains:    chains,
	}, nil
}

func (s *Store) loadHubsLocked() ([]HubRecord, error) {
	entries, err := os.ReadDir(s.hubsDir())
	if err != nil {
		return nil, fmt.Errorf("read hubs dir: %w", err)
	}
	hubs := make([]HubRecord, 0, len(entries))
	for _, entry := range entries {
		if entry.IsDir() || filepath.Ext(entry.Name()) != ".json" {
			continue
		}
		full := filepath.Join(s.hubsDir(), entry.Name())
		raw, err := os.ReadFile(full)
		if err != nil {
			return nil, fmt.Errorf("read hub %s: %w", entry.Name(), err)
		}
		var h HubRecord
		if err := json.Unmarshal(raw, &h); err != nil {
			return nil, fmt.Errorf("decode hub %s: %w", entry.Name(), err)
		}
		if strings.TrimSpace(h.ID) == "" {
			continue
		}
		hubs = append(hubs, h)
	}
	sort.Slice(hubs, func(i, j int) bool { return hubs[i].ID < hubs[j].ID })
	return hubs, nil
}

func (s *Store) loadChainsLocked() ([]ChainRecord, error) {
	entries, err := os.ReadDir(s.chainsDir())
	if err != nil {
		return nil, fmt.Errorf("read chains dir: %w", err)
	}
	chains := make([]ChainRecord, 0, len(entries))
	for _, entry := range entries {
		if entry.IsDir() || filepath.Ext(entry.Name()) != ".json" {
			continue
		}
		full := filepath.Join(s.chainsDir(), entry.Name())
		raw, err := os.ReadFile(full)
		if err != nil {
			return nil, fmt.Errorf("read chain %s: %w", entry.Name(), err)
		}
		var c ChainRecord
		if err := json.Unmarshal(raw, &c); err != nil {
			return nil, fmt.Errorf("decode chain %s: %w", entry.Name(), err)
		}
		if strings.TrimSpace(c.ID) == "" {
			continue
		}
		chains = append(chains, c)
	}
	sort.Slice(chains, func(i, j int) bool { return chains[i].ID < chains[j].ID })
	return chains, nil
}

// SaveUserConfig persists user-only settings to ~/.nknot/nknot.config.
func (s *Store) SaveUserConfig(cfg UserConfig) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.ensureDirs(); err != nil {
		return err
	}
	if cfg.SchemaVersion == "" {
		cfg.SchemaVersion = "1.0"
	}
	if cfg.Theme != "light" && cfg.Theme != "dark" && cfg.Theme != "system" {
		cfg.Theme = "system"
	}
	cfg.UpdatedAt = time.Now().UTC().Format(time.RFC3339)

	data, err := json.MarshalIndent(cfg, "", "  ")
	if err != nil {
		return fmt.Errorf("encode nknot.config: %w", err)
	}
	return writeAtomic(s.configPath(), append(data, '\n'))
}

// SaveHub writes a single hub record to ~/.nknot/hubs/<id>.json.
func (s *Store) SaveHub(hub HubRecord) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.ensureDirs(); err != nil {
		return err
	}
	path, err := s.hubPath(hub.ID)
	if err != nil {
		return err
	}
	if len(hub.Config) == 0 {
		hub.Config = json.RawMessage("{}")
	}
	data, err := json.MarshalIndent(hub, "", "  ")
	if err != nil {
		return fmt.Errorf("encode hub %s: %w", hub.ID, err)
	}
	return writeAtomic(path, append(data, '\n'))
}

// DeleteHub deletes ~/.nknot/hubs/<id>.json if it exists.
func (s *Store) DeleteHub(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	path, err := s.hubPath(id)
	if err != nil {
		return err
	}
	if err := os.Remove(path); err != nil && !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("delete hub %s: %w", id, err)
	}
	return nil
}

// SaveChain writes a single chain record to ~/.nknot/chains/<id>.json.
// Enforces that no hub may be active in more than one chain simultaneously.
func (s *Store) SaveChain(chain ChainRecord) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.ensureDirs(); err != nil {
		return err
	}
	path, err := s.chainPath(chain.ID)
	if err != nil {
		return err
	}
	if chain.Active {
		existing, err := s.loadChainsLocked()
		if err != nil {
			return err
		}
		if err := CheckActiveHubConflicts(chain, existing); err != nil {
			return err
		}
	}
	chain.UpdatedAt = time.Now().UTC().Format(time.RFC3339)
	data, err := json.MarshalIndent(chain, "", "  ")
	if err != nil {
		return fmt.Errorf("encode chain %s: %w", chain.ID, err)
	}
	return writeAtomic(path, append(data, '\n'))
}

// DeleteChain deletes ~/.nknot/chains/<id>.json if it exists.
func (s *Store) DeleteChain(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	path, err := s.chainPath(id)
	if err != nil {
		return err
	}
	if err := os.Remove(path); err != nil && !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("delete chain %s: %w", id, err)
	}
	return nil
}

// CheckActiveHubConflicts verifies that candidate does not share any hub with another active chain.
func CheckActiveHubConflicts(candidate ChainRecord, allChains []ChainRecord) error {
	if !candidate.Active {
		return nil
	}
	activeOwner := make(map[string]string)
	for _, c := range allChains {
		if !c.Active || c.ID == candidate.ID {
			continue
		}
		for _, n := range c.Nodes {
			activeOwner[n.HubID] = c.ID
		}
	}
	for _, n := range candidate.Nodes {
		if owner, exists := activeOwner[n.HubID]; exists {
			return fmt.Errorf("hub %q is already active in chain %q (each hub can be active in only one chain)", n.HubID, owner)
		}
	}
	return nil
}

// CompileActiveConfig merges all active chains and their referenced hubs into a single runtime config.Config.
// Enforces the single-active-chain-per-hub invariant as well as listener and DFS cycle checks.
func (s *Store) CompileActiveConfig() (*config.Config, error) {
	snap, err := s.Load()
	if err != nil {
		return nil, err
	}
	return CompileChains(snap.Hubs, snap.Chains)
}

// CompileChains combines all active chains into a validated runtime config.Config.
func CompileChains(hubs []HubRecord, chains []ChainRecord) (*config.Config, error) {
	hubMap := make(map[string]HubRecord, len(hubs))
	for _, h := range hubs {
		hubMap[h.ID] = h
	}

	activeOwner := make(map[string]string)
	specs := make([]config.HubSpec, 0)

	for _, c := range chains {
		if !c.Active {
			continue
		}
		for _, n := range c.Nodes {
			if prev, exists := activeOwner[n.HubID]; exists {
				return nil, fmt.Errorf("hub %q is active in both chain %q and chain %q", n.HubID, prev, c.ID)
			}
			activeOwner[n.HubID] = c.ID

			h, ok := hubMap[n.HubID]
			if !ok {
				return nil, fmt.Errorf("chain %q references missing hub %q", c.ID, n.HubID)
			}

			rawCfg := h.Config
			if h.Type == "router" {
				var rc config.RouterConfig
				if len(rawCfg) > 0 {
					_ = json.Unmarshal(rawCfg, &rc)
				}
				if n.RouterDefaultTarget != "" {
					rc.DefaultTarget = n.RouterDefaultTarget
				}
				if len(n.RouterRuleTargets) > 0 {
					for i := range rc.Rules {
						if target, ok := n.RouterRuleTargets[rc.Rules[i].ID]; ok {
							rc.Rules[i].Target = target
						}
					}
				}
				updated, err := json.Marshal(rc)
				if err == nil {
					rawCfg = updated
				}
			}

			specs = append(specs, config.HubSpec{
				ID:     h.ID,
				Type:   h.Type,
				Label:  h.Label,
				Listen: h.Listen,
				Next:   n.Next,
				Config: rawCfg,
			})
		}
	}

	cfg := &config.Config{
		SchemaVersion: "1.0",
		Name:          "nknot-active-chains",
		Description:   "Compiled from active chains in ~/.nknot/chains/",
		Hubs:          specs,
	}
	if err := config.Validate(cfg); err != nil {
		return nil, err
	}
	return cfg, nil
}
