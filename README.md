# Nknot

**Nknot** is a unified, cross-platform, Hub-based modular proxy and tunneling project combining:

1. **The real Go daemon source code (`nknotd`)** directly at the repository root (`cmd/nknotd/`, `internal/`, `mobile/`, `go.mod`, `Makefile`).
2. **The visual Hub topology Studio (`src/`)**, which reads those exact same Go files directly (single source of truth) and lets you design, validate, import/share v2rayN URIs, and save `.nknot` JSON topologies.

---

## Repository Structure

```text
nknot/
├── cmd/nknotd/main.go             # Standalone daemon entry point
├── mobile/nknot.go                # gomobile-compatible Android/iOS facade
├── internal/
│   ├── hub/hub.go                 # Core Hub interface, HubManager, Pipe & atomic counters
│   ├── hub/hub_test.go            # Unit & integration tests (cycle check, chaining)
│   ├── config/config.go           # .nknot JSON loader & DFS cycle validator
│   ├── api/server.go              # Cross-platform REST control API
│   └── hubs/
│       ├── registry/registry.go   # Factory mapping all 11 protocol Hub types
│       ├── direct/direct.go
│       ├── socks5/socks5.go
│       ├── http/http.go
│       ├── forwarder/forwarder.go
│       ├── router/router.go
│       ├── ssh/ssh.go
│       ├── wireguard/wireguard.go
│       └── proxycore/proxycore.go # VLESS, VMess, Shadowsocks, Trojan adapters
├── configs/
│   ├── topology.nknot             # Active .nknot JSON topology
│   └── example.yaml               # Declarative YAML projection
├── .github/workflows/
│   ├── ci.yml                     # Go vet/test/cross-compile + Studio lint/build
│   └── release.yml                # Multi-platform nknotd + Studio GitHub Releases
├── src/                           # Visual Hub Studio UI (imports real Go files via ?raw)
├── go.mod
├── Makefile                       # macOS-first cross-compile targets
└── README.md
```

---

## Project Perspective

Instead of monolithic VPN profiles that modify host routes or stack local proxy ports, Nknot implements every protocol as an isolated, chainable **Hub**:

- **Zero OS side effects:** No `iptables`, no `ip route`, and no `/etc/resolv.conf` edits.
- **In-memory chaining:** Hubs pass streams directly via `nextHub.Dial()` with zero extra loopback hops.
- **Independent intermediate listeners:** Any Hub in a chain can expose its own `listen` port (for example, `127.0.0.1:1081`) so clients enter mid-chain without disrupting upstream Hubs.
- **Cross-platform core:** Strictly OS-agnostic Go core targeting **macOS** (`darwin/arm64`, `darwin/amd64`) first, then **Linux**, **Windows**, and **Android** (`gomobile`).
- **Local-first `.nknot` config + v2rayN sharing:** Save full chains as local `.nknot` JSON files, or import/export standard `vless://`, `vmess://`, `trojan://`, `ss://`, `socks5://`, `http://`, Base64 subscriptions, and WireGuard `.conf` files with QR codes.

---

## Quickstart

### Build & Run the Go Daemon (macOS First)

Requires **Go 1.22+**.

```bash
go mod tidy
make test
make build-darwin-arm64    # Apple Silicon (or make build-darwin-amd64 for Intel)
./dist/nknotd-darwin-arm64 -config configs/topology.nknot
```

Other targets:

```bash
make build-darwin          # macOS arm64 & amd64
make build-linux           # Linux amd64 & arm64
make build-windows         # Windows amd64 & arm64
make build-android-aar     # Android AAR via gomobile
```

### Run the Visual Hub Studio

Requires **Node.js 20+**.

```bash
npm install
npm run dev
```

Useful scripts:

```bash
npm run lint               # TypeScript check (tsc --noEmit)
npm run build              # Production build to dist/
```

---

## Control API

Default listen address: `127.0.0.1:9090`

- `GET /health` — Health check
- `GET /topology` — Active Hub graph, listener addresses, and chain links
- `GET /stats` — Atomic byte counters and active connection counts per Hub
- `POST /reload` — Hot reload `.nknot` config without dropping unaffected Hubs

---

## GitHub Actions (Test & Release)

- **CI (`.github/workflows/ci.yml`):** Runs `go vet`, `go test`, full Go cross-compilation (`make all`), and Studio `lint`/`build` on every push and pull request to `main`.
- **Release (`.github/workflows/release.yml`):** On any `v*` tag (e.g., `git tag v0.1.0 && git push origin v0.1.0`), builds and publishes checksummed archives for `nknotd` (macOS, Linux, Windows `arm64`/`amd64`) and `nknot-studio`.

---

## License

Apache-2.0
