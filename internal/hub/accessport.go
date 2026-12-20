package hub

import (
	"bufio"
	"context"
	"encoding/binary"
	"fmt"
	"io"
	"net"
	"net/http"
	"strconv"
	"sync"
)

// AccessPort exposes any Hub's exact layer access level on a local TCP port.
// Incoming connections are auto-detected as either SOCKS5 or HTTP/HTTPS CONNECT
// and dialed strictly through the owning Hub's Dial function.
type AccessPort struct {
	mu   sync.Mutex
	addr string
	ln   net.Listener
}

type bufferedConn struct {
	net.Conn
	r *bufio.Reader
}

func (b *bufferedConn) Read(p []byte) (int, error) {
	return b.r.Read(p)
}

// StartAccessPort binds listen and serves SOCKS5 + HTTP proxy access for a single Hub layer.
func StartAccessPort(
	ctx context.Context,
	listen string,
	dial func(ctx context.Context, network, address string) (net.Conn, error),
	counter *Counter,
) (*AccessPort, error) {
	ln, err := net.Listen("tcp", listen)
	if err != nil {
		return nil, fmt.Errorf("access port listen %s: %w", listen, err)
	}
	ap := &AccessPort{
		addr: ln.Addr().String(),
		ln:   ln,
	}

	go func() {
		<-ctx.Done()
		_ = ap.Close()
	}()

	go func() {
		for {
			conn, err := ln.Accept()
			if err != nil {
				return
			}
			go handleAccessConn(ctx, conn, dial, counter)
		}
	}()

	return ap, nil
}

// Addr returns the bound listen address (useful when port 0 is requested).
func (ap *AccessPort) Addr() string {
	ap.mu.Lock()
	defer ap.mu.Unlock()
	return ap.addr
}

// Close shuts down the local access port listener.
func (ap *AccessPort) Close() error {
	ap.mu.Lock()
	defer ap.mu.Unlock()
	if ap.ln == nil {
		return nil
	}
	err := ap.ln.Close()
	ap.ln = nil
	return err
}

func handleAccessConn(
	ctx context.Context,
	conn net.Conn,
	dial func(ctx context.Context, network, address string) (net.Conn, error),
	counter *Counter,
) {
	defer conn.Close()
	br := bufio.NewReader(conn)
	first, err := br.Peek(1)
	if err != nil || len(first) == 0 {
		return
	}
	wrapped := &bufferedConn{Conn: conn, r: br}

	if first[0] == 0x05 {
		handleAccessSocks5(ctx, wrapped, br, dial, counter)
		return
	}
	handleAccessHTTP(ctx, wrapped, br, dial, counter)
}

func handleAccessSocks5(
	ctx context.Context,
	conn net.Conn,
	br *bufio.Reader,
	dial func(ctx context.Context, network, address string) (net.Conn, error),
	counter *Counter,
) {
	hdr := make([]byte, 2)
	if _, err := io.ReadFull(br, hdr); err != nil || hdr[0] != 0x05 {
		return
	}
	methods := make([]byte, int(hdr[1]))
	if _, err := io.ReadFull(br, methods); err != nil {
		return
	}
	// Accept no-auth on the local layer access port.
	if _, err := conn.Write([]byte{0x05, 0x00}); err != nil {
		return
	}

	req := make([]byte, 4)
	if _, err := io.ReadFull(br, req); err != nil || req[0] != 0x05 || req[1] != 0x01 {
		_, _ = conn.Write([]byte{0x05, 0x07, 0x00, 0x01, 0, 0, 0, 0, 0, 0})
		return
	}

	target, err := readAccessSocksAddr(br, req[3])
	if err != nil {
		_, _ = conn.Write([]byte{0x05, 0x08, 0x00, 0x01, 0, 0, 0, 0, 0, 0})
		return
	}

	upstream, err := dial(ctx, "tcp", target)
	if err != nil {
		_, _ = conn.Write([]byte{0x05, 0x04, 0x00, 0x01, 0, 0, 0, 0, 0, 0})
		return
	}
	defer upstream.Close()

	if _, err := conn.Write([]byte{0x05, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0}); err != nil {
		return
	}
	Pipe(conn, upstream, counter)
}

func handleAccessHTTP(
	ctx context.Context,
	conn net.Conn,
	br *bufio.Reader,
	dial func(ctx context.Context, network, address string) (net.Conn, error),
	counter *Counter,
) {
	req, err := http.ReadRequest(br)
	if err != nil {
		return
	}
	target := req.Host
	if target == "" {
		_, _ = conn.Write([]byte("HTTP/1.1 400 Bad Request\r\n\r\n"))
		return
	}
	if _, _, err := net.SplitHostPort(target); err != nil {
		if req.Method == http.MethodConnect {
			target = net.JoinHostPort(target, "443")
		} else {
			target = net.JoinHostPort(target, "80")
		}
	}

	upstream, err := dial(ctx, "tcp", target)
	if err != nil {
		_, _ = conn.Write([]byte("HTTP/1.1 502 Bad Gateway\r\n\r\n"))
		return
	}
	defer upstream.Close()

	if req.Method == http.MethodConnect {
		if _, err := conn.Write([]byte("HTTP/1.1 200 Connection Established\r\n\r\n")); err != nil {
			return
		}
	} else {
		if err := req.Write(upstream); err != nil {
			return
		}
	}
	Pipe(conn, upstream, counter)
}

func readAccessSocksAddr(r io.Reader, atyp byte) (string, error) {
	var host string
	switch atyp {
	case 0x01:
		ip := make([]byte, 4)
		if _, err := io.ReadFull(r, ip); err != nil {
			return "", err
		}
		host = net.IP(ip).String()
	case 0x03:
		l := make([]byte, 1)
		if _, err := io.ReadFull(r, l); err != nil {
			return "", err
		}
		name := make([]byte, int(l[0]))
		if _, err := io.ReadFull(r, name); err != nil {
			return "", err
		}
		host = string(name)
	case 0x04:
		ip := make([]byte, 16)
		if _, err := io.ReadFull(r, ip); err != nil {
			return "", err
		}
		host = net.IP(ip).String()
	default:
		return "", fmt.Errorf("unsupported socks5 address type %d", atyp)
	}
	portBuf := make([]byte, 2)
	if _, err := io.ReadFull(r, portBuf); err != nil {
		return "", err
	}
	return net.JoinHostPort(host, strconv.Itoa(int(binary.BigEndian.Uint16(portBuf)))), nil
}
