package hub_test

import (
	"bufio"
	"context"
	"io"
	"net"
	"net/http"
	"strings"
	"testing"
	"time"

	"nknot/internal/hub"
)

func TestAccessPortSOCKS5AndHTTP(t *testing.T) {
	echoLn, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen echo: %v", err)
	}
	defer echoLn.Close()

	go func() {
		for {
			c, err := echoLn.Accept()
			if err != nil {
				return
			}
			go func(conn net.Conn) {
				defer conn.Close()
				_, _ = io.Copy(conn, conn)
			}(c)
		}
	}()

	var counter hub.Counter
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	var dialedTarget string
	ap, err := hub.StartAccessPort(ctx, "127.0.0.1:0", func(ctx context.Context, network, address string) (net.Conn, error) {
		dialedTarget = address
		var d net.Dialer
		return d.DialContext(ctx, network, echoLn.Addr().String())
	}, &counter)
	if err != nil {
		t.Fatalf("StartAccessPort: %v", err)
	}
	defer ap.Close()

	// 1. Test SOCKS5 CONNECT through the layer access port.
	conn, err := net.DialTimeout("tcp", ap.Addr(), 2*time.Second)
	if err != nil {
		t.Fatalf("dial access port (socks5): %v", err)
	}
	defer conn.Close()

	_, _ = conn.Write([]byte{0x05, 0x01, 0x00})
	resp := make([]byte, 2)
	if _, err := io.ReadFull(conn, resp); err != nil || resp[0] != 0x05 || resp[1] != 0x00 {
		t.Fatalf("unexpected socks5 greeting reply: %v %x", err, resp)
	}
	host := "server-d.internal"
	req := []byte{0x05, 0x01, 0x00, 0x03, byte(len(host))}
	req = append(req, []byte(host)...)
	req = append(req, 0x01, 0xbb) // port 443
	_, _ = conn.Write(req)

	reply := make([]byte, 10)
	if _, err := io.ReadFull(conn, reply); err != nil || reply[1] != 0x00 {
		t.Fatalf("unexpected socks5 connect reply: %v %x", err, reply)
	}
	if dialedTarget != "server-d.internal:443" {
		t.Fatalf("expected dialed target server-d.internal:443, got %q", dialedTarget)
	}
	msg := []byte("hello-layer-d")
	_, _ = conn.Write(msg)
	got := make([]byte, len(msg))
	if _, err := io.ReadFull(conn, got); err != nil || string(got) != string(msg) {
		t.Fatalf("socks5 echo mismatch: %v %q", err, got)
	}

	// 2. Test HTTP CONNECT through the exact same layer access port.
	hconn, err := net.DialTimeout("tcp", ap.Addr(), 2*time.Second)
	if err != nil {
		t.Fatalf("dial access port (http): %v", err)
	}
	defer hconn.Close()

	_, _ = hconn.Write([]byte("CONNECT server-d.internal:8443 HTTP/1.1\r\nHost: server-d.internal:8443\r\n\r\n"))
	br := bufio.NewReader(hconn)
	hresp, err := http.ReadResponse(br, &http.Request{Method: http.MethodConnect})
	if err != nil || hresp.StatusCode != http.StatusOK {
		t.Fatalf("http connect failed: %v %+v", err, hresp)
	}
	_ = hresp.Body.Close()
	if !strings.HasSuffix(dialedTarget, ":8443") {
		t.Fatalf("expected dialed target ending in :8443, got %q", dialedTarget)
	}
	_, _ = hconn.Write(msg)
	if _, err := io.ReadFull(br, got); err != nil || string(got) != string(msg) {
		t.Fatalf("http connect echo mismatch: %v %q", err, got)
	}
}
