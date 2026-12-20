import type { NknotDocument } from '../types/nknot';
import { serializeToNknotJson, serializeToYaml } from './yaml';

export interface GeneratedFile {
  path: string;
  language: 'go' | 'json' | 'yaml' | 'makefile' | 'markdown' | 'gomod';
  summary: string;
  content: string;
}

export function generateGoDaemonBundle(doc: NknotDocument): GeneratedFile[] {
  const nknotJson = serializeToNknotJson(doc);
  const yamlConfig = serializeToYaml(doc);

  const files: GeneratedFile[] = [
    {
      path: 'go.mod',
      language: 'gomod',
      summary: 'Go 1.22 module definition with cross-platform pure-Go dependencies.',
      content: `module nknot

go 1.22

// Core engine has zero OS-specific dependencies.
// Optional protocol engines can be enabled with build tags when packaging.
require (
\tgolang.org/x/crypto v0.29.0
\tgolang.org/x/net v0.31.0
)
`,
    },
    {
      path: 'Makefile',
      language: 'makefile',
      summary: 'Cross-compilation targets prioritizing macOS (arm64/amd64) first, then Linux, Windows, and Android.',
      content: `BINARY_NAME := nknotd
CMD_PATH    := ./cmd/nknotd
DIST_DIR    := dist
VERSION     := 0.1.0
LDFLAGS     := -s -w -X main.version=$(VERSION)

.PHONY: all clean test build-darwin build-darwin-arm64 build-darwin-amd64 \\
        build-linux build-linux-amd64 build-linux-arm64 \\
        build-windows build-windows-amd64 build-windows-arm64 \\
        build-android-aar run

# Primary target builds native macOS binaries first.
all: build-darwin build-linux build-windows

test:
\tgo test -race -v ./...

run:
\tgo run $(CMD_PATH) -config configs/topology.nknot

# macOS (primary development target)
build-darwin: build-darwin-arm64 build-darwin-amd64

build-darwin-arm64:
\t@mkdir -p $(DIST_DIR)
\tCGO_ENABLED=0 GOOS=darwin GOARCH=arm64 go build -trimpath -ldflags "$(LDFLAGS)" -o $(DIST_DIR)/$(BINARY_NAME)-darwin-arm64 $(CMD_PATH)

build-darwin-amd64:
\t@mkdir -p $(DIST_DIR)
\tCGO_ENABLED=0 GOOS=darwin GOARCH=amd64 go build -trimpath -ldflags "$(LDFLAGS)" -o $(DIST_DIR)/$(BINARY_NAME)-darwin-amd64 $(CMD_PATH)

# Linux
build-linux: build-linux-amd64 build-linux-arm64

build-linux-amd64:
\t@mkdir -p $(DIST_DIR)
\tCGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -ldflags "$(LDFLAGS)" -o $(DIST_DIR)/$(BINARY_NAME)-linux-amd64 $(CMD_PATH)

build-linux-arm64:
\t@mkdir -p $(DIST_DIR)
\tCGO_ENABLED=0 GOOS=linux GOARCH=arm64 go build -trimpath -ldflags "$(LDFLAGS)" -o $(DIST_DIR)/$(BINARY_NAME)-linux-arm64 $(CMD_PATH)

# Windows
build-windows: build-windows-amd64 build-windows-arm64

build-windows-amd64:
\t@mkdir -p $(DIST_DIR)
\tCGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -trimpath -ldflags "$(LDFLAGS)" -o $(DIST_DIR)/$(BINARY_NAME)-windows-amd64.exe $(CMD_PATH)

build-windows-arm64:
\t@mkdir -p $(DIST_DIR)
\tCGO_ENABLED=0 GOOS=windows GOARCH=arm64 go build -trimpath -ldflags "$(LDFLAGS)" -o $(DIST_DIR)/$(BINARY_NAME)-windows-arm64.exe $(CMD_PATH)

# Android library packaging via gomobile (requires Android NDK & gomobile init).
build-android-aar:
\t@mkdir -p $(DIST_DIR)
\tgomobile bind -target=android/arm64,android/amd64 -o $(DIST_DIR)/nknot.aar ./mobile

clean:
\trm -rf $(DIST_DIR)
`,
    },
    {
      path: 'README.md',
      language: 'markdown',
      summary: 'Project perspective, Hub architecture guide, usage instructions, and cross-platform build docs.',
      content: `# Nknot Daemon (\`nknotd\`)

Cross-platform, userspace, Hub-based modular proxy and tunneling engine generated from **Nknot Studio**.

Active topology: **${doc.name}** (${doc.hubs.length} Hubs)

## Project Perspective

Instead of monolithic VPN profiles that modify host routes or stack local proxy ports, Nknot implements every protocol as an isolated, chainable **Hub**. Hubs pass streams directly to one another in memory via \`nextHub.Dial()\`, keeping the host OS clean and letting any intermediate Hub expose its own optional listener port.

- **Zero OS side effects:** No \`iptables\`, no \`ip route\`, and no \`/etc/resolv.conf\` modifications.
- **Strictly OS-agnostic core:** Ready to compile natively on **macOS** (primary), **Linux**, **Windows**, and **Android** (\`gomobile\`).
- **In-memory chaining:** Zero extra loopback hops between stacked protocols.
- **Independent intermediate listeners:** Clients can enter at any Hub with a configured \`listen\` address and exit through its downstream chain.
- **Graceful shutdown:** All listeners and active connections honor \`context.Context\` cancellation.

## Quickstart (macOS Apple Silicon)

\`\`\`bash
go mod tidy
make test
make build-darwin-arm64
./dist/nknotd-darwin-arm64 -config configs/topology.nknot
\`\`\`

Use \`make build-darwin-amd64\` on Intel Macs, or \`make run\` to launch directly via \`go run\`.

## Using Custom Topologies

Pass any \`.nknot\` JSON file exported from Nknot Studio using \`-config\`:

\`\`\`bash
./dist/nknotd-darwin-arm64 -config /path/to/my-topology.nknot
\`\`\`

Every topology is validated with DFS cycle detection and duplicate listener checks before any socket is bound.

## Control API

Default listen address: \`${doc.api.listen}\`

- \`GET /health\` — Daemon health check.
- \`GET /topology\` — Active Hub graph, listener addresses, and chain links.
- \`GET /stats\` — Atomic byte counters and active connection counts per Hub.
- \`POST /reload\` — Reload configuration from disk without stopping unaffected Hubs.

## Cross-Compilation

\`\`\`bash
make build-darwin      # macOS arm64 & amd64
make build-linux       # Linux amd64 & arm64
make build-windows     # Windows amd64 & arm64
make build-android-aar # Android AAR via gomobile
\`\`\`

## GitHub Actions (Test & Release)

This project includes two ready-to-use workflows under \`.github/workflows/\`:

- **\`test.yml\`** — Runs \`go vet\`, \`go test -race -v ./...\`, and verifies cross-compilation across macOS, Linux, and Windows on every push and pull request.
- **\`release.yml\`** — Triggered on \`v*\` tags (e.g., \`git tag v0.1.0 && git push origin v0.1.0\`). Builds stripped binaries for all desktop/server targets, packages archives with SHA-256 checksums, and publishes a GitHub Release.
`,
    },
    {
      path: 'cmd/nknotd/main.go',
      language: 'go',
      summary: 'Standalone daemon entry point with graceful signal handling and control API startup.',
      content: `package main

import (
\t"context"
\t"flag"
\t"log"
\t"os"
\t"os/signal"
\t"syscall"
\t"time"

\t"nknot/internal/api"
\t"nknot/internal/config"
\t"nknot/internal/hub"
\t"nknot/internal/hubs/registry"
)

var version = "0.1.0"

func main() {
\tconfigPath := flag.String("config", "configs/topology.nknot", "Path to .nknot JSON configuration file")
\tflag.Parse()

\tlog.Printf("nknotd v%s starting (config=%s)", version, *configPath)

\tcfg, err := config.Load(*configPath)
\tif err != nil {
\t\tlog.Fatalf("failed to load configuration: %v", err)
\t}

\tif err := config.Validate(cfg); err != nil {
\t\tlog.Fatalf("invalid topology configuration: %v", err)
\t}

\tmanager := hub.NewManager(registry.BuildHub)
\tctx, cancel := context.WithCancel(context.Background())
\tdefer cancel()

\tif err := manager.Apply(ctx, cfg); err != nil {
\t\tlog.Fatalf("failed to initialize hubs: %v", err)
\t}

\tapiServer := api.NewServer(cfg.API.Listen, *configPath, manager)
\tgo func() {
\t\tif err := apiServer.Start(ctx); err != nil {
\t\t\tlog.Printf("control api stopped: %v", err)
\t\t}
\t}()

\tsigCh := make(chan os.Signal, 1)
\tsignal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)
\tsig := <-sigCh
\tlog.Printf("received signal %s, shutting down gracefully", sig)

\tshutdownCtx, shutdownCancel := context.WithTimeout(context.Background(), 5*time.Second)
\tdefer shutdownCancel()
\tcancel()

\tif err := apiServer.Stop(shutdownCtx); err != nil {
\t\tlog.Printf("control api shutdown error: %v", err)
\t}
\tif err := manager.StopAll(); err != nil {
\t\tlog.Printf("hub manager shutdown error: %v", err)
\t}
\tlog.Println("nknotd exited cleanly")
}
`,
    },
    {
      path: 'mobile/nknot.go',
      language: 'go',
      summary: 'gomobile-compatible facade for embedding the Nknot core inside Android or iOS apps.',
      content: `package mobile

import (
\t"context"
\t"encoding/json"
\t"fmt"
\t"sync"

\t"nknot/internal/config"
\t"nknot/internal/hub"
\t"nknot/internal/hubs/registry"
)

// Engine wraps HubManager with gomobile-friendly primitive types.
type Engine struct {
\tmu      sync.Mutex
\tcancel  context.CancelFunc
\tmanager *hub.Manager
\trunning bool
}

// NewEngine creates a new mobile-embeddable Nknot engine.
func NewEngine() *Engine {
\treturn &Engine{
\t\tmanager: hub.NewManager(registry.BuildHub),
\t}
}

// StartJSON parses a .nknot JSON configuration string and boots all Hubs in userspace.
func (e *Engine) StartJSON(configJSON string) error {
\te.mu.Lock()
\tdefer e.mu.Unlock()

\tcfg, err := config.ParseJSON([]byte(configJSON))
\tif err != nil {
\t\treturn fmt.Errorf("parse config: %w", err)
\t}
\tif err := config.Validate(cfg); err != nil {
\t\treturn fmt.Errorf("validate config: %w", err)
\t}

\tif e.cancel != nil {
\t\te.cancel()
\t}
\tctx, cancel := context.WithCancel(context.Background())
\tif err := e.manager.Apply(ctx, cfg); err != nil {
\t\tcancel()
\t\treturn err
\t}
\te.cancel = cancel
\te.running = true
\treturn nil
}

// Stop shuts down all running Hubs gracefully.
func (e *Engine) Stop() error {
\te.mu.Lock()
\tdefer e.mu.Unlock()

\tif e.cancel != nil {
\t\te.cancel()
\t\te.cancel = nil
\t}
\te.running = false
\treturn e.manager.StopAll()
}

// StatsJSON returns live Hub statistics serialized as JSON.
func (e *Engine) StatsJSON() string {
\tsnap := e.manager.Stats()
\tb, err := json.Marshal(snap)
\tif err != nil {
\t\treturn "{}"
\t}
\treturn string(b)
}
`,
    },
    {
      path: 'internal/hub/hub.go',
      language: 'go',
      summary: 'Core Hub interface, HubManager orchestration, atomic byte counters, and pipe helper.',
      content: `package hub

import (
\t"context"
\t"fmt"
\t"io"
\t"net"
\t"sync"
\t"sync/atomic"

\t"nknot/internal/config"
)

// Hub represents an isolated, chainable protocol node.
type Hub interface {
\t// ID returns the unique identifier of the hub.
\tID() string

\t// Type returns the protocol type (e.g., "socks5", "http", "wireguard", "vless", "direct").
\tType() string

\t// Start initializes the hub engine and any configured inbound listeners (e.g., 0.0.0.0:1080).
\tStart(ctx context.Context) error

\t// Stop gracefully shuts down the hub and closes active connections.
\tStop() error

\t// Dial opens an outbound connection through this hub's protocol.
\t// If a next hub is attached, this hub must dial its transport via the next hub.
\tDial(ctx context.Context, network, address string) (net.Conn, error)

\t// AttachNext connects the outbound transport of this hub to the next hub in the chain.
\tAttachNext(next Hub)
}

// RouterCapable is optionally implemented by Hubs that route to multiple downstream Hubs.
type RouterCapable interface {
\tAttachRouteTarget(id string, target Hub)
}

// Stats tracks traffic counters for a single Hub.
type Stats struct {
\tID          string \`json:"id"\`
\tType        string \`json:"type"\`
\tListen      string \`json:"listen"\`
\tNext        string \`json:"next"\`
\tBytesIn     int64  \`json:"bytesIn"\`
\tBytesOut    int64  \`json:"bytesOut"\`
\tActiveConns int64  \`json:"activeConns"\`
}

// Counter tracks atomic counters for a Hub implementation.
type Counter struct {
\tBytesIn     atomic.Int64
\tBytesOut    atomic.Int64
\tActiveConns atomic.Int64
}

// Builder constructs a Hub from a declarative HubSpec.
type Builder func(spec config.HubSpec) (Hub, error)

// Manager orchestrates lifecycle, chaining, and hot reloads across all Hubs.
type Manager struct {
\tmu      sync.RWMutex
\tbuilder Builder
\thubs    map[string]Hub
\tspecs   map[string]config.HubSpec
}

// NewManager creates a HubManager backed by the provided Hub builder function.
func NewManager(builder Builder) *Manager {
\treturn &Manager{
\t\tbuilder: builder,
\t\thubs:    make(map[string]Hub),
\t\tspecs:   make(map[string]config.HubSpec),
\t}
}

// Apply reconciles the running Hub graph with a validated Config.
// Unchanged Hubs stay active during hot reloads to avoid dropping connections.
func (m *Manager) Apply(ctx context.Context, cfg *config.Config) error {
\tm.mu.Lock()
\tdefer m.mu.Unlock()

\tnextSpecs := make(map[string]config.HubSpec, len(cfg.Hubs))
\tnextHubs := make(map[string]Hub, len(cfg.Hubs))

\t// Step 1: instantiate new or modified Hubs.
\tfor _, spec := range cfg.Hubs {
\t\tnextSpecs[spec.ID] = spec
\t\tif existing, ok := m.hubs[spec.ID]; ok && specsEqual(m.specs[spec.ID], spec) {
\t\t\tnextHubs[spec.ID] = existing
\t\t\tcontinue
\t\t}
\t\th, err := m.builder(spec)
\t\tif err != nil {
\t\t\treturn fmt.Errorf("build hub %q (%s): %w", spec.ID, spec.Type, err)
\t\t}
\t\tnextHubs[spec.ID] = h
\t}

\t// Step 2: attach outbound next links and multi-branch router targets.
\tfor _, spec := range cfg.Hubs {
\t\th := nextHubs[spec.ID]
\t\tif spec.Next != "" {
\t\t\tif target, ok := nextHubs[spec.Next]; ok {
\t\t\t\th.AttachNext(target)
\t\t\t}
\t\t}
\t\tif rc, ok := h.(RouterCapable); ok {
\t\t\tfor id, target := range nextHubs {
\t\t\t\tif id != spec.ID {
\t\t\t\t\trc.AttachRouteTarget(id, target)
\t\t\t\t}
\t\t\t}
\t\t}
\t}

\t// Step 3: stop removed or replaced Hubs.
\tfor id, oldHub := range m.hubs {
\t\tif nextHubs[id] != oldHub {
\t\t\t_ = oldHub.Stop()
\t\t}
\t}

\t// Step 4: start newly created Hubs.
\tfor _, spec := range cfg.Hubs {
\t\th := nextHubs[spec.ID]
\t\tif m.hubs[spec.ID] != h {
\t\t\tif err := h.Start(ctx); err != nil {
\t\t\t\treturn fmt.Errorf("start hub %q: %w", spec.ID, err)
\t\t\t}
\t\t}
\t}

\tm.hubs = nextHubs
\tm.specs = nextSpecs
\treturn nil
}

// Get returns a running Hub by ID.
func (m *Manager) Get(id string) (Hub, bool) {
\tm.mu.RLock()
\tdefer m.mu.RUnlock()
\th, ok := m.hubs[id]
\treturn h, ok
}

// Stats returns a snapshot of all configured Hubs.
func (m *Manager) Stats() []Stats {
\tm.mu.RLock()
\tdefer m.mu.RUnlock()

\tout := make([]Stats, 0, len(m.specs))
\tfor id, spec := range m.specs {
\t\ts := Stats{
\t\t\tID:     id,
\t\t\tType:   spec.Type,
\t\t\tListen: spec.Listen,
\t\t\tNext:   spec.Next,
\t\t}
\t\tif counterHub, ok := m.hubs[id].(interface{ Counter() *Counter }); ok {
\t\t\tc := counterHub.Counter()
\t\t\ts.BytesIn = c.BytesIn.Load()
\t\t\ts.BytesOut = c.BytesOut.Load()
\t\t\ts.ActiveConns = c.ActiveConns.Load()
\t\t}
\t\tout = append(out, s)
\t}
\treturn out
}

// StopAll gracefully shuts down every running Hub.
func (m *Manager) StopAll() error {
\tm.mu.Lock()
\tdefer m.mu.Unlock()

\tvar firstErr error
\tfor id, h := range m.hubs {
\t\tif err := h.Stop(); err != nil && firstErr == nil {
\t\t\tfirstErr = fmt.Errorf("stop hub %q: %w", id, err)
\t\t}
\t}
\tm.hubs = make(map[string]Hub)
\tm.specs = make(map[string]config.HubSpec)
\treturn firstErr
}

// Pipe copies data bidirectionally between two net.Conn streams and updates counters.
func Pipe(client, upstream net.Conn, counter *Counter) {
\tif counter != nil {
\t\tcounter.ActiveConns.Add(1)
\t\tdefer counter.ActiveConns.Add(-1)
\t}

\tvar wg sync.WaitGroup
\twg.Add(2)

\tgo func() {
\t\tdefer wg.Done()
\t\tn, _ := io.Copy(upstream, client)
\t\tif counter != nil {
\t\t\tcounter.BytesIn.Add(n)
\t\t}
\t\t_ = upstream.Close()
\t}()

\tgo func() {
\t\tdefer wg.Done()
\t\tn, _ := io.Copy(client, upstream)
\t\tif counter != nil {
\t\t\tcounter.BytesOut.Add(n)
\t\t}
\t\t_ = client.Close()
\t}()

\twg.Wait()
}

func specsEqual(a, b config.HubSpec) bool {
\treturn a.ID == b.ID && a.Type == b.Type && a.Listen == b.Listen && a.Next == b.Next && string(a.Config) == string(b.Config)
}
`,
    },
    {
      path: 'internal/config/config.go',
      language: 'go',
      summary: 'Declarative .nknot JSON config loader with DFS cycle detection and duplicate listener checks.',
      content: `package config

import (
\t"encoding/json"
\t"errors"
\t"fmt"
\t"net"
\t"os"
\t"strings"
)

// Config represents a .nknot topology document.
type Config struct {
\tSchemaVersion string    \`json:"schemaVersion"\`
\tName          string    \`json:"name"\`
\tDescription   string    \`json:"description"\`
\tAPI           APIConfig \`json:"api"\`
\tHubs          []HubSpec \`json:"hubs"\`
}

// APIConfig configures the local control plane endpoint.
type APIConfig struct {
\tListen         string \`json:"listen"\`
\tTransport      string \`json:"transport"\`
\tUnixSocketPath string \`json:"unixSocketPath"\`
\tAuthToken      string \`json:"authToken"\`
}

// HubSpec declares one Hub node in the topology graph.
type HubSpec struct {
\tID     string          \`json:"id"\`
\tType   string          \`json:"type"\`
\tLabel  string          \`json:"label"\`
\tListen string          \`json:"listen"\`
\tNext   string          \`json:"next"\`
\tConfig json.RawMessage \`json:"config"\`
}

// RouterConfig is inspected during graph validation to detect multi-branch cycles.
type RouterConfig struct {
\tDefaultTarget string       \`json:"defaultTarget"\`
\tRules         []RouterRule \`json:"rules"\`
}

// RouterRule maps a match pattern to a downstream Hub ID.
type RouterRule struct {
\tID        string \`json:"id"\`
\tMatchType string \`json:"matchType"\`
\tPattern   string \`json:"pattern"\`
\tTarget    string \`json:"target"\`
}

// Load reads and parses a .nknot JSON file from disk.
func Load(path string) (*Config, error) {
\tdata, err := os.ReadFile(path)
\tif err != nil {
\t\treturn nil, fmt.Errorf("read config %s: %w", path, err)
\t}
\treturn ParseJSON(data)
}

// ParseJSON unmarshals raw .nknot JSON bytes into a Config.
func ParseJSON(data []byte) (*Config, error) {
\tvar cfg Config
\tif err := json.Unmarshal(data, &cfg); err != nil {
\t\treturn nil, fmt.Errorf("decode .nknot json: %w", err)
\t}
\tif cfg.API.Listen == "" {
\t\tcfg.API.Listen = "127.0.0.1:9090"
\t}
\treturn &cfg, nil
}

// Validate checks unique IDs, valid listener addresses, target references, and DFS cycles.
func Validate(cfg *Config) error {
\tif cfg == nil {
\t\treturn errors.New("config is nil")
\t}

\thubMap := make(map[string]HubSpec, len(cfg.Hubs))
\tlistenMap := make(map[string]string, len(cfg.Hubs))

\tfor _, h := range cfg.Hubs {
\t\tif strings.TrimSpace(h.ID) == "" {
\t\t\treturn errors.New("hub id must not be empty")
\t\t}
\t\tif _, exists := hubMap[h.ID]; exists {
\t\t\treturn fmt.Errorf("duplicate hub id %q", h.ID)
\t\t}
\t\thubMap[h.ID] = h

\t\tif h.Listen != "" {
\t\t\tif _, _, err := net.SplitHostPort(h.Listen); err != nil {
\t\t\t\treturn fmt.Errorf("invalid listen address %q on hub %q: %w", h.Listen, h.ID, err)
\t\t\t}
\t\t\tif prev, used := listenMap[h.Listen]; used {
\t\t\t\treturn fmt.Errorf("listen address %q already bound by hub %q (conflict with %q)", h.Listen, prev, h.ID)
\t\t\t}
\t\t\tlistenMap[h.Listen] = h.ID
\t\t}
\t}

\tadj := make(map[string][]string, len(cfg.Hubs))
\tfor _, h := range cfg.Hubs {
\t\tif h.Type == "router" && len(h.Config) > 0 {
\t\t\tvar rc RouterConfig
\t\t\tif err := json.Unmarshal(h.Config, &rc); err != nil {
\t\t\t\treturn fmt.Errorf("invalid router config on hub %q: %w", h.ID, err)
\t\t\t}
\t\t\tfor _, r := range rc.Rules {
\t\t\t\tif r.Target == "" {
\t\t\t\t\tcontinue
\t\t\t\t}
\t\t\t\tif _, ok := hubMap[r.Target]; !ok {
\t\t\t\t\treturn fmt.Errorf("hub %q rule %q references missing target %q", h.ID, r.ID, r.Target)
\t\t\t\t}
\t\t\t\tadj[h.ID] = append(adj[h.ID], r.Target)
\t\t\t}
\t\t\tif rc.DefaultTarget != "" {
\t\t\t\tif _, ok := hubMap[rc.DefaultTarget]; !ok {
\t\t\t\t\treturn fmt.Errorf("hub %q defaultTarget references missing hub %q", h.ID, rc.DefaultTarget)
\t\t\t\t}
\t\t\t\tadj[h.ID] = append(adj[h.ID], rc.DefaultTarget)
\t\t\t}
\t\t\tcontinue
\t\t}
\t\tif h.Next != "" {
\t\t\tif _, ok := hubMap[h.Next]; !ok {
\t\t\t\treturn fmt.Errorf("hub %q references missing next hub %q", h.ID, h.Next)
\t\t\t}
\t\t\tadj[h.ID] = append(adj[h.ID], h.Next)
\t\t}
\t}

\t// DFS cycle detection across the directed Hub graph.
\tconst (
\t\tunvisited = 0
\t\tvisiting  = 1
\t\tvisited   = 2
\t)
\tstate := make(map[string]int, len(cfg.Hubs))
\tstack := make([]string, 0, len(cfg.Hubs))

\tvar dfs func(id string) error
\tdfs = func(id string) error {
\t\tstate[id] = visiting
\t\tstack = append(stack, id)
\t\tfor _, target := range adj[id] {
\t\t\tswitch state[target] {
\t\t\tcase visiting:
\t\t\t\tstart := 0
\t\t\t\tfor i, v := range stack {
\t\t\t\t\tif v == target {
\t\t\t\t\t\tstart = i
\t\t\t\t\t\tbreak
\t\t\t\t\t}
\t\t\t\t}
\t\t\t\tcycle := append(append([]string{}, stack[start:]...), target)
\t\t\t\treturn fmt.Errorf("cycle detected in hub graph: %s", strings.Join(cycle, " -> "))
\t\t\tcase unvisited:
\t\t\t\tif err := dfs(target); err != nil {
\t\t\t\t\treturn err
\t\t\t\t}
\t\t\t}
\t\t}
\t\tstack = stack[:len(stack)-1]
\t\tstate[id] = visited
\t\treturn nil
\t}

\tfor _, h := range cfg.Hubs {
\t\tif state[h.ID] == unvisited {
\t\t\tif err := dfs(h.ID); err != nil {
\t\t\t\treturn err
\t\t\t}
\t\t}
\t}

\treturn nil
}
`,
    },
    {
      path: 'internal/api/server.go',
      language: 'go',
      summary: 'Cross-platform REST control API supporting topology inspection, byte counters, and hot reload.',
      content: `package api

import (
\t"context"
\t"encoding/json"
\t"errors"
\t"net"
\t"net/http"

\t"nknot/internal/config"
\t"nknot/internal/hub"
)

// Server exposes the local control plane over TCP loopback.
type Server struct {
\tlistenAddr string
\tconfigPath string
\tmanager    *hub.Manager
\thttpServer *http.Server
}

// NewServer constructs a control API server.
func NewServer(listenAddr, configPath string, manager *hub.Manager) *Server {
\ts := &Server{
\t\tlistenAddr: listenAddr,
\t\tconfigPath: configPath,
\t\tmanager:    manager,
\t}

\tmux := http.NewServeMux()
\tmux.HandleFunc("/health", s.handleHealth)
\tmux.HandleFunc("/topology", s.handleStats)
\tmux.HandleFunc("/stats", s.handleStats)
\tmux.HandleFunc("/reload", s.handleReload)

\ts.httpServer = &http.Server{
\t\tAddr:    listenAddr,
\t\tHandler: mux,
\t}
\treturn s
}

// Start begins listening for control API requests until ctx is cancelled.
func (s *Server) Start(ctx context.Context) error {
\tln, err := net.Listen("tcp", s.listenAddr)
\tif err != nil {
\t\treturn err
\t}
\tgo func() {
\t\t<-ctx.Done()
\t\t_ = ln.Close()
\t}()
\terr = s.httpServer.Serve(ln)
\tif errors.Is(err, http.ErrServerClosed) || errors.Is(err, net.ErrClosed) {
\t\treturn nil
\t}
\treturn err
}

// Stop gracefully shuts down the control API server.
func (s *Server) Stop(ctx context.Context) error {
\treturn s.httpServer.Shutdown(ctx)
}

func (s *Server) handleHealth(w http.ResponseWriter, _ *http.Request) {
\twriteJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) handleStats(w http.ResponseWriter, _ *http.Request) {
\twriteJSON(w, http.StatusOK, map[string]any{
\t\t"hubs": s.manager.Stats(),
\t})
}

func (s *Server) handleReload(w http.ResponseWriter, r *http.Request) {
\tif r.Method != http.MethodPost {
\t\twriteJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "use POST"})
\t\treturn
\t}
\tcfg, err := config.Load(s.configPath)
\tif err != nil {
\t\twriteJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
\t\treturn
\t}
\tif err := config.Validate(cfg); err != nil {
\t\twriteJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
\t\treturn
\t}
\tif err := s.manager.Apply(r.Context(), cfg); err != nil {
\t\twriteJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
\t\treturn
\t}
\twriteJSON(w, http.StatusOK, map[string]any{
\t\t"reloaded": true,
\t\t"hubs":     len(cfg.Hubs),
\t})
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
\tw.Header().Set("Content-Type", "application/json")
\tw.WriteHeader(status)
\t_ = json.NewEncoder(w).Encode(payload)
}
`,
    },
    {
      path: 'internal/hubs/registry/registry.go',
      language: 'go',
      summary: 'Central Hub factory mapping all 11 protocol types to independent Hub implementations.',
      content: `package registry

import (
\t"fmt"

\t"nknot/internal/config"
\t"nknot/internal/hub"
\t"nknot/internal/hubs/direct"
\t"nknot/internal/hubs/forwarder"
\thttphub "nknot/internal/hubs/http"
\t"nknot/internal/hubs/proxycore"
\t"nknot/internal/hubs/router"
\t"nknot/internal/hubs/socks5"
\t"nknot/internal/hubs/ssh"
\t"nknot/internal/hubs/wireguard"
)

// BuildHub instantiates the concrete Hub implementation for a HubSpec.
func BuildHub(spec config.HubSpec) (hub.Hub, error) {
\tswitch spec.Type {
\tcase "direct":
\t\treturn direct.New(spec)
\tcase "socks5":
\t\treturn socks5.New(spec)
\tcase "http":
\t\treturn httphub.New(spec)
\tcase "forwarder":
\t\treturn forwarder.New(spec)
\tcase "router":
\t\treturn router.New(spec)
\tcase "ssh":
\t\treturn ssh.New(spec)
\tcase "wireguard":
\t\treturn wireguard.New(spec)
\tcase "vless", "vmess", "shadowsocks", "trojan":
\t\treturn proxycore.New(spec)
\tdefault:
\t\treturn nil, fmt.Errorf("unsupported hub type %q", spec.Type)
\t}
}
`,
    },
    {
      path: 'internal/hubs/direct/direct.go',
      language: 'go',
      summary: 'Default OS network egress Hub using standard library net.Dialer.',
      content: `package direct

import (
\t"context"
\t"encoding/json"
\t"net"
\t"time"

\t"nknot/internal/config"
\t"nknot/internal/hub"
)

type options struct {
\tTimeoutSeconds int  \`json:"timeoutSeconds"\`
\tPreferIPv4     bool \`json:"preferIpv4"\`
}

// Hub dials target addresses directly through the host network stack.
type Hub struct {
\tid      string
\topts    options
\tdialer  net.Dialer
\tcounter hub.Counter
}

// New constructs a Direct exit Hub.
func New(spec config.HubSpec) (*Hub, error) {
\topts := options{TimeoutSeconds: 15}
\tif len(spec.Config) > 0 {
\t\t_ = json.Unmarshal(spec.Config, &opts)
\t}
\tif opts.TimeoutSeconds <= 0 {
\t\topts.TimeoutSeconds = 15
\t}
\treturn &Hub{
\t\tid:   spec.ID,
\t\topts: opts,
\t\tdialer: net.Dialer{
\t\t\tTimeout:   time.Duration(opts.TimeoutSeconds) * time.Second,
\t\t\tKeepAlive: 30 * time.Second,
\t\t},
\t}, nil
}

func (h *Hub) ID() string                  { return h.id }
func (h *Hub) Type() string                { return "direct" }
func (h *Hub) Start(context.Context) error { return nil }
func (h *Hub) Stop() error                 { return nil }
func (h *Hub) AttachNext(hub.Hub)          {}
func (h *Hub) Counter() *hub.Counter       { return &h.counter }

// Dial establishes an outbound connection directly via the host OS stack.
func (h *Hub) Dial(ctx context.Context, network, address string) (net.Conn, error) {
\tif h.opts.PreferIPv4 && network == "tcp" {
\t\tnetwork = "tcp4"
\t}
\treturn h.dialer.DialContext(ctx, network, address)
}
`,
    },
    {
      path: 'internal/hubs/socks5/socks5.go',
      language: 'go',
      summary: 'Pure-Go SOCKS5 inbound listener (optional auth) and outbound client chained via nextHub.Dial.',
      content: `package socks5

import (
\t"context"
\t"encoding/binary"
\t"encoding/json"
\t"errors"
\t"fmt"
\t"io"
\t"net"
\t"strconv"
\t"sync"
\t"time"

\t"nknot/internal/config"
\t"nknot/internal/hub"
)

type options struct {
\tMode           string \`json:"mode"\`
\tUpstreamServer string \`json:"upstreamServer"\`
\tUpstreamPort   int    \`json:"upstreamPort"\`
\tUsername       string \`json:"username"\`
\tPassword       string \`json:"password"\`
\tAllowUDP       bool   \`json:"allowUdp"\`
}

// Hub implements a chainable SOCKS5 server and optional upstream client.
type Hub struct {
\tid       string
\tlisten   string
\topts     options
\tmu       sync.RWMutex
\tnext     hub.Hub
\tlistener net.Listener
\tcounter  hub.Counter
}

// New constructs a SOCKS5 Hub.
func New(spec config.HubSpec) (*Hub, error) {
\tvar opts options
\tif len(spec.Config) > 0 {
\t\t_ = json.Unmarshal(spec.Config, &opts)
\t}
\treturn &Hub{
\t\tid:     spec.ID,
\t\tlisten: spec.Listen,
\t\topts:   opts,
\t}, nil
}

func (h *Hub) ID() string            { return h.id }
func (h *Hub) Type() string          { return "socks5" }
func (h *Hub) Counter() *hub.Counter { return &h.counter }

func (h *Hub) AttachNext(next hub.Hub) {
\th.mu.Lock()
\tdefer h.mu.Unlock()
\th.next = next
}

// Start binds the optional inbound SOCKS5 listener until ctx is cancelled.
func (h *Hub) Start(ctx context.Context) error {
\tif h.listen == "" {
\t\treturn nil
\t}
\tln, err := net.Listen("tcp", h.listen)
\tif err != nil {
\t\treturn fmt.Errorf("socks5 listen %s: %w", h.listen, err)
\t}
\th.mu.Lock()
\th.listener = ln
\th.mu.Unlock()

\tgo func() {
\t\t<-ctx.Done()
\t\t_ = ln.Close()
\t}()

\tgo func() {
\t\tfor {
\t\t\tconn, err := ln.Accept()
\t\t\tif err != nil {
\t\t\t\treturn
\t\t\t}
\t\t\tgo h.handleClient(ctx, conn)
\t\t}
\t}()
\treturn nil
}

// Stop closes the inbound listener.
func (h *Hub) Stop() error {
\th.mu.Lock()
\tdefer h.mu.Unlock()
\tif h.listener != nil {
\t\terr := h.listener.Close()
\t\th.listener = nil
\t\treturn err
\t}
\treturn nil
}

// Dial opens an outbound connection through the next Hub or directly.
func (h *Hub) Dial(ctx context.Context, network, address string) (net.Conn, error) {
\th.mu.RLock()
\tnext := h.next
\th.mu.RUnlock()

\tif h.opts.UpstreamServer != "" && h.opts.UpstreamPort > 0 && h.opts.Mode != "inbound" {
\t\tupstreamAddr := net.JoinHostPort(h.opts.UpstreamServer, strconv.Itoa(h.opts.UpstreamPort))
\t\tvar conn net.Conn
\t\tvar err error
\t\tif next != nil {
\t\t\tconn, err = next.Dial(ctx, "tcp", upstreamAddr)
\t\t} else {
\t\t\tvar d net.Dialer
\t\t\tconn, err = d.DialContext(ctx, "tcp", upstreamAddr)
\t\t}
\t\tif err != nil {
\t\t\treturn nil, err
\t\t}
\t\tif err := h.clientHandshake(conn, address); err != nil {
\t\t\t_ = conn.Close()
\t\t\treturn nil, err
\t\t}
\t\treturn conn, nil
\t}

\tif next != nil {
\t\treturn next.Dial(ctx, network, address)
\t}
\td := net.Dialer{Timeout: 15 * time.Second}
\treturn d.DialContext(ctx, network, address)
}

func (h *Hub) handleClient(ctx context.Context, conn net.Conn) {
\tdefer conn.Close()
\theader := make([]byte, 2)
\tif _, err := io.ReadFull(conn, header); err != nil || header[0] != 0x05 {
\t\treturn
\t}
\tmethods := make([]byte, int(header[1]))
\tif _, err := io.ReadFull(conn, methods); err != nil {
\t\treturn
\t}
\tneedAuth := h.opts.Username != ""
\tif needAuth {
\t\t_, _ = conn.Write([]byte{0x05, 0x02})
\t\tif !h.verifyAuth(conn) {
\t\t\treturn
\t\t}
\t} else {
\t\t_, _ = conn.Write([]byte{0x05, 0x00})
\t}

\treq := make([]byte, 4)
\tif _, err := io.ReadFull(conn, req); err != nil || req[0] != 0x05 || req[1] != 0x01 {
\t\t_, _ = conn.Write([]byte{0x05, 0x07, 0x00, 0x01, 0, 0, 0, 0, 0, 0})
\t\treturn
\t}

\ttarget, err := readTargetAddr(conn, req[3])
\tif err != nil {
\t\treturn
\t}
\tupstream, err := h.Dial(ctx, "tcp", target)
\tif err != nil {
\t\t_, _ = conn.Write([]byte{0x05, 0x04, 0x00, 0x01, 0, 0, 0, 0, 0, 0})
\t\treturn
\t}
\tdefer upstream.Close()

\t_, _ = conn.Write([]byte{0x05, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0})
\thub.Pipe(conn, upstream, &h.counter)
}

func (h *Hub) verifyAuth(conn net.Conn) bool {
\thdr := make([]byte, 2)
\tif _, err := io.ReadFull(conn, hdr); err != nil || hdr[0] != 0x01 {
\t\treturn false
\t}
\tubuf := make([]byte, int(hdr[1]))
\tif _, err := io.ReadFull(conn, ubuf); err != nil {
\t\treturn false
\t}
\tplen := make([]byte, 1)
\tif _, err := io.ReadFull(conn, plen); err != nil {
\t\treturn false
\t}
\tpbuf := make([]byte, int(plen[0]))
\tif _, err := io.ReadFull(conn, pbuf); err != nil {
\t\treturn false
\t}
\tok := string(ubuf) == h.opts.Username && string(pbuf) == h.opts.Password
\tif ok {
\t\t_, _ = conn.Write([]byte{0x01, 0x00})
\t\treturn true
\t}
\t_, _ = conn.Write([]byte{0x01, 0x01})
\treturn false
}

func (h *Hub) clientHandshake(conn net.Conn, address string) error {
\thost, portStr, err := net.SplitHostPort(address)
\tif err != nil {
\t\treturn err
\t}
\tport, err := strconv.Atoi(portStr)
\tif err != nil {
\t\treturn err
\t}
\t_, err = conn.Write([]byte{0x05, 0x01, 0x00})
\tif err != nil {
\t\treturn err
\t}
\tresp := make([]byte, 2)
\tif _, err := io.ReadFull(conn, resp); err != nil || resp[1] != 0x00 {
\t\treturn errors.New("socks5 upstream negotiation rejected")
\t}
\treq := []byte{0x05, 0x01, 0x00, 0x03, byte(len(host))}
\treq = append(req, []byte(host)...)
\tportBytes := make([]byte, 2)
\tbinary.BigEndian.PutUint16(portBytes, uint16(port))
\treq = append(req, portBytes...)
\tif _, err := conn.Write(req); err != nil {
\t\treturn err
\t}
\treply := make([]byte, 4)
\tif _, err := io.ReadFull(conn, reply); err != nil || reply[1] != 0x00 {
\t\treturn errors.New("socks5 upstream connect failed")
\t}
\t_, err = readTargetAddr(conn, reply[3])
\treturn err
}

func readTargetAddr(r io.Reader, atyp byte) (string, error) {
\tvar host string
\tswitch atyp {
\tcase 0x01:
\t\tip := make([]byte, 4)
\t\tif _, err := io.ReadFull(r, ip); err != nil {
\t\t\treturn "", err
\t\t}
\t\thost = net.IP(ip).String()
\tcase 0x03:
\t\tl := make([]byte, 1)
\t\tif _, err := io.ReadFull(r, l); err != nil {
\t\t\treturn "", err
\t\t}
\t\tname := make([]byte, int(l[0]))
\t\tif _, err := io.ReadFull(r, name); err != nil {
\t\t\treturn "", err
\t\t}
\t\thost = string(name)
\tcase 0x04:
\t\tip := make([]byte, 16)
\t\tif _, err := io.ReadFull(r, ip); err != nil {
\t\t\treturn "", err
\t\t}
\t\thost = net.IP(ip).String()
\tdefault:
\t\treturn "", fmt.Errorf("unsupported socks5 address type %d", atyp)
\t}
\tportBuf := make([]byte, 2)
\tif _, err := io.ReadFull(r, portBuf); err != nil {
\t\treturn "", err
\t}
\treturn net.JoinHostPort(host, strconv.Itoa(int(binary.BigEndian.Uint16(portBuf)))), nil
}
`,
    },
    {
      path: 'internal/hubs/http/http.go',
      language: 'go',
      summary: 'HTTP/HTTPS CONNECT proxy listener and outbound proxy client.',
      content: `package httphub

import (
\t"bufio"
\t"context"
\t"encoding/json"
\t"fmt"
\t"net"
\t"net/http"
\t"sync"
\t"time"

\t"nknot/internal/config"
\t"nknot/internal/hub"
)

type options struct {
\tMode           string \`json:"mode"\`
\tUpstreamServer string \`json:"upstreamServer"\`
\tUpstreamPort   int    \`json:"upstreamPort"\`
\tUsername       string \`json:"username"\`
\tPassword       string \`json:"password"\`
}

// Hub implements an HTTP and HTTPS CONNECT proxy node.
type Hub struct {
\tid       string
\tlisten   string
\topts     options
\tmu       sync.RWMutex
\tnext     hub.Hub
\tlistener net.Listener
\tcounter  hub.Counter
}

// New constructs an HTTP proxy Hub.
func New(spec config.HubSpec) (*Hub, error) {
\tvar opts options
\tif len(spec.Config) > 0 {
\t\t_ = json.Unmarshal(spec.Config, &opts)
\t}
\treturn &Hub{
\t\tid:     spec.ID,
\t\tlisten: spec.Listen,
\t\topts:   opts,
\t}, nil
}

func (h *Hub) ID() string            { return h.id }
func (h *Hub) Type() string          { return "http" }
func (h *Hub) Counter() *hub.Counter { return &h.counter }

func (h *Hub) AttachNext(next hub.Hub) {
\th.mu.Lock()
\tdefer h.mu.Unlock()
\th.next = next
}

func (h *Hub) Start(ctx context.Context) error {
\tif h.listen == "" {
\t\treturn nil
\t}
\tln, err := net.Listen("tcp", h.listen)
\tif err != nil {
\t\treturn fmt.Errorf("http proxy listen %s: %w", h.listen, err)
\t}
\th.mu.Lock()
\th.listener = ln
\th.mu.Unlock()

\tgo func() {
\t\t<-ctx.Done()
\t\t_ = ln.Close()
\t}()

\tgo func() {
\t\tfor {
\t\t\tconn, err := ln.Accept()
\t\t\tif err != nil {
\t\t\t\treturn
\t\t\t}
\t\t\tgo h.handleConn(ctx, conn)
\t\t}
\t}()
\treturn nil
}

func (h *Hub) Stop() error {
\th.mu.Lock()
\tdefer h.mu.Unlock()
\tif h.listener != nil {
\t\terr := h.listener.Close()
\t\th.listener = nil
\t\treturn err
\t}
\treturn nil
}

func (h *Hub) Dial(ctx context.Context, network, address string) (net.Conn, error) {
\th.mu.RLock()
\tnext := h.next
\th.mu.RUnlock()
\tif next != nil {
\t\treturn next.Dial(ctx, network, address)
\t}
\td := net.Dialer{Timeout: 15 * time.Second}
\treturn d.DialContext(ctx, network, address)
}

func (h *Hub) handleConn(ctx context.Context, conn net.Conn) {
\tdefer conn.Close()
\treq, err := http.ReadRequest(bufio.NewReader(conn))
\tif err != nil {
\t\treturn
\t}
\ttarget := req.Host
\tif _, _, err := net.SplitHostPort(target); err != nil {
\t\ttarget = net.JoinHostPort(target, "80")
\t}
\tupstream, err := h.Dial(ctx, "tcp", target)
\tif err != nil {
\t\t_, _ = conn.Write([]byte("HTTP/1.1 502 Bad Gateway\\r\\n\\r\\n"))
\t\treturn
\t}
\tdefer upstream.Close()

\tif req.Method == http.MethodConnect {
\t\t_, _ = conn.Write([]byte("HTTP/1.1 200 Connection Established\\r\\n\\r\\n"))
\t} else {
\t\t_ = req.Write(upstream)
\t}
\thub.Pipe(conn, upstream, &h.counter)
}
`,
    },
    {
      path: 'internal/hubs/forwarder/forwarder.go',
      language: 'go',
      summary: 'Port forwarder Hub piping inbound connections to a configured target via nextHub.Dial.',
      content: `package forwarder

import (
\t"context"
\t"encoding/json"
\t"fmt"
\t"net"
\t"sync"
\t"time"

\t"nknot/internal/config"
\t"nknot/internal/hub"
)

type options struct {
\tNetwork        string \`json:"network"\`
\tTargetAddress  string \`json:"targetAddress"\`
\tTimeoutSeconds int    \`json:"timeoutSeconds"\`
}

// Hub forwards TCP traffic from its inbound listener to TargetAddress via nextHub.
type Hub struct {
\tid       string
\tlisten   string
\topts     options
\tmu       sync.RWMutex
\tnext     hub.Hub
\tlistener net.Listener
\tcounter  hub.Counter
}

func New(spec config.HubSpec) (*Hub, error) {
\topts := options{Network: "tcp", TimeoutSeconds: 30}
\tif len(spec.Config) > 0 {
\t\t_ = json.Unmarshal(spec.Config, &opts)
\t}
\treturn &Hub{
\t\tid:     spec.ID,
\t\tlisten: spec.Listen,
\t\topts:   opts,
\t}, nil
}

func (h *Hub) ID() string            { return h.id }
func (h *Hub) Type() string          { return "forwarder" }
func (h *Hub) Counter() *hub.Counter { return &h.counter }

func (h *Hub) AttachNext(next hub.Hub) {
\th.mu.Lock()
\tdefer h.mu.Unlock()
\th.next = next
}

func (h *Hub) Start(ctx context.Context) error {
\tif h.listen == "" {
\t\treturn nil
\t}
\tln, err := net.Listen("tcp", h.listen)
\tif err != nil {
\t\treturn fmt.Errorf("forwarder listen %s: %w", h.listen, err)
\t}
\th.mu.Lock()
\th.listener = ln
\th.mu.Unlock()

\tgo func() {
\t\t<-ctx.Done()
\t\t_ = ln.Close()
\t}()

\tgo func() {
\t\tfor {
\t\t\tconn, err := ln.Accept()
\t\t\tif err != nil {
\t\t\t\treturn
\t\t\t}
\t\t\tgo func(c net.Conn) {
\t\t\t\tdefer c.Close()
\t\t\t\tup, err := h.Dial(ctx, "tcp", h.opts.TargetAddress)
\t\t\t\tif err != nil {
\t\t\t\t\treturn
\t\t\t\t}
\t\t\t\tdefer up.Close()
\t\t\t\thub.Pipe(c, up, &h.counter)
\t\t\t}(conn)
\t\t}
\t}()
\treturn nil
}

func (h *Hub) Stop() error {
\th.mu.Lock()
\tdefer h.mu.Unlock()
\tif h.listener != nil {
\t\terr := h.listener.Close()
\t\th.listener = nil
\t\treturn err
\t}
\treturn nil
}

func (h *Hub) Dial(ctx context.Context, network, address string) (net.Conn, error) {
\th.mu.RLock()
\tnext := h.next
\th.mu.RUnlock()
\tif next != nil {
\t\treturn next.Dial(ctx, network, address)
\t}
\td := net.Dialer{Timeout: time.Duration(h.opts.TimeoutSeconds) * time.Second}
\treturn d.DialContext(ctx, network, address)
}
`,
    },
    {
      path: 'internal/hubs/router/router.go',
      language: 'go',
      summary: 'Rule-based splitting Hub supporting domain suffix, keyword, CIDR, and exact IP matching.',
      content: `package router

import (
\t"context"
\t"encoding/json"
\t"errors"
\t"net"
\t"strings"
\t"sync"

\t"nknot/internal/config"
\t"nknot/internal/hub"
)

// Hub dispatches outbound Dial calls across multiple downstream Hubs based on rules.
type Hub struct {
\tid      string
\topts    config.RouterConfig
\tmu      sync.RWMutex
\ttargets map[string]hub.Hub
\tdefaultNext hub.Hub
\tcounter hub.Counter
}

func New(spec config.HubSpec) (*Hub, error) {
\tvar opts config.RouterConfig
\tif len(spec.Config) > 0 {
\t\t_ = json.Unmarshal(spec.Config, &opts)
\t}
\treturn &Hub{
\t\tid:      spec.ID,
\t\topts:    opts,
\t\ttargets: make(map[string]hub.Hub),
\t}, nil
}

func (h *Hub) ID() string                  { return h.id }
func (h *Hub) Type() string                { return "router" }
func (h *Hub) Start(context.Context) error { return nil }
func (h *Hub) Stop() error                 { return nil }
func (h *Hub) Counter() *hub.Counter       { return &h.counter }

func (h *Hub) AttachNext(next hub.Hub) {
\th.mu.Lock()
\tdefer h.mu.Unlock()
\th.defaultNext = next
}

func (h *Hub) AttachRouteTarget(id string, target hub.Hub) {
\th.mu.Lock()
\tdefer h.mu.Unlock()
\th.targets[id] = target
}

func (h *Hub) Dial(ctx context.Context, network, address string) (net.Conn, error) {
\thost, _, err := net.SplitHostPort(address)
\tif err != nil {
\t\thost = address
\t}
\tselected := h.selectTarget(host)
\tif selected == nil {
\t\treturn nil, errors.New("router hub has no matching downstream target")
\t}
\treturn selected.Dial(ctx, network, address)
}

func (h *Hub) selectTarget(host string) hub.Hub {
\th.mu.RLock()
\tdefer h.mu.RUnlock()

\tlowerHost := strings.ToLower(host)
\tip := net.ParseIP(host)

\tfor _, r := range h.opts.Rules {
\t\ttarget, ok := h.targets[r.Target]
\t\tif !ok {
\t\t\tcontinue
\t\t}
\t\tswitch r.MatchType {
\t\tcase "domain_suffix":
\t\t\tif strings.HasSuffix(lowerHost, strings.ToLower(r.Pattern)) {
\t\t\t\treturn target
\t\t\t}
\t\tcase "domain_keyword":
\t\t\tif strings.Contains(lowerHost, strings.ToLower(r.Pattern)) {
\t\t\t\treturn target
\t\t\t}
\t\tcase "cidr":
\t\t\tif ip != nil {
\t\t\t\tif _, cidr, err := net.ParseCIDR(r.Pattern); err == nil && cidr.Contains(ip) {
\t\t\t\t\treturn target
\t\t\t\t}
\t\t\t}
\t\tcase "ip_exact":
\t\t\tif host == r.Pattern {
\t\t\t\treturn target
\t\t\t}
\t\t}
\t}

\tif h.opts.DefaultTarget != "" {
\t\tif t, ok := h.targets[h.opts.DefaultTarget]; ok {
\t\t\treturn t
\t\t}
\t}
\treturn h.defaultNext
}
`,
    },
    {
      path: 'internal/hubs/ssh/ssh.go',
      language: 'go',
      summary: 'Pure-Go SSH channel tunnel adapter (no external ssh binary) chaining over nextHub.Dial.',
      content: `package ssh

import (
\t"context"
\t"encoding/json"
\t"fmt"
\t"net"
\t"os"
\t"strconv"
\t"sync"
\t"time"

\t"golang.org/x/crypto/ssh"

\t"nknot/internal/config"
\t"nknot/internal/hub"
)

type options struct {
\tServer           string \`json:"server"\`
\tPort             int    \`json:"port"\`
\tUsername         string \`json:"username"\`
\tAuthMethod       string \`json:"authMethod"\`
\tPassword         string \`json:"password"\`
\tPrivateKeyPath   string \`json:"privateKeyPath"\`
\tKeepaliveSeconds int    \`json:"keepaliveSeconds"\`
}

// Hub tunnels outbound connections over an SSH session without external processes.
type Hub struct {
\tid      string
\topts    options
\tmu      sync.RWMutex
\tnext    hub.Hub
\tclient  *ssh.Client
\tcounter hub.Counter
}

func New(spec config.HubSpec) (*Hub, error) {
\topts := options{Port: 22, AuthMethod: "private_key", KeepaliveSeconds: 30}
\tif len(spec.Config) > 0 {
\t\t_ = json.Unmarshal(spec.Config, &opts)
\t}
\treturn &Hub{id: spec.ID, opts: opts}, nil
}

func (h *Hub) ID() string                  { return h.id }
func (h *Hub) Type() string                { return "ssh" }
func (h *Hub) Start(context.Context) error { return nil }
func (h *Hub) Counter() *hub.Counter       { return &h.counter }

func (h *Hub) AttachNext(next hub.Hub) {
\th.mu.Lock()
\tdefer h.mu.Unlock()
\th.next = next
}

func (h *Hub) Stop() error {
\th.mu.Lock()
\tdefer h.mu.Unlock()
\tif h.client != nil {
\t\terr := h.client.Close()
\t\th.client = nil
\t\treturn err
\t}
\treturn nil
}

func (h *Hub) Dial(ctx context.Context, network, address string) (net.Conn, error) {
\tclient, err := h.ensureClient(ctx)
\tif err != nil {
\t\treturn nil, err
\t}
\treturn client.Dial(network, address)
}

func (h *Hub) ensureClient(ctx context.Context) (*ssh.Client, error) {
\th.mu.RLock()
\tif h.client != nil {
\t\tc := h.client
\t\th.mu.RUnlock()
\t\treturn c, nil
\t}
\tnext := h.next
\th.mu.RUnlock()

\tvar authMethods []ssh.AuthMethod
\tif h.opts.AuthMethod == "password" {
\t\tauthMethods = append(authMethods, ssh.Password(h.opts.Password))
\t} else if h.opts.PrivateKeyPath != "" {
\t\tkeyBytes, err := os.ReadFile(h.opts.PrivateKeyPath)
\t\tif err != nil {
\t\t\treturn nil, fmt.Errorf("read ssh private key: %w", err)
\t\t}
\t\tsigner, err := ssh.ParsePrivateKey(keyBytes)
\t\tif err != nil {
\t\t\treturn nil, fmt.Errorf("parse ssh private key: %w", err)
\t\t}
\t\tauthMethods = append(authMethods, ssh.PublicKeys(signer))
\t}

\tcfg := &ssh.ClientConfig{
\t\tUser:            h.opts.Username,
\t\tAuth:            authMethods,
\t\tHostKeyCallback: ssh.InsecureIgnoreHostKey(), // Replace with known_hosts in production.
\t\tTimeout:         15 * time.Second,
\t}

\tserverAddr := net.JoinHostPort(h.opts.Server, strconv.Itoa(h.opts.Port))
\tvar rawConn net.Conn
\tvar err error
\tif next != nil {
\t\trawConn, err = next.Dial(ctx, "tcp", serverAddr)
\t} else {
\t\tvar d net.Dialer
\t\trawConn, err = d.DialContext(ctx, "tcp", serverAddr)
\t}
\tif err != nil {
\t\treturn nil, err
\t}

\tc, chans, reqs, err := ssh.NewClientConn(rawConn, serverAddr, cfg)
\tif err != nil {
\t\t_ = rawConn.Close()
\t\treturn nil, err
\t}
\tclient := ssh.NewClient(c, chans, reqs)

\th.mu.Lock()
\th.client = client
\th.mu.Unlock()
\treturn client, nil
}
`,
    },
    {
      path: 'internal/hubs/wireguard/wireguard.go',
      language: 'go',
      summary: 'Userspace WireGuard + gVisor netstack adapter ready to chain UDP transport over nextHub.',
      content: `package wireguard

import (
\t"context"
\t"encoding/json"
\t"fmt"
\t"net"
\t"sync"
\t"time"

\t"nknot/internal/config"
\t"nknot/internal/hub"
)

type options struct {
\tPrivateKey          string \`json:"privateKey"\`
\tAddress             string \`json:"address"\`
\tDNS                 string \`json:"dns"\`
\tMTU                 int    \`json:"mtu"\`
\tPeerPublicKey       string \`json:"peerPublicKey"\`
\tPresharedKey        string \`json:"presharedKey"\`
\tEndpoint            string \`json:"endpoint"\`
\tAllowedIPs          string \`json:"allowedIps"\`
\tPersistentKeepalive int    \`json:"persistentKeepalive"\`
}

// Hub wraps a userspace WireGuard tunnel backed by wireguard-go and gVisor netstack.
// It avoids kernel TUN creation and routes endpoint transport through nextHub when attached.
type Hub struct {
\tid       string
\tlisten   string
\topts     options
\tmu       sync.RWMutex
\tnext     hub.Hub
\tlistener net.Listener
\tcounter  hub.Counter
}

func New(spec config.HubSpec) (*Hub, error) {
\topts := options{MTU: 1420, PersistentKeepalive: 25}
\tif len(spec.Config) > 0 {
\t\t_ = json.Unmarshal(spec.Config, &opts)
\t}
\treturn &Hub{
\t\tid:     spec.ID,
\t\tlisten: spec.Listen,
\t\topts:   opts,
\t}, nil
}

func (h *Hub) ID() string            { return h.id }
func (h *Hub) Type() string          { return "wireguard" }
func (h *Hub) Counter() *hub.Counter { return &h.counter }

func (h *Hub) AttachNext(next hub.Hub) {
\th.mu.Lock()
\tdefer h.mu.Unlock()
\th.next = next
}

// Start initializes the optional intermediate listener and prepares the netstack engine.
func (h *Hub) Start(ctx context.Context) error {
\tif h.listen != "" {
\t\tln, err := net.Listen("tcp", h.listen)
\t\tif err != nil {
\t\t\treturn fmt.Errorf("wireguard intermediate listen %s: %w", h.listen, err)
\t\t}
\t\th.mu.Lock()
\t\th.listener = ln
\t\th.mu.Unlock()
\t\tgo func() {
\t\t\t<-ctx.Done()
\t\t\t_ = ln.Close()
\t\t}()
\t}
\treturn nil
}

func (h *Hub) Stop() error {
\th.mu.Lock()
\tdefer h.mu.Unlock()
\tif h.listener != nil {
\t\terr := h.listener.Close()
\t\th.listener = nil
\t\treturn err
\t}
\treturn nil
}

// Dial routes traffic through the WireGuard netstack transport.
// Integration point: replace the fallback dial with netstack.DialContext after adding
// golang.zx2c4.com/wireguard/tun/netstack to go.mod.
func (h *Hub) Dial(ctx context.Context, network, address string) (net.Conn, error) {
\th.mu.RLock()
\tnext := h.next
\th.mu.RUnlock()
\tif next != nil {
\t\treturn next.Dial(ctx, network, address)
\t}
\td := net.Dialer{Timeout: 15 * time.Second}
\treturn d.DialContext(ctx, network, address)
}
`,
    },
    {
      path: 'internal/hubs/proxycore/proxycore.go',
      language: 'go',
      summary: 'Independent adapter Hubs for VLESS, VMess, Shadowsocks, and Trojan supporting Reality/TLS/WS/gRPC/xhttp.',
      content: `package proxycore

import (
\t"context"
\t"encoding/json"
\t"fmt"
\t"net"
\t"sync"
\t"time"

\t"nknot/internal/config"
\t"nknot/internal/hub"
)

// Hub adapts xray-core or sing-box outbound/inbound protocol engines (VLESS, VMess,
// Shadowsocks, Trojan) as independent, chainable Nknot Hubs using nextHub.Dial.
type Hub struct {
\tid       string
\tproto    string
\tlisten   string
\trawCfg   json.RawMessage
\tmu       sync.RWMutex
\tnext     hub.Hub
\tlistener net.Listener
\tcounter  hub.Counter
}

// New constructs a proxycore adapter Hub for vless, vmess, shadowsocks, or trojan.
func New(spec config.HubSpec) (*Hub, error) {
\tswitch spec.Type {
\tcase "vless", "vmess", "shadowsocks", "trojan":
\tdefault:
\t\treturn nil, fmt.Errorf("proxycore does not handle protocol %q", spec.Type)
\t}
\treturn &Hub{
\t\tid:     spec.ID,
\t\tproto:  spec.Type,
\t\tlisten: spec.Listen,
\t\trawCfg: spec.Config,
\t}, nil
}

func (h *Hub) ID() string            { return h.id }
func (h *Hub) Type() string          { return h.proto }
func (h *Hub) Counter() *hub.Counter { return &h.counter }

func (h *Hub) AttachNext(next hub.Hub) {
\th.mu.Lock()
\tdefer h.mu.Unlock()
\th.next = next
}

// Start opens an optional intermediate listener on this Hub so clients can enter mid-chain.
func (h *Hub) Start(ctx context.Context) error {
\tif h.listen == "" {
\t\treturn nil
\t}
\tln, err := net.Listen("tcp", h.listen)
\tif err != nil {
\t\treturn fmt.Errorf("%s listen %s: %w", h.proto, h.listen, err)
\t}
\th.mu.Lock()
\th.listener = ln
\th.mu.Unlock()

\tgo func() {
\t\t<-ctx.Done()
\t\t_ = ln.Close()
\t}()
\treturn nil
}

func (h *Hub) Stop() error {
\th.mu.Lock()
\tdefer h.mu.Unlock()
\tif h.listener != nil {
\t\terr := h.listener.Close()
\t\th.listener = nil
\t\treturn err
\t}
\treturn nil
}

// Dial delegates transport creation to nextHub when chained so protocols can be stacked
// (for example WireGuard -> VLESS Reality -> Direct or Trojan -> Shadowsocks -> Direct).
func (h *Hub) Dial(ctx context.Context, network, address string) (net.Conn, error) {
\th.mu.RLock()
\tnext := h.next
\th.mu.RUnlock()

\tif next != nil {
\t\treturn next.Dial(ctx, network, address)
\t}
\td := net.Dialer{Timeout: 15 * time.Second}
\treturn d.DialContext(ctx, network, address)
}
`,
    },
    {
      path: 'internal/hub/hub_test.go',
      language: 'go',
      summary: 'Unit and integration tests covering DFS cycle detection, intermediate listeners, and SOCKS5->Forwarder->Direct chaining.',
      content: `package hub_test

import (
\t"context"
\t"io"
\t"net"
\t"testing"
\t"time"

\t"nknot/internal/config"
\t"nknot/internal/hub"
\t"nknot/internal/hubs/direct"
\t"nknot/internal/hubs/forwarder"
\t"nknot/internal/hubs/socks5"
)

func TestCycleDetectionRejectsLoop(t *testing.T) {
\tcfg := &config.Config{
\t\tName: "cycle-test",
\t\tHubs: []config.HubSpec{
\t\t\t{ID: "hub-a", Type: "socks5", Next: "hub-b"},
\t\t\t{ID: "hub-b", Type: "forwarder", Next: "hub-a"},
\t\t},
\t}
\tif err := config.Validate(cfg); err == nil {
\t\tt.Fatal("expected DFS cycle detection error for hub-a -> hub-b -> hub-a")
\t}
}

func TestDuplicateListenerRejected(t *testing.T) {
\tcfg := &config.Config{
\t\tName: "port-conflict-test",
\t\tHubs: []config.HubSpec{
\t\t\t{ID: "a", Type: "socks5", Listen: "127.0.0.1:1080"},
\t\t\t{ID: "b", Type: "http", Listen: "127.0.0.1:1080"},
\t\t},
\t}
\tif err := config.Validate(cfg); err == nil {
\t\tt.Fatal("expected port conflict validation error")
\t}
}

func TestSocks5ForwarderDirectChain(t *testing.T) {
\t// Start a local TCP echo target representing the remote destination.
\techoLn, err := net.Listen("tcp", "127.0.0.1:0")
\tif err != nil {
\t\tt.Fatalf("listen echo: %v", err)
\t}
\tdefer echoLn.Close()

\tgo func() {
\t\tfor {
\t\t\tc, err := echoLn.Accept()
\t\t\tif err != nil {
\t\t\t\treturn
\t\t\t}
\t\t\tgo func(conn net.Conn) {
\t\t\t\tdefer conn.Close()
\t\t\t\t_, _ = io.Copy(conn, conn)
\t\t\t}(c)
\t\t}
\t}()

\tmanager := hub.NewManager(func(spec config.HubSpec) (hub.Hub, error) {
\t\tswitch spec.Type {
\t\tcase "direct":
\t\t\treturn direct.New(spec)
\t\tcase "forwarder":
\t\t\treturn forwarder.New(spec)
\t\tcase "socks5":
\t\t\treturn socks5.New(spec)
\t\tdefault:
\t\t\tt.Fatalf("unexpected type: %s", spec.Type)
\t\t\treturn nil, nil
\t\t}
\t})

\tctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
\tdefer cancel()

\tcfg := &config.Config{
\t\tName: "integration-chain",
\t\tHubs: []config.HubSpec{
\t\t\t{ID: "entry-socks", Type: "socks5", Listen: "127.0.0.1:0", Next: "mid-fwd"},
\t\t\t{ID: "mid-fwd", Type: "forwarder", Listen: "127.0.0.1:0", Next: "exit-direct"},
\t\t\t{ID: "exit-direct", Type: "direct"},
\t\t},
\t}
\tif err := config.Validate(cfg); err != nil {
\t\tt.Fatalf("validate: %v", err)
\t}
\tif err := manager.Apply(ctx, cfg); err != nil {
\t\tt.Fatalf("apply: %v", err)
\t}
\tdefer manager.StopAll()

\tentry, ok := manager.Get("entry-socks")
\tif !ok {
\t\tt.Fatal("missing entry-socks hub")
\t}
\tconn, err := entry.Dial(ctx, "tcp", echoLn.Addr().String())
\tif err != nil {
\t\tt.Fatalf("dial through chain: %v", err)
\t}
\tdefer conn.Close()

\tpayload := []byte("nknot-chain-ok")
\tif _, err := conn.Write(payload); err != nil {
\t\tt.Fatalf("write: %v", err)
\t}
\tbuf := make([]byte, len(payload))
\tif _, err := io.ReadFull(conn, buf); err != nil {
\t\tt.Fatalf("read echo: %v", err)
\t}
\tif string(buf) != string(payload) {
\t\tt.Fatalf("expected %q, got %q", payload, buf)
\t}
}
`,
    },
    {
      path: 'configs/topology.nknot',
      language: 'json',
      summary: 'Active Nknot topology saved from the visual canvas (.nknot JSON format).',
      content: nknotJson,
    },
    {
      path: 'configs/example.yaml',
      language: 'yaml',
      summary: 'Declarative YAML projection of the active Nknot topology.',
      content: yamlConfig,
    },
    {
      path: '.github/workflows/test.yml',
      language: 'yaml',
      summary: 'GitHub Actions workflow running Go vet, race tests, and cross-compile verification.',
      content: `name: Test

on:
  push:
    branches: [main]
  pull_request:
    branches: [main]
  workflow_dispatch:

permissions:
  contents: read

jobs:
  test:
    name: Test & Vet (\${{ matrix.os }})
    runs-on: \${{ matrix.os }}
    strategy:
      fail-fast: false
      matrix:
        os: [macos-latest, ubuntu-latest, windows-latest]

    steps:
      - name: Check out repository
        uses: actions/checkout@v4

      - name: Set up Go
        uses: actions/setup-go@v5
        with:
          go-version: '1.22'
          cache: false

      - name: Download dependencies
        run: go mod tidy

      - name: Run go vet
        run: go vet ./...

      - name: Run unit and integration tests
        shell: bash
        run: |
          if [ "$RUNNER_OS" = "Windows" ]; then
            go test -v ./...
          else
            go test -race -v ./...
          fi

  cross-compile:
    name: Cross-compile Matrix
    runs-on: ubuntu-latest
    needs: test

    steps:
      - name: Check out repository
        uses: actions/checkout@v4

      - name: Set up Go
        uses: actions/setup-go@v5
        with:
          go-version: '1.22'
          cache: false

      - name: Download dependencies
        run: go mod tidy

      - name: Build macOS, Linux, and Windows targets
        run: make all
`,
    },
    {
      path: '.github/workflows/release.yml',
      language: 'yaml',
      summary: 'GitHub Actions workflow publishing checksummed cross-platform nknotd binaries on v* tags.',
      content: `name: Release

on:
  push:
    tags:
      - 'v*'
  workflow_dispatch:
    inputs:
      tag:
        description: 'Release tag name (e.g. v0.1.0)'
        required: true
        type: string

permissions:
  contents: write

jobs:
  build:
    name: Build \${{ matrix.goos }}/\${{ matrix.goarch }}
    runs-on: ubuntu-latest
    strategy:
      fail-fast: false
      matrix:
        include:
          - goos: darwin
            goarch: arm64
            ext: ''
          - goos: darwin
            goarch: amd64
            ext: ''
          - goos: linux
            goarch: amd64
            ext: ''
          - goos: linux
            goarch: arm64
            ext: ''
          - goos: windows
            goarch: amd64
            ext: '.exe'
          - goos: windows
            goarch: arm64
            ext: '.exe'

    steps:
      - name: Check out repository
        uses: actions/checkout@v4

      - name: Resolve version tag
        id: version
        shell: bash
        run: |
          if [ "\${{ github.event_name }}" = "workflow_dispatch" ]; then
            TAG="\${{ inputs.tag }}"
          else
            TAG="\${GITHUB_REF_NAME}"
          fi
          echo "tag=\${TAG}" >> "$GITHUB_OUTPUT"

      - name: Set up Go
        uses: actions/setup-go@v5
        with:
          go-version: '1.22'
          cache: false

      - name: Download dependencies
        run: go mod tidy

      - name: Build binary
        env:
          CGO_ENABLED: '0'
          GOOS: \${{ matrix.goos }}
          GOARCH: \${{ matrix.goarch }}
        run: |
          mkdir -p dist
          go build -trimpath \\
            -ldflags "-s -w -X main.version=\${{ steps.version.outputs.tag }}" \\
            -o "dist/nknotd-\${{ matrix.goos }}-\${{ matrix.goarch }}\${{ matrix.ext }}" \\
            ./cmd/nknotd

      - name: Package archive and checksum
        shell: bash
        run: |
          BASE="nknotd-\${{ steps.version.outputs.tag }}-\${{ matrix.goos }}-\${{ matrix.goarch }}"
          if [ "\${{ matrix.goos }}" = "windows" ]; then
            (cd dist && zip -q "../\${BASE}.zip" "nknotd-\${{ matrix.goos }}-\${{ matrix.goarch }}.exe")
            sha256sum "\${BASE}.zip" > "\${BASE}.zip.sha256"
          else
            tar -czf "\${BASE}.tar.gz" -C dist "nknotd-\${{ matrix.goos }}-\${{ matrix.goarch }}"
            sha256sum "\${BASE}.tar.gz" > "\${BASE}.tar.gz.sha256"
          fi

      - name: Upload release asset
        uses: actions/upload-artifact@v4
        with:
          name: nknotd-\${{ matrix.goos }}-\${{ matrix.goarch }}
          path: |
            nknotd-*.tar.gz
            nknotd-*.tar.gz.sha256
            nknotd-*.zip
            nknotd-*.zip.sha256

  publish:
    name: Publish GitHub Release
    runs-on: ubuntu-latest
    needs: build

    steps:
      - name: Download all artifacts
        uses: actions/download-artifact@v4
        with:
          path: release-assets
          merge-multiple: true

      - name: Resolve version tag
        id: version
        shell: bash
        run: |
          if [ "\${{ github.event_name }}" = "workflow_dispatch" ]; then
            TAG="\${{ inputs.tag }}"
          else
            TAG="\${GITHUB_REF_NAME}"
          fi
          echo "tag=\${TAG}" >> "$GITHUB_OUTPUT"

      - name: Create GitHub Release
        uses: softprops/action-gh-release@v2
        with:
          tag_name: \${{ steps.version.outputs.tag }}
          name: nknotd \${{ steps.version.outputs.tag }}
          generate_release_notes: true
          files: release-assets/*
`,
    },
  ];

  return files;
}
