# Nknot

**Nknot** is a single, native cross-platform desktop application built with **Wails v2** (Go backend + embedded React/TypeScript WebView frontend via `embed.FS`). No separate web server, Express proxy, or manual daemon setup is required.

The visual Hub topology studio talks directly to the in-process Go Hub engine using **native Wails Go-to-JS bindings**, while the core engine (`internal/hub`, `internal/hubs`, `internal/config`) stays cleanly decoupled from Wails and OS-specific APIs.

---

## Architecture

```text
┌─────────────────────────────────────────────────────────────────┐
│                    Nknot Native App (Wails v2)                  │
│  ┌──────────────────────────┐    ┌───────────────────────────┐  │
│  │  Embedded WebView UI     │    │  Go App Bindings (app.go) │  │
│  │  (dist/ via embed.FS)    │◀──▶│  • StartEngine(json)      │  │
│  │  • Hub Graph Canvas      │    │  • StopEngine()           │  │
│  │  • DFS Validation View   │    │  • GetEngineStatus()      │  │
│  │  • .nknot / YAML Config  │    │  • Open/Save .nknot       │  │
│  │  • v2rayN URI / QR Tools │    └─────────────┬─────────────┘  │
│  └──────────────────────────┘                  │                │
│                                                ▼                │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │         Decoupled Pure-Go Core (internal/)                │  │
│  │  Hub Interface · HubManager · DFS Validator · 11 Protocols│  │
│  │  (Cross-platform, zero OS-specific side effects)          │  │
│  └───────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────┘
```

### Repository Layout

```text
nknot/
├── main.go                        # Wails v2 entry point (//go:embed all:dist)
├── app.go                         # Native Wails Go-to-JS bindings & OS dialogs
├── wails.json                     # Wails v2 configuration
├── internal/                      # Decoupled OS-agnostic Hub engine
│   ├── hub/hub.go                 # Hub interface, HubManager, Pipe & counters
│   ├── hub/hub_test.go            # Cycle detection, port conflicts, chaining tests
│   ├── config/config.go           # .nknot JSON loader & DFS validator
│   └── hubs/                      # direct, socks5, http, forwarder, router, ssh,
│                                  # wireguard, proxycore (vless/vmess/ss/trojan)
├── src/                           # React/TypeScript Hub studio (embedded in dist/)
├── configs/                       # Starter .nknot JSON and YAML examples
├── .github/workflows/             # Unified CI & multi-platform Wails releases
├── go.mod
└── Makefile
```

---

## Key Capabilities

- **In-memory Hub chaining:** Stack `SOCKS5 -> WireGuard -> VLESS -> Direct` directly through `nextHub.Dial()` with zero extra local port hops and zero host OS side effects (no `iptables`, `ip route`, or `/etc/resolv.conf` changes).
- **Independent intermediate listeners:** Any Hub can bind its own address (e.g., `0.0.0.0:1080` or `127.0.0.1:1081`) so clients enter mid-chain without disrupting upstream Hubs.
- **Auto-synced `~/.nknot/` storage:**
  - `~/.nknot/nknot.config` — user settings only (theme, active chain, target platform).
  - `~/.nknot/hubs/` — one JSON file per reusable Hub definition.
  - `~/.nknot/chains/` — one JSON file per Chain defining hub-to-hub connections and active state.
  - **Single-active-chain rule:** each Hub can be active in only one chain at a time (enforced in both UI and Go backend).
- **Single-file Chain YAML import/export:** Exports a chain together with every referenced Hub's full config into one self-contained `.chain.yaml` file (and imports it back cleanly).
- **All 11 Hub types:** `VLESS`, `VMess`, `Shadowsocks`, `Trojan`, `WireGuard`, `SOCKS5`, `HTTP`, `Router`, `Forwarder`, `SSH`, and `Direct`.
- **v2rayN-style import & WireGuard `.conf`:** Paste or load/drop WireGuard `.conf` files, `wireguard://`, `vless://`, `vmess://`, `trojan://`, `ss://`, `socks5://`, `http://`, or Base64 subscriptions; right-click any Hub or use the Inspector to copy share URIs or export scannable QR code PNGs.
- **Live DFS validation:** Rejects cycles (`A -> B -> A`), duplicate Hub IDs, invalid/conflicting ports (allowing ephemeral `:0` in tests), and broken references.
- **System-matched Light/Dark theme:** Follows OS appearance automatically with manual **System / Light / Dark** override.

---

## Build & Run (macOS Primary Target)

### Prerequisites

- **Go 1.22+**
- **Node.js 20+**
- **Wails CLI v2:** `go install github.com/wailsapp/wails/v2/cmd/wails@latest`
- On macOS: Xcode Command Line Tools (`xcode-select --install`)

### Development

```bash
go mod tidy
npm install
make test              # Run decoupled Go core tests (no WebView CGo needed)
make wails-dev         # Launch native desktop window with live reload
```

### Production Builds

```bash
# macOS (primary target)
make wails-build-darwin-arm64       # Apple Silicon (.app bundle in build/bin/)
make wails-build-darwin-amd64       # Intel Mac (.app bundle in build/bin/)
make wails-build-darwin-universal   # Universal binary (.app bundle)

# Windows & Linux
make wails-build-windows            # Windows amd64 executable
make wails-build-linux              # Linux amd64 binary (requires libwebkit2gtk)
```

---

## GitHub Actions (Test & Release)

- **CI (`.github/workflows/ci.yml`):** Runs `go vet` and `go test` across macOS, Linux, and Windows, type-checks and builds the frontend (`dist/`), and verifies native Wails compilation on macOS (`darwin/arm64`).
- **Release (`.github/workflows/release.yml`):** Triggered by pushing a `v*` tag (e.g., `git tag v0.1.0 && git push origin v0.1.0`). Builds native **macOS** (`.app` zipped), **Windows** (`.exe` zipped), and **Linux** (`.tar.gz`) Wails bundles with SHA-256 checksums, and publishes them to GitHub Releases.

---

## License

Apache-2.0
