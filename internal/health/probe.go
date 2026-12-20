package health

import (
	"bufio"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"nknot/internal/store"
)

// Result represents the live reachability and health status of a single Hub.
type Result struct {
	HubID     string `json:"hubId"`
	Status    string `json:"status"` // "ok" | "fail" | "warn"
	LatencyMs int64  `json:"latencyMs"`
	Message   string `json:"message"`
	CheckedAt string `json:"checkedAt"`
}

const (
	defaultTimeout   = 3 * time.Second
	defaultProbeHost = "1.1.1.1"
	defaultProbePort = 443
)

// Probe checks whether a single Hub is genuinely reachable and passing traffic.
// It avoids false positives such as bare net.Dial("udp") or raw local TCP accepts.
func Probe(ctx context.Context, h store.HubRecord, running bool) Result {
	now := time.Now().UTC().Format(time.RFC3339)
	res := Result{
		HubID:     h.ID,
		CheckedAt: now,
	}

	probeCtx, cancel := context.WithTimeout(ctx, defaultTimeout)
	defer cancel()

	switch h.Type {
	case "vless", "vmess", "shadowsocks", "trojan":
		if running && strings.TrimSpace(h.Listen) != "" {
			target := localDialTarget(h.Listen)
			ms, err := socks5ConnectProbe(probeCtx, target, "", "", defaultProbeHost, defaultProbePort)
			if err != nil {
				res.Status = "fail"
				res.Message = fmt.Sprintf("%s via %s failed: %v", strings.ToUpper(h.Type), target, err)
				return res
			}
			res.Status = "ok"
			res.LatencyMs = ms
			res.Message = fmt.Sprintf("%s CONNECT %s:%d OK (%s)", strings.ToUpper(h.Type), defaultProbeHost, defaultProbePort, formatMs(ms))
			return res
		}
		var cfg struct {
			Server string `json:"server"`
			Port   int    `json:"port"`
		}
		_ = json.Unmarshal(h.Config, &cfg)
		if strings.TrimSpace(cfg.Server) == "" || cfg.Port < 1 || cfg.Port > 65535 {
			res.Status = "warn"
			res.Message = "Missing server or valid port"
			return res
		}
		addr := net.JoinHostPort(strings.TrimSpace(cfg.Server), strconv.Itoa(cfg.Port))
		ms, err := tcpPing(probeCtx, addr)
		if err != nil {
			res.Status = "fail"
			res.Message = fmt.Sprintf("TCP connect failed: %v", err)
			return res
		}
		res.Status = "warn"
		res.LatencyMs = ms
		res.Message = fmt.Sprintf("Server TCP reachable (%s). Start engine with sing-box and set a local access port to verify %s end-to-end.", formatMs(ms), strings.ToUpper(h.Type))
		return res

	case "ssh":
		var cfg struct {
			Server string `json:"server"`
			Port   int    `json:"port"`
		}
		_ = json.Unmarshal(h.Config, &cfg)
		if running && strings.TrimSpace(h.Listen) != "" {
			target := localDialTarget(h.Listen)
			ms, err := socks5ConnectProbe(probeCtx, target, "", "", defaultProbeHost, defaultProbePort)
			if err != nil {
				res.Status = "fail"
				res.Message = fmt.Sprintf("SSH access port %s failed: %v", target, err)
				return res
			}
			res.Status = "ok"
			res.LatencyMs = ms
			res.Message = fmt.Sprintf("SSH access port %s OK (%s)", target, formatMs(ms))
			return res
		}
		if strings.TrimSpace(cfg.Server) == "" || cfg.Port < 1 || cfg.Port > 65535 {
			res.Status = "warn"
			res.Message = "Missing SSH server or valid port"
			return res
		}
		addr := net.JoinHostPort(strings.TrimSpace(cfg.Server), strconv.Itoa(cfg.Port))
		ms, err := tcpPing(probeCtx, addr)
		if err != nil {
			res.Status = "fail"
			res.Message = fmt.Sprintf("SSH TCP failed: %v", err)
			return res
		}
		res.Status = "ok"
		res.LatencyMs = ms
		res.Message = fmt.Sprintf("SSH server reachable (%s)", formatMs(ms))
		return res

	case "wireguard":
		if running && strings.TrimSpace(h.Listen) != "" {
			target := localDialTarget(h.Listen)
			ms, err := socks5ConnectProbe(probeCtx, target, "", "", defaultProbeHost, defaultProbePort)
			if err != nil {
				res.Status = "fail"
				res.Message = fmt.Sprintf("WireGuard via %s failed: %v", target, err)
				return res
			}
			res.Status = "ok"
			res.LatencyMs = ms
			res.Message = fmt.Sprintf("WireGuard CONNECT %s:%d OK (%s)", defaultProbeHost, defaultProbePort, formatMs(ms))
			return res
		}
		var cfg struct {
			PrivateKey    string `json:"privateKey"`
			PeerPublicKey string `json:"peerPublicKey"`
			Endpoint      string `json:"endpoint"`
		}
		_ = json.Unmarshal(h.Config, &cfg)
		if strings.TrimSpace(cfg.Endpoint) == "" {
			res.Status = "warn"
			res.Message = "Missing WireGuard endpoint"
			return res
		}
		if err := validateWireGuardKey(cfg.PrivateKey, "PrivateKey"); err != nil {
			res.Status = "fail"
			res.Message = err.Error()
			return res
		}
		if err := validateWireGuardKey(cfg.PeerPublicKey, "Peer PublicKey"); err != nil {
			res.Status = "fail"
			res.Message = err.Error()
			return res
		}
		host, port, err := net.SplitHostPort(strings.TrimSpace(cfg.Endpoint))
		if err != nil || port == "" {
			res.Status = "fail"
			res.Message = fmt.Sprintf("Invalid WireGuard endpoint %q", cfg.Endpoint)
			return res
		}
		start := time.Now()
		ips, err := net.DefaultResolver.LookupHost(probeCtx, host)
		if err != nil || len(ips) == 0 {
			res.Status = "fail"
			res.Message = fmt.Sprintf("DNS lookup failed for %q: %v", host, err)
			return res
		}
		ms := time.Since(start).Milliseconds()
		res.Status = "warn"
		res.LatencyMs = ms
		res.Message = fmt.Sprintf("Keys valid & DNS resolved (%s -> %s). Start engine with sing-box and set a local access port to verify WireGuard tunnel traffic.", ips[0], formatMs(ms))
		return res

	case "socks5":
		var cfg struct {
			Mode           string `json:"mode"`
			UpstreamServer string `json:"upstreamServer"`
			UpstreamPort   int    `json:"upstreamPort"`
			Username       string `json:"username"`
			Password       string `json:"password"`
		}
		_ = json.Unmarshal(h.Config, &cfg)

		// Outbound upstream SOCKS5 proxy check with real SOCKS5 handshake
		if cfg.Mode != "inbound" && strings.TrimSpace(cfg.UpstreamServer) != "" {
			port := cfg.UpstreamPort
			if port < 1 || port > 65535 {
				port = 1080
			}
			addr := net.JoinHostPort(strings.TrimSpace(cfg.UpstreamServer), strconv.Itoa(port))
			ms, err := socks5ConnectProbe(probeCtx, addr, cfg.Username, cfg.Password, defaultProbeHost, defaultProbePort)
			if err != nil {
				res.Status = "fail"
				res.Message = fmt.Sprintf("SOCKS5 upstream failed: %v", err)
				return res
			}
			res.Status = "ok"
			res.LatencyMs = ms
			res.Message = fmt.Sprintf("SOCKS5 upstream OK (%s)", formatMs(ms))
			return res
		}

		// Local inbound SOCKS5 listener check with real SOCKS5 handshake + CONNECT
		if strings.TrimSpace(h.Listen) != "" {
			if !running {
				res.Status = "warn"
				res.Message = "Engine stopped (start engine to bind & test listener)"
				return res
			}
			target := localDialTarget(h.Listen)
			ms, err := socks5ConnectProbe(probeCtx, target, cfg.Username, cfg.Password, defaultProbeHost, defaultProbePort)
			if err != nil {
				res.Status = "fail"
				res.Message = fmt.Sprintf("SOCKS5 end-to-end failed via %s: %v", target, err)
				return res
			}
			res.Status = "ok"
			res.LatencyMs = ms
			res.Message = fmt.Sprintf("SOCKS5 CONNECT %s:%d succeeded (%s)", defaultProbeHost, defaultProbePort, formatMs(ms))
			return res
		}

		res.Status = "warn"
		res.Message = "No listener or upstream configured"
		return res

	case "http":
		var cfg struct {
			Mode           string `json:"mode"`
			UpstreamServer string `json:"upstreamServer"`
			UpstreamPort   int    `json:"upstreamPort"`
			Username       string `json:"username"`
			Password       string `json:"password"`
		}
		_ = json.Unmarshal(h.Config, &cfg)

		if cfg.Mode != "inbound" && strings.TrimSpace(cfg.UpstreamServer) != "" {
			port := cfg.UpstreamPort
			if port < 1 || port > 65535 {
				port = 8080
			}
			addr := net.JoinHostPort(strings.TrimSpace(cfg.UpstreamServer), strconv.Itoa(port))
			ms, err := httpConnectProbe(probeCtx, addr, cfg.Username, cfg.Password, defaultProbeHost, defaultProbePort)
			if err != nil {
				res.Status = "fail"
				res.Message = fmt.Sprintf("HTTP upstream failed: %v", err)
				return res
			}
			res.Status = "ok"
			res.LatencyMs = ms
			res.Message = fmt.Sprintf("HTTP upstream CONNECT OK (%s)", formatMs(ms))
			return res
		}

		if strings.TrimSpace(h.Listen) != "" {
			if !running {
				res.Status = "warn"
				res.Message = "Engine stopped (start engine to bind & test listener)"
				return res
			}
			target := localDialTarget(h.Listen)
			ms, err := httpConnectProbe(probeCtx, target, cfg.Username, cfg.Password, defaultProbeHost, defaultProbePort)
			if err != nil {
				res.Status = "fail"
				res.Message = fmt.Sprintf("HTTP CONNECT failed via %s: %v", target, err)
				return res
			}
			res.Status = "ok"
			res.LatencyMs = ms
			res.Message = fmt.Sprintf("HTTP CONNECT %s:%d succeeded (%s)", defaultProbeHost, defaultProbePort, formatMs(ms))
			return res
		}

		res.Status = "warn"
		res.Message = "No listener or upstream configured"
		return res

	case "forwarder":
		var cfg struct {
			TargetAddress string `json:"targetAddress"`
		}
		_ = json.Unmarshal(h.Config, &cfg)
		if strings.TrimSpace(cfg.TargetAddress) == "" {
			res.Status = "warn"
			res.Message = "Missing forward target"
			return res
		}
		ms, err := tcpPing(probeCtx, strings.TrimSpace(cfg.TargetAddress))
		if err != nil {
			res.Status = "fail"
			res.Message = err.Error()
			return res
		}
		res.Status = "ok"
		res.LatencyMs = ms
		res.Message = fmt.Sprintf("Target reachable (%s)", formatMs(ms))
		return res

	case "direct":
		if running && strings.TrimSpace(h.Listen) != "" {
			target := localDialTarget(h.Listen)
			ms, err := socks5ConnectProbe(probeCtx, target, "", "", defaultProbeHost, defaultProbePort)
			if err != nil {
				res.Status = "fail"
				res.Message = fmt.Sprintf("Direct access port %s failed: %v", target, err)
				return res
			}
			res.Status = "ok"
			res.LatencyMs = ms
			res.Message = fmt.Sprintf("Direct access port %s OK (%s)", target, formatMs(ms))
			return res
		}
		ms, err := tcpPing(probeCtx, net.JoinHostPort(defaultProbeHost, strconv.Itoa(defaultProbePort)))
		if err != nil {
			res.Status = "fail"
			res.Message = fmt.Sprintf("Direct egress failed: %v", err)
			return res
		}
		res.Status = "ok"
		res.LatencyMs = ms
		res.Message = fmt.Sprintf("Direct exit OK (%s)", formatMs(ms))
		return res

	case "router":
		var cfg struct {
			DefaultTarget string `json:"defaultTarget"`
			Rules         []struct {
				Target string `json:"target"`
			} `json:"rules"`
		}
		_ = json.Unmarshal(h.Config, &cfg)
		hasTarget := strings.TrimSpace(cfg.DefaultTarget) != ""
		if !hasTarget {
			for _, r := range cfg.Rules {
				if strings.TrimSpace(r.Target) != "" {
					hasTarget = true
					break
				}
			}
		}
		if !hasTarget {
			res.Status = "warn"
			res.Message = "No route targets configured"
			return res
		}
		res.Status = "ok"
		res.Message = "Routing rules configured"
		return res

	default:
		res.Status = "warn"
		res.Message = fmt.Sprintf("No probe available for %s", h.Type)
		return res
	}
}

// ProbeAll runs health probes across all hubs concurrently.
func ProbeAll(ctx context.Context, hubs []store.HubRecord, runningIDs map[string]bool) []Result {
	results := make([]Result, len(hubs))
	var wg sync.WaitGroup
	wg.Add(len(hubs))
	for i, h := range hubs {
		i, h := i, h
		go func() {
			defer wg.Done()
			results[i] = Probe(ctx, h, runningIDs[h.ID])
		}()
	}
	wg.Wait()
	return results
}

func validateWireGuardKey(key, label string) error {
	trimmed := strings.TrimSpace(key)
	if trimmed == "" {
		return fmt.Errorf("missing WireGuard %s", label)
	}
	if strings.Contains(strings.ToUpper(trimmed), "REPLACE_") {
		return fmt.Errorf("placeholder WireGuard %s", label)
	}
	decoded, err := base64.StdEncoding.DecodeString(trimmed)
	if err != nil || len(decoded) != 32 {
		return fmt.Errorf("invalid WireGuard %s (expected 32-byte Base64 key)", label)
	}
	return nil
}

func tcpPing(ctx context.Context, address string) (int64, error) {
	d := net.Dialer{Timeout: defaultTimeout}
	start := time.Now()
	conn, err := d.DialContext(ctx, "tcp", address)
	if err != nil {
		return 0, err
	}
	_ = conn.Close()
	return time.Since(start).Milliseconds(), nil
}

// socks5ConnectProbe executes a real SOCKS5 greeting, optional auth, and CONNECT request.
func socks5ConnectProbe(ctx context.Context, proxyAddr, username, password, targetHost string, targetPort int) (int64, error) {
	d := net.Dialer{Timeout: defaultTimeout}
	start := time.Now()
	conn, err := d.DialContext(ctx, "tcp", proxyAddr)
	if err != nil {
		return 0, err
	}
	defer func() { _ = conn.Close() }()

	if dl, ok := ctx.Deadline(); ok {
		_ = conn.SetDeadline(dl)
	}

	// Send greeting
	if username != "" {
		if _, err := conn.Write([]byte{0x05, 0x02, 0x00, 0x02}); err != nil {
			return 0, err
		}
	} else {
		if _, err := conn.Write([]byte{0x05, 0x01, 0x00}); err != nil {
			return 0, err
		}
	}

	resp := make([]byte, 2)
	if _, err := io.ReadFull(conn, resp); err != nil {
		return 0, fmt.Errorf("greeting failed: %w", err)
	}
	if resp[0] != 0x05 {
		return 0, fmt.Errorf("invalid SOCKS version %d", resp[0])
	}
	if resp[1] == 0x02 {
		authReq := make([]byte, 0, 3+len(username)+len(password))
		authReq = append(authReq, 0x01, byte(len(username)))
		authReq = append(authReq, []byte(username)...)
		authReq = append(authReq, byte(len(password)))
		authReq = append(authReq, []byte(password)...)
		if _, err := conn.Write(authReq); err != nil {
			return 0, err
		}
		authResp := make([]byte, 2)
		if _, err := io.ReadFull(conn, authResp); err != nil {
			return 0, fmt.Errorf("auth failed: %w", err)
		}
		if authResp[1] != 0x00 {
			return 0, errors.New("SOCKS5 authentication rejected")
		}
	} else if resp[1] != 0x00 {
		return 0, fmt.Errorf("unsupported SOCKS5 auth method %d", resp[1])
	}

	// Send CONNECT targetHost:targetPort
	ip := net.ParseIP(targetHost).To4()
	req := make([]byte, 0, 10+len(targetHost))
	if ip != nil {
		req = append(req, 0x05, 0x01, 0x00, 0x01)
		req = append(req, ip...)
	} else {
		req = append(req, 0x05, 0x01, 0x00, 0x03, byte(len(targetHost)))
		req = append(req, []byte(targetHost)...)
	}
	req = append(req, byte(targetPort>>8), byte(targetPort&0xff))
	if _, err := conn.Write(req); err != nil {
		return 0, err
	}

	reply := make([]byte, 4)
	if _, err := io.ReadFull(conn, reply); err != nil {
		return 0, fmt.Errorf("CONNECT reply failed: %w", err)
	}
	if reply[1] != 0x00 {
		return 0, fmt.Errorf("SOCKS5 CONNECT rejected (code 0x%02x)", reply[1])
	}
	return time.Since(start).Milliseconds(), nil
}

// httpConnectProbe sends a real HTTP CONNECT request and verifies a 200 status.
func httpConnectProbe(ctx context.Context, proxyAddr, username, password, targetHost string, targetPort int) (int64, error) {
	d := net.Dialer{Timeout: defaultTimeout}
	start := time.Now()
	conn, err := d.DialContext(ctx, "tcp", proxyAddr)
	if err != nil {
		return 0, err
	}
	defer func() { _ = conn.Close() }()

	if dl, ok := ctx.Deadline(); ok {
		_ = conn.SetDeadline(dl)
	}

	target := net.JoinHostPort(targetHost, strconv.Itoa(targetPort))
	var b strings.Builder
	fmt.Fprintf(&b, "CONNECT %s HTTP/1.1\r\nHost: %s\r\n", target, target)
	if username != "" {
		token := base64.StdEncoding.EncodeToString([]byte(username + ":" + password))
		fmt.Fprintf(&b, "Proxy-Authorization: Basic %s\r\n", token)
	}
	b.WriteString("\r\n")

	if _, err := conn.Write([]byte(b.String())); err != nil {
		return 0, err
	}
	resp, err := http.ReadResponse(bufio.NewReader(conn), &http.Request{Method: http.MethodConnect})
	if err != nil {
		return 0, fmt.Errorf("HTTP CONNECT failed: %w", err)
	}
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return 0, fmt.Errorf("HTTP proxy returned %s", resp.Status)
	}
	return time.Since(start).Milliseconds(), nil
}

func formatMs(ms int64) string {
	if ms <= 0 {
		return "<1 ms"
	}
	return fmt.Sprintf("%d ms", ms)
}

func localDialTarget(listen string) string {
	host, port, err := net.SplitHostPort(strings.TrimSpace(listen))
	if err != nil {
		return listen
	}
	if host == "" || host == "0.0.0.0" {
		host = "127.0.0.1"
	} else if host == "::" {
		host = "::1"
	}
	return net.JoinHostPort(host, port)
}
