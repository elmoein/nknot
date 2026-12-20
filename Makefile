APP_NAME  := nknot
DIST_DIR  := dist
BUILD_DIR := build/bin
VERSION   := 0.1.0
LDFLAGS   := -s -w -X main.version=$(VERSION)

.PHONY: all clean test frontend-build \
        wails-dev wails-build-darwin-arm64 wails-build-darwin-amd64 wails-build-darwin-universal \
        wails-build-windows wails-build-linux

# Default target builds the native Wails desktop app for macOS Apple Silicon.
all: test frontend-build wails-build-darwin-arm64

# Run decoupled pure-Go core tests (no Wails CGo WebView headers required).
test:
	go test -race -v ./internal/...

# Build embedded frontend assets into dist/ for go:embed.
frontend-build:
	npm run build

# Live Wails desktop development mode (Go backend + Vite WebView hot reload).
wails-dev:
	wails dev

# Native Wails desktop bundles — macOS primary targets
wails-build-darwin-arm64: frontend-build
	wails build -clean -platform darwin/arm64 -ldflags "$(LDFLAGS)"

wails-build-darwin-amd64: frontend-build
	wails build -clean -platform darwin/amd64 -ldflags "$(LDFLAGS)"

wails-build-darwin-universal: frontend-build
	wails build -clean -platform darwin/universal -ldflags "$(LDFLAGS)"

# Native Wails desktop bundles — Windows & Linux
wails-build-windows: frontend-build
	wails build -clean -platform windows/amd64 -ldflags "$(LDFLAGS)"

wails-build-linux: frontend-build
	wails build -clean -platform linux/amd64 -ldflags "$(LDFLAGS)"

clean:
	rm -rf $(DIST_DIR) $(BUILD_DIR)
