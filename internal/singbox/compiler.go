package singbox

import (
	"encoding/json"
	"fmt"
	"net"
	"strconv"
	"strings"

	"nknot/internal/config"
)

// Config represents a minimal, standards-compliant sing-box configuration
// generated from Nknot's layered Hub graph.
type Config struct {
	Log       map[string]any   `json:"log"`
	Inbounds  []map[string]any `json:"inbounds,omitempty"`
	Endpoints []map[string]any `json:"endpoints,omitempty"`
	Outbounds []map[string]any `json:"outbounds"`
	Route     map[string]any   `json:"route"`
}

// RequiresSingBox reports whether any Hub in cfg relies on protocols provided
// by the managed sing-box core.
func RequiresSingBox(cfg *config.Config) bool {
	if cfg == nil {
		return false
	}
	for _, h := range cfg.Hubs {
		switch h.Type {
		case "wireguard", "vless", "vmess", "shadowsocks", "trojan":
			return true
		}
	}
	return false
}

// Compile translates a validated Nknot topology into a layered sing-box JSON config.
// On Nknot's canvas, A -> B (A.Next == B) means A provides the connection for B,
// so B's sing-box outbound sets "detour": "A".
func Compile(cfg *config.Config) (*Config, error) {
	if cfg == nil {
		return nil, fmt.Errorf("config is nil")
	}

	// Build reverse map: consumerID -> providerID (previous layer).
	hubMap := make(map[string]config.HubSpec, len(cfg.Hubs))
	prevLayer := make(map[string]string, len(cfg.Hubs))
	for _, h := range cfg.Hubs {
		hubMap[h.ID] = h
	}
	for _, h := range cfg.Hubs {
		if h.Type == "router" || h.Next == "" {
			continue
		}
		target, ok := hubMap[h.Next]
		if !ok || target.Type == "router" || h.Next == h.ID {
			continue
		}
		prevLayer[h.Next] = h.ID
	}

	inbounds := make([]map[string]any, 0)
	endpoints := make([]map[string]any, 0)
	outbounds := make([]map[string]any, 0, len(cfg.Hubs)+1)
	rules := make([]map[string]any, 0)

	// Map each Hub ID to the outbound or endpoint tag that represents its exact layer access.
	layerOutbound := make(map[string]string, len(cfg.Hubs))

	// First pass: emit endpoints/outbounds for every non-router Hub.
	for _, h := range cfg.Hubs {
		if h.Type == "router" {
			continue
		}
		detour := prevLayer[h.ID]

		// Inbound-only SOCKS5/HTTP nodes do not need their own outbound hop;
		// their local listener routes directly to the previous layer.
		if (h.Type == "socks5" || h.Type == "http") && isInboundOnly(h.Config) {
			if detour != "" {
				layerOutbound[h.ID] = detour
			} else {
				layerOutbound[h.ID] = "nknot-direct"
			}
			continue
		}

		// sing-box 1.11+ configures WireGuard under top-level "endpoints"
		// (the legacy wireguard outbound was removed in 1.13+).
		if h.Type == "wireguard" {
			ep, err := buildWireGuardEndpoint(h, detour)
			if err != nil {
				return nil, fmt.Errorf("hub %q (%s): %w", h.ID, h.Type, err)
			}
			endpoints = append(endpoints, ep)
			layerOutbound[h.ID] = h.ID
			continue
		}

		ob, err := buildOutbound(h, detour)
		if err != nil {
			return nil, fmt.Errorf("hub %q (%s): %w", h.ID, h.Type, err)
		}
		outbounds = append(outbounds, ob)
		layerOutbound[h.ID] = h.ID
	}

	// Ensure a clean direct fallback outbound exists for inbound-only nodes or unmatched routes.
	outbounds = append(outbounds, map[string]any{
		"type": "direct",
		"tag":  "nknot-direct",
	})

	// Second pass: add router rules and per-layer local access ports (mixed SOCKS5+HTTP).
	for _, h := range cfg.Hubs {
		if h.Type == "router" {
			routerRules := buildRouterRules(h, layerOutbound)
			rules = append(rules, routerRules...)
			continue
		}
		if strings.TrimSpace(h.Listen) == "" {
			continue
		}
		host, portStr, err := net.SplitHostPort(strings.TrimSpace(h.Listen))
		if err != nil {
			return nil, fmt.Errorf("hub %q invalid listen address %q: %w", h.ID, h.Listen, err)
		}
		port, err := strconv.Atoi(portStr)
		if err != nil || port < 0 || port > 65535 {
			return nil, fmt.Errorf("hub %q invalid listen port %q", h.ID, portStr)
		}
		if host == "" {
			host = "127.0.0.1"
		}

		inTag := "in-" + h.ID
		inbound := map[string]any{
			"type":        "mixed",
			"tag":         inTag,
			"listen":      host,
			"listen_port": port,
		}
		if users := buildInboundUsers(h); len(users) > 0 {
			inbound["users"] = users
		}
		inbounds = append(inbounds, inbound)

		target := layerOutbound[h.ID]
		if target == "" {
			target = "nknot-direct"
		}
		rules = append(rules, map[string]any{
			"inbound":  []string{inTag},
			"outbound": target,
		})
	}

	finalOutbound := "nknot-direct"
	if len(cfg.Hubs) > 0 {
		// Default to the last non-router layer's outbound if available.
		for i := len(cfg.Hubs) - 1; i >= 0; i-- {
			if tag, ok := layerOutbound[cfg.Hubs[i].ID]; ok && tag != "" {
				finalOutbound = tag
				break
			}
		}
	}

	return &Config{
		Log: map[string]any{
			"level":     "warn",
			"timestamp": true,
		},
		Inbounds:  inbounds,
		Endpoints: endpoints,
		Outbounds: outbounds,
		Route: map[string]any{
			"rules": rules,
			"final": finalOutbound,
		},
	}, nil
}

// CompileJSON returns pretty-printed sing-box JSON bytes.
func CompileJSON(cfg *config.Config) ([]byte, error) {
	sb, err := Compile(cfg)
	if err != nil {
		return nil, err
	}
	return json.MarshalIndent(sb, "", "  ")
}

func isInboundOnly(raw json.RawMessage) bool {
	var c struct {
		Mode           string `json:"mode"`
		UpstreamServer string `json:"upstreamServer"`
	}
	_ = json.Unmarshal(raw, &c)
	return c.Mode == "inbound" || strings.TrimSpace(c.UpstreamServer) == ""
}

func buildInboundUsers(h config.HubSpec) []map[string]string {
	if h.Type != "socks5" && h.Type != "http" {
		return nil
	}
	var c struct {
		Username string `json:"username"`
		Password string `json:"password"`
	}
	_ = json.Unmarshal(h.Config, &c)
	if strings.TrimSpace(c.Username) == "" {
		return nil
	}
	return []map[string]string{
		{"username": c.Username, "password": c.Password},
	}
}

func buildOutbound(h config.HubSpec, detour string) (map[string]any, error) {
	ob := map[string]any{
		"tag": h.ID,
	}
	if detour != "" {
		ob["detour"] = detour
	}

	switch h.Type {
	case "direct":
		ob["type"] = "direct"
		return ob, nil

	case "forwarder":
		var c struct {
			TargetAddress string `json:"targetAddress"`
		}
		_ = json.Unmarshal(h.Config, &c)
		ob["type"] = "direct"
		if host, portStr, err := net.SplitHostPort(strings.TrimSpace(c.TargetAddress)); err == nil {
			if port, err := strconv.Atoi(portStr); err == nil && port > 0 {
				ob["override_address"] = host
				ob["override_port"] = port
			}
		}
		return ob, nil

	case "socks5":
		var c struct {
			UpstreamServer string `json:"upstreamServer"`
			UpstreamPort   int    `json:"upstreamPort"`
			Username       string `json:"username"`
			Password       string `json:"password"`
		}
		_ = json.Unmarshal(h.Config, &c)
		port := c.UpstreamPort
		if port < 1 || port > 65535 {
			port = 1080
		}
		ob["type"] = "socks"
		ob["server"] = strings.TrimSpace(c.UpstreamServer)
		ob["server_port"] = port
		ob["version"] = "5"
		if c.Username != "" {
			ob["username"] = c.Username
			ob["password"] = c.Password
		}
		return ob, nil

	case "http":
		var c struct {
			UpstreamServer string `json:"upstreamServer"`
			UpstreamPort   int    `json:"upstreamPort"`
			Username       string `json:"username"`
			Password       string `json:"password"`
			UseTLS         bool   `json:"useTls"`
		}
		_ = json.Unmarshal(h.Config, &c)
		port := c.UpstreamPort
		if port < 1 || port > 65535 {
			port = 8080
		}
		ob["type"] = "http"
		ob["server"] = strings.TrimSpace(c.UpstreamServer)
		ob["server_port"] = port
		if c.Username != "" {
			ob["username"] = c.Username
			ob["password"] = c.Password
		}
		if c.UseTLS {
			ob["tls"] = map[string]any{"enabled": true}
		}
		return ob, nil

	case "ssh":
		var c struct {
			Server         string `json:"server"`
			Port           int    `json:"port"`
			Username       string `json:"username"`
			AuthMethod     string `json:"authMethod"`
			Password       string `json:"password"`
			PrivateKeyPath string `json:"privateKeyPath"`
		}
		_ = json.Unmarshal(h.Config, &c)
		port := c.Port
		if port < 1 || port > 65535 {
			port = 22
		}
		ob["type"] = "ssh"
		ob["server"] = strings.TrimSpace(c.Server)
		ob["server_port"] = port
		ob["user"] = c.Username
		if c.AuthMethod == "password" && c.Password != "" {
			ob["password"] = c.Password
		} else if c.PrivateKeyPath != "" {
			ob["private_key_path"] = c.PrivateKeyPath
		}
		return ob, nil

	case "vless":
		var c struct {
			Server      string `json:"server"`
			Port        int    `json:"port"`
			UUID        string `json:"uuid"`
			Flow        string `json:"flow"`
			Security    string `json:"security"`
			Transport   string `json:"transport"`
			SNI         string `json:"sni"`
			PublicKey   string `json:"publicKey"`
			ShortID     string `json:"shortId"`
			Fingerprint string `json:"fingerprint"`
			Path        string `json:"path"`
			ServiceName string `json:"serviceName"`
		}
		_ = json.Unmarshal(h.Config, &c)
		port := c.Port
		if port < 1 || port > 65535 {
			port = 443
		}
		ob["type"] = "vless"
		ob["server"] = strings.TrimSpace(c.Server)
		ob["server_port"] = port
		ob["uuid"] = strings.TrimSpace(c.UUID)
		if c.Flow != "" {
			ob["flow"] = c.Flow
		}
		if c.Security == "tls" || c.Security == "reality" {
			tls := map[string]any{
				"enabled":     true,
				"server_name": firstNonEmpty(c.SNI, c.Server),
			}
			fp := firstNonEmpty(c.Fingerprint, "chrome")
			tls["utls"] = map[string]any{
				"enabled":     true,
				"fingerprint": fp,
			}
			if c.Security == "reality" {
				tls["reality"] = map[string]any{
					"enabled":    true,
					"public_key": strings.TrimSpace(c.PublicKey),
					"short_id":   strings.TrimSpace(c.ShortID),
				}
			}
			ob["tls"] = tls
		}
		if tr := buildTransport(c.Transport, c.Path, c.ServiceName, c.SNI); tr != nil {
			ob["transport"] = tr
		}
		return ob, nil

	case "vmess":
		var c struct {
			Server      string `json:"server"`
			Port        int    `json:"port"`
			UUID        string `json:"uuid"`
			AlterID     int    `json:"alterId"`
			Cipher      string `json:"cipher"`
			Security    string `json:"security"`
			Transport   string `json:"transport"`
			SNI         string `json:"sni"`
			Path        string `json:"path"`
			ServiceName string `json:"serviceName"`
		}
		_ = json.Unmarshal(h.Config, &c)
		port := c.Port
		if port < 1 || port > 65535 {
			port = 443
		}
		ob["type"] = "vmess"
		ob["server"] = strings.TrimSpace(c.Server)
		ob["server_port"] = port
		ob["uuid"] = strings.TrimSpace(c.UUID)
		ob["alter_id"] = c.AlterID
		ob["security"] = firstNonEmpty(c.Cipher, "auto")
		if c.Security == "tls" {
			ob["tls"] = map[string]any{
				"enabled":     true,
				"server_name": firstNonEmpty(c.SNI, c.Server),
			}
		}
		if tr := buildTransport(c.Transport, c.Path, c.ServiceName, c.SNI); tr != nil {
			ob["transport"] = tr
		}
		return ob, nil

	case "shadowsocks":
		var c struct {
			Server   string `json:"server"`
			Port     int    `json:"port"`
			Method   string `json:"method"`
			Password string `json:"password"`
		}
		_ = json.Unmarshal(h.Config, &c)
		port := c.Port
		if port < 1 || port > 65535 {
			port = 8388
		}
		ob["type"] = "shadowsocks"
		ob["server"] = strings.TrimSpace(c.Server)
		ob["server_port"] = port
		ob["method"] = firstNonEmpty(c.Method, "2022-blake3-aes-128-gcm")
		ob["password"] = c.Password
		return ob, nil

	case "trojan":
		var c struct {
			Server         string `json:"server"`
			Port           int    `json:"port"`
			Password       string `json:"password"`
			SNI            string `json:"sni"`
			ALPN           string `json:"alpn"`
			Transport      string `json:"transport"`
			Path           string `json:"path"`
			SkipCertVerify bool   `json:"skipCertVerify"`
		}
		_ = json.Unmarshal(h.Config, &c)
		port := c.Port
		if port < 1 || port > 65535 {
			port = 443
		}
		tls := map[string]any{
			"enabled":     true,
			"server_name": firstNonEmpty(c.SNI, c.Server),
			"insecure":    c.SkipCertVerify,
		}
		if alpn := splitCSV(c.ALPN); len(alpn) > 0 {
			tls["alpn"] = alpn
		}
		ob["type"] = "trojan"
		ob["server"] = strings.TrimSpace(c.Server)
		ob["server_port"] = port
		ob["password"] = c.Password
		ob["tls"] = tls
		if tr := buildTransport(c.Transport, c.Path, "", c.SNI); tr != nil {
			ob["transport"] = tr
		}
		return ob, nil

	default:
		return nil, fmt.Errorf("unsupported hub type %q", h.Type)
	}
}

func buildWireGuardEndpoint(h config.HubSpec, detour string) (map[string]any, error) {
	var c struct {
		PrivateKey          string `json:"privateKey"`
		Address             string `json:"address"`
		MTU                 int    `json:"mtu"`
		PeerPublicKey       string `json:"peerPublicKey"`
		PresharedKey        string `json:"presharedKey"`
		Endpoint            string `json:"endpoint"`
		AllowedIPs          string `json:"allowedIps"`
		PersistentKeepalive int    `json:"persistentKeepalive"`
	}
	_ = json.Unmarshal(h.Config, &c)

	host, portStr, err := net.SplitHostPort(strings.TrimSpace(c.Endpoint))
	if err != nil {
		return nil, fmt.Errorf("invalid WireGuard endpoint %q", c.Endpoint)
	}
	port, err := strconv.Atoi(portStr)
	if err != nil || port < 1 || port > 65535 {
		return nil, fmt.Errorf("invalid WireGuard endpoint port %q", portStr)
	}

	addrs := splitCSV(c.Address)
	if len(addrs) == 0 {
		addrs = []string{"10.0.0.2/32"}
	}
	allowedIPs := splitCSV(c.AllowedIPs)
	if len(allowedIPs) == 0 {
		allowedIPs = []string{"0.0.0.0/0", "::/0"}
	}
	mtu := c.MTU
	if mtu <= 0 {
		mtu = 1408
	}

	peer := map[string]any{
		"address":     host,
		"port":        port,
		"public_key":  strings.TrimSpace(c.PeerPublicKey),
		"allowed_ips": allowedIPs,
	}
	if psk := strings.TrimSpace(c.PresharedKey); psk != "" {
		peer["pre_shared_key"] = psk
	}
	if c.PersistentKeepalive > 0 {
		peer["persistent_keepalive_interval"] = c.PersistentKeepalive
	}

	ep := map[string]any{
		"type":        "wireguard",
		"tag":         h.ID,
		"system":      false,
		"mtu":         mtu,
		"address":     addrs,
		"private_key": strings.TrimSpace(c.PrivateKey),
		"peers":       []map[string]any{peer},
	}
	if detour != "" {
		ep["detour"] = detour
	}
	return ep, nil
}

func buildTransport(transport, path, serviceName, host string) map[string]any {
	switch transport {
	case "ws":
		tr := map[string]any{
			"type": "ws",
			"path": firstNonEmpty(path, "/"),
		}
		if strings.TrimSpace(host) != "" {
			tr["headers"] = map[string]string{"Host": strings.TrimSpace(host)}
		}
		return tr
	case "grpc":
		return map[string]any{
			"type":         "grpc",
			"service_name": strings.TrimSpace(serviceName),
		}
	case "xhttp", "http":
		return map[string]any{
			"type": "http",
			"path": firstNonEmpty(path, "/"),
		}
	default:
		return nil
	}
}

func buildRouterRules(h config.HubSpec, layerOutbound map[string]string) []map[string]any {
	var rc config.RouterConfig
	_ = json.Unmarshal(h.Config, &rc)
	out := make([]map[string]any, 0, len(rc.Rules))
	for _, r := range rc.Rules {
		target := layerOutbound[r.Target]
		if target == "" || strings.TrimSpace(r.Pattern) == "" {
			continue
		}
		rule := map[string]any{"outbound": target}
		switch r.MatchType {
		case "domain_suffix":
			rule["domain_suffix"] = []string{strings.TrimSpace(r.Pattern)}
		case "domain_keyword":
			rule["domain_keyword"] = []string{strings.TrimSpace(r.Pattern)}
		case "cidr":
			rule["ip_cidr"] = []string{strings.TrimSpace(r.Pattern)}
		case "ip_exact":
			ip := strings.TrimSpace(r.Pattern)
			if strings.Contains(ip, ":") {
				rule["ip_cidr"] = []string{ip + "/128"}
			} else {
				rule["ip_cidr"] = []string{ip + "/32"}
			}
		default:
			continue
		}
		out = append(out, rule)
	}
	return out
}

func splitCSV(raw string) []string {
	parts := strings.Split(raw, ",")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		if trimmed := strings.TrimSpace(p); trimmed != "" {
			out = append(out, trimmed)
		}
	}
	return out
}

func firstNonEmpty(values ...string) string {
	for _, v := range values {
		if t := strings.TrimSpace(v); t != "" {
			return t
		}
	}
	return ""
}
