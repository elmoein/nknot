package health

import (
	"context"
	"encoding/json"
	"fmt"
	"net"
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

const defaultTimeout = 3 * time.Second

// Probe checks whether a single Hub is reachable or properly bound.
func Probe(ctx context.Context, h store.HubRecord, running bool) Result {
	now := time.Now().UTC().Format(time.RFC3339)
	res := Result{
		HubID:     h.ID,
		CheckedAt: now,
	}

	probeCtx, cancel := context.WithTimeout(ctx, defaultTimeout)
	defer cancel()

	switch h.Type {
	case "vless", "vmess", "shadowsocks", "trojan", "ssh":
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
			res.Message = err.Error()
			return res
		}
		res.Status = "ok"
		res.LatencyMs = ms
		res.Message = fmt.Sprintf("TCP reachable (%d ms)", ms)
		return res

	case "wireguard":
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
		if strings.Contains(strings.ToUpper(cfg.PrivateKey), "REPLACE_") ||
			strings.Contains(strings.ToUpper(cfg.PeerPublicKey), "REPLACE_") {
			res.Status = "warn"
			res.Message = "Placeholder WireGuard keys"
			return res
		}
		host, port, err := net.SplitHostPort(strings.TrimSpace(cfg.Endpoint))
		if err != nil || port == "" {
			res.Status = "fail"
			res.Message = fmt.Sprintf("Invalid endpoint %q", cfg.Endpoint)
			return res
		}
		start := time.Now()
		ips, err := net.DefaultResolver.LookupHost(probeCtx, host)
		if err != nil || len(ips) == 0 {
			res.Status = "fail"
			res.Message = fmt.Sprintf("DNS lookup failed: %v", err)
			return res
		}
		d := net.Dialer{Timeout: defaultTimeout}
		conn, err := d.DialContext(probeCtx, "udp", net.JoinHostPort(ips[0], port))
		if err != nil {
			res.Status = "fail"
			res.Message = fmt.Sprintf("UDP dial failed: %v", err)
			return res
		}
		_ = conn.Close()
		ms := time.Since(start).Milliseconds()
		res.Status = "ok"
		res.LatencyMs = ms
		res.Message = fmt.Sprintf("Endpoint resolved (%d ms)", ms)
		return res

	case "socks5", "http":
		var cfg struct {
			Mode           string `json:"mode"`
			UpstreamServer string `json:"upstreamServer"`
			UpstreamPort   int    `json:"upstreamPort"`
		}
		_ = json.Unmarshal(h.Config, &cfg)
		if strings.TrimSpace(cfg.UpstreamServer) != "" {
			port := cfg.UpstreamPort
			if port < 1 || port > 65535 {
				if h.Type == "http" {
					port = 8080
				} else {
					port = 1080
				}
			}
			addr := net.JoinHostPort(strings.TrimSpace(cfg.UpstreamServer), strconv.Itoa(port))
			ms, err := tcpPing(probeCtx, addr)
			if err != nil {
				res.Status = "fail"
				res.Message = err.Error()
				return res
			}
			res.Status = "ok"
			res.LatencyMs = ms
			res.Message = fmt.Sprintf("Upstream reachable (%d ms)", ms)
			return res
		}
		if running && strings.TrimSpace(h.Listen) != "" {
			ms, err := tcpPing(probeCtx, localDialTarget(h.Listen))
			if err != nil {
				res.Status = "fail"
				res.Message = fmt.Sprintf("Listener not responding: %v", err)
				return res
			}
			res.Status = "ok"
			res.LatencyMs = ms
			res.Message = fmt.Sprintf("Listening on %s", h.Listen)
			return res
		}
		if strings.TrimSpace(h.Listen) != "" {
			res.Status = "warn"
			res.Message = "Engine stopped (start engine to bind)"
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
		res.Message = fmt.Sprintf("Target reachable (%d ms)", ms)
		return res

	case "direct":
		ms, err := tcpPing(probeCtx, "1.1.1.1:443")
		if err != nil {
			res.Status = "fail"
			res.Message = fmt.Sprintf("Direct egress failed: %v", err)
			return res
		}
		res.Status = "ok"
		res.LatencyMs = ms
		res.Message = fmt.Sprintf("Direct exit OK (%d ms)", ms)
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
