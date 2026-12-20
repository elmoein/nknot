package registry

import (
	"fmt"

	"nknot/internal/config"
	"nknot/internal/hub"
	"nknot/internal/hubs/direct"
	"nknot/internal/hubs/forwarder"
	httphub "nknot/internal/hubs/http"
	"nknot/internal/hubs/proxycore"
	"nknot/internal/hubs/router"
	"nknot/internal/hubs/socks5"
	"nknot/internal/hubs/ssh"
	"nknot/internal/hubs/wireguard"
)

// BuildHub instantiates the concrete Hub implementation for a HubSpec.
func BuildHub(spec config.HubSpec) (hub.Hub, error) {
	switch spec.Type {
	case "direct":
		return direct.New(spec)
	case "socks5":
		return socks5.New(spec)
	case "http":
		return httphub.New(spec)
	case "forwarder":
		return forwarder.New(spec)
	case "router":
		return router.New(spec)
	case "ssh":
		return ssh.New(spec)
	case "wireguard":
		return wireguard.New(spec)
	case "vless", "vmess", "shadowsocks", "trojan":
		return proxycore.New(spec)
	default:
		return nil, fmt.Errorf("unsupported hub type %q", spec.Type)
	}
}
