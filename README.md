# Nknot

**Nknot** is a visual, Hub-based proxy topology studio and cross-platform Go daemon (`nknotd`) builder. Instead of maintaining rigid, isolated VPN profiles, Nknot models every protocol as an independent, composable node called a **Hub** that can be chained in memory without mutating host routing tables, DNS settings, or kernel interfaces.

---

## Project Perspective

Traditional proxy and VPN clients lock users into monolithic profiles that fight over OS-level routes and require extra local port hops to stack protocols. Nknot approaches the problem as a **directed acyclic graph (DAG)** of pure userspace Hubs:

- **One Interface, Any Protocol:** Every Hub implements the same Go `Hub` interface (`Start`, `Stop`, `Dial`, `AttachNext`). Chaining `SOCKS5 -> WireGuard -> VLESS -> Direct` happens in memory through `nextHub.Dial()` with zero extra loopback hops.
- **Independent Intermediate Listeners:** Any intermediate Hub in a chain can expose its own listening address (for example, `127.0.0.1:1081` on a WireGuard Hub inside `A -> B -> C`). Local or LAN clients can enter directly at Hub B and exit through Hub C without disrupting Hub A.
- **Zero Host Side Effects:** All core Hubs operate strictly in userspace — no `iptables` rules, no `ip route` changes, and no `/etc/resolv.conf` edits.
- **Cross-Platform From Day One:** The Go core avoids OS-specific dependencies so the exact same engine compiles natively for **macOS** (`darwin/arm64` Apple Silicon and `darwin/amd64`) first, then **Linux** (`amd64`/`arm64`), **Windows** (`amd64`/`arm64`), and future **Android** builds via `gomobile`.
- **Local-First Persistence:** Topologies are stored directly on your hard drive as portable **`.nknot`** JSON files (with optional YAML export). No cloud account or remote database is required.

```text
  LAN / Local Clients                  Intermediate Entry
  (0.0.0.0:1080)                       (127.0.0.1:1081)
         │                                     │
         ▼                                     ▼
  ┌──────────────┐   in-memory net.Conn ┌──────────────┐
  │  SOCKS5 Hub  │─────────────────────▶│ WireGuard Hub│
  └──────────────┘                      └──────┬───────┘
                                               │ nextHub.Dial()
                                               ▼
                                        ┌──────────────┐
                                        │  VLESS Hub   │
                                        └──────┬───────┘
                                               │
                                               ▼
                                        ┌──────────────┐
                                        │  Direct Exit │──▶ Host Network
                                        └──────────────┘
```

---

## Supported Hub Protocols

| Category | Hub Types | Capabilities |
| :--- | :--- | :--- |
| **Primary Protocols** | `VLESS`, `VMess`, `Shadowsocks`, `Trojan`, `WireGuard`, `SOCKS5`, `HTTP` | Reality / TLS / WS / gRPC / xHTTP transports, AEAD & Shadowsocks 2022 ciphers, userspace WireGuard + gVisor netstack, optional auth, and inbound/outbound modes |
| **Routing & Egress** | `Router`, `Forwarder`, `SSH`, `Direct` | Domain suffix/keyword and CIDR split routing, TCP/UDP port forwarding, pure-Go SSH channel tunneling, and host `net.Dialer` exit |

---

## How to Use Nknot Studio

### 1. Run the Studio Locally

Requires **Node.js 20+**.

```bash
npm install
npm run dev
```

The development server runs at `http://localhost:3000`.

Useful scripts:

```bash
npm run lint     # Type-check with TypeScript (tsc --noEmit)
npm run build    # Build production bundle to dist/
npm run preview  # Preview the production build locally
```

### 2. Design a Hub Topology

1. **Add Hubs:** Drag protocols from the left **Hub Palette** onto the dot-grid canvas (or click any protocol to add it).
2. **Chain Hubs:** Drag from a node's right outbound port handle to another node's left inbound port handle. Router Hubs automatically attach the first wire as their default target and subsequent wires as routing rules.
3. **Configure Nodes & Intermediate Ports:** Select any Hub to open the right-side **Inspector** and set its ID, optional inbound listener (e.g., `0.0.0.0:1080` or `127.0.0.1:1081`), outbound target, and protocol settings.
4. **Switch Templates:** Open **Templates** in the canvas toolbar to load ready-made topologies (Multi-Hop WireGuard + VLESS, Split Router, SOCKS5 -> Forwarder -> Direct, or HTTP -> VMess -> SSH).
5. **Trace Routes:** Click **Trace** on any Hub with an inbound listener to highlight the exact hop-by-hop chain from entry to exit.
6. **Theme Preference:** Nknot automatically matches your OS light/dark setting and provides a **System / Light / Dark** switch in the canvas toolbar.

### 3. Validate Your Graph

Open the **Validation** tab to inspect live diagnostics powered by depth-first search (DFS):

- Circular dependency detection (rejects loops such as `A -> B -> A`)
- Duplicate Hub IDs and invalid or conflicting listener ports
- Missing target references and unreachable Hubs
- Full inbound listener table showing each resolved chain

### 4. Save & Open `.nknot` Files

- Click **Save .nknot** (or press `Ctrl/Cmd+S`) to write your topology as a `.nknot` JSON file directly to disk using the File System Access API (with automatic download fallback in browsers that restrict direct file writes).
- Click **Open .nknot** to load an existing topology file from your hard drive.
- Use the **Config** tab to edit raw `.nknot` JSON directly, apply changes back to the canvas, adjust control API settings, pick your primary build target, or export a declarative **YAML** projection.
- In-progress edits are automatically mirrored to browser storage so refreshing never loses unsaved work.

### 5. Export & Build the Go Daemon (`nknotd`)

Open the **Go Daemon** tab to browse and copy every generated file, or click **Export Bundle** in the top bar to download `nknot-daemon-<name>.zip`.

The exported project includes:

- Core `Hub` interface, `HubManager` (with non-disruptive hot reload), atomic byte counters, and bidirectional stream piping
- Declarative `.nknot` JSON loader and DFS cycle validator
- Cross-platform REST control API (`/health`, `/topology`, `/stats`, `/reload`)
- Pure-Go protocol hubs (`direct`, `socks5`, `http`, `forwarder`, `router`, `ssh`, `wireguard`, and `proxycore` adapters for `vless`, `vmess`, `shadowsocks`, `trojan`)
- `mobile/` package structured for Android `gomobile bind`
- Unit and integration tests (`go test -race -v ./...`)
- Pre-configured GitHub Actions workflows for automated Go testing and multi-platform releases
- Active `configs/topology.nknot` and `configs/example.yaml` matching your canvas

Build natively on **macOS** first:

```bash
unzip nknot-daemon-*.zip
cd nknot
go mod tidy
make test
make build-darwin-arm64    # Apple Silicon (or make build-darwin-amd64 for Intel)
./dist/nknotd-darwin-arm64 -config configs/topology.nknot
```

Additional cross-compile targets in the exported `Makefile`:

```bash
make build-darwin          # macOS arm64 & amd64
make build-linux           # Linux amd64 & arm64
make build-windows         # Windows amd64 & arm64
make build-android-aar     # Android AAR via gomobile
```

---

## GitHub Actions (Test & Release)

This repository includes two workflows under `.github/workflows/`:

- **CI (`.github/workflows/ci.yml`):** Runs on every push and pull request to `main` (and via manual dispatch). Installs dependencies, executes TypeScript linting (`npm run lint`), builds the production bundle (`npm run build`), and verifies the compiled output.
- **Release (`.github/workflows/release.yml`):** Triggers when a semantic version tag matching `v*` (for example, `v0.1.0`) is pushed. Runs checks and production build, packages the compiled web studio into `nknot-studio-<tag>.tar.gz` alongside its SHA-256 checksum, and publishes a GitHub Release with autogenerated release notes.

To cut a new release:

```bash
git tag v0.1.0
git push origin v0.1.0
```

> **Note:** Exported `nknotd` Go bundles also include their own ready-to-use `.github/workflows/test.yml` (Go vet, race tests, and cross-compilation check) and `.github/workflows/release.yml` (matrix binary archives with SHA-256 checksums for macOS, Linux, and Windows).

---

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Ctrl/Cmd + S` | Save topology to local `.nknot` file |
| `Ctrl/Cmd + Z` | Undo last canvas or inspector change |
| `Ctrl/Cmd + Shift + Z` | Redo |
| `Delete` / `Backspace` | Remove selected Hub or edge |
| `Ctrl/Cmd + Scroll` | Zoom canvas in or out |

---

## License

Apache-2.0
