# Nknot

**Nknot** is a single, native cross-platform desktop application built with **Wails v2** (Go backend + embedded React/TypeScript WebView frontend via `embed.FS`). No separate web server, Express proxy, or manual daemon setup is required.

The visual Hub topology studio talks directly to the in-process Go Hub engine using **native Wails Go-to-JS bindings**, while the core engine (`internal/hub`, `internal/hubs`, `internal/config`) stays cleanly decoupled from Wails and OS-specific APIs so it remains reusable for Android (`gomobile`) and headless CLI (`cmd/nknotd`).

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
│  │  (Reused by Wails Desktop, cmd/nknotd CLI, mobile/ AAR)   │  │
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
│   ├── api/server.go              # Optional REST API for headless CLI mode
│   └── hubs/                      # direct, socks5, http, forwarder, router, ssh,
│                                  # wireguard, proxycore (vless/vmess/ss/trojan)
├── cmd/nknotd/main.go             # Optional headless CLI entry point
├── mobile/nknot.go                # Optional gomobile Android/iOS facade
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
- **Native `.nknot` file dialogs:** Open and save full chained topologies as `.nknot` JSON directly via OS file dialogs inside Wails.
- **All 11 Hub types:** `VLESS`, `VMess`, `Shadowsocks`, `Trojan`, `WireGuard`, `SOCKS5`, `HTTP`, `Router`, `Forwarder`, `SSH`, and `Direct`.
- **v2rayN-style import & share:** Paste single/multi-line `vless://`, `vmess://`, `trojan://`, `ss://`, `socks5://`, `http://`, Base64 subscriptions, or WireGuard `.conf` blocks; right-click any Hub or use the Inspector to copy share URIs or export scannable QR code PNGs.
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

# Optional headless CLI & Android
make cli-all                        # Standalone nknotd binaries (no GUI)
make build-android-aar              # Android AAR via gomobile
```

---

## GitHub Actions (Test & Release)

- **CI (`.github/workflows/ci.yml`):** Runs `go vet` and `go test` across macOS, Linux, and Windows, type-checks and builds the frontend (`dist/`), and verifies native Wails compilation on macOS (`darwin/arm64`).
- **Release (`.github/workflows/release.yml`):** Triggered by pushing a `v*` tag (e.g., `git tag v0.1.0 && git push origin v0.1.0`). Builds native **macOS** (`.app` zipped), **Windows** (`.exe` zipped), and **Linux** (`.tar.gz`) Wails bundles plus optional headless `nknotd` CLI binaries with SHA-256 checksums, and publishes them to GitHub Releases.

---

## License

Apache-2.0
