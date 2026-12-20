APP_NAME    := nknot
BINARY_NAME := nknotd
CMD_PATH    := ./cmd/nknotd
DIST_DIR    := dist
BUILD_DIR   := build/bin
VERSION     := 0.1.0
LDFLAGS     := -s -w -X main.version=$(VERSION)

.PHONY: all clean test frontend-build \
        wails-dev wails-build-darwin-arm64 wails-build-darwin-amd64 wails-build-darwin-universal \
        wails-build-windows wails-build-linux \
        cli-all cli-darwin cli-linux cli-windows \
        build-android-aar

# Default target builds the native Wails desktop app for the current macOS/OS host.
all: test frontend-build wails-build-darwin-arm64

# Run decoupled pure-Go core tests (no Wails CGo WebView headers required).
test:
	go test -race -v ./internal/... ./cmd/... ./mobile/...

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

# Optional headless CLI builds (reuses the exact same decoupled internal/ core).
cli-all: cli-darwin cli-linux cli-windows

cli-darwin:
	@mkdir -p $(DIST_DIR)
	CGO_ENABLED=0 GOOS=darwin GOARCH=arm64 go build -trimpath -ldflags "$(LDFLAGS)" -o $(DIST_DIR)/$(BINARY_NAME)-darwin-arm64 $(CMD_PATH)
	CGO_ENABLED=0 GOOS=darwin GOARCH=amd64 go build -trimpath -ldflags "$(LDFLAGS)" -o $(DIST_DIR)/$(BINARY_NAME)-darwin-amd64 $(CMD_PATH)

cli-linux:
	@mkdir -p $(DIST_DIR)
	CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -ldflags "$(LDFLAGS)" -o $(DIST_DIR)/$(BINARY_NAME)-linux-amd64 $(CMD_PATH)
	CGO_ENABLED=0 GOOS=linux GOARCH=arm64 go build -trimpath -ldflags "$(LDFLAGS)" -o $(DIST_DIR)/$(BINARY_NAME)-linux-arm64 $(CMD_PATH)

cli-windows:
	@mkdir -p $(DIST_DIR)
	CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -trimpath -ldflags "$(LDFLAGS)" -o $(DIST_DIR)/$(BINARY_NAME)-windows-amd64.exe $(CMD_PATH)
	CGO_ENABLED=0 GOOS=windows GOARCH=arm64 go build -trimpath -ldflags "$(LDFLAGS)" -o $(DIST_DIR)/$(BINARY_NAME)-windows-arm64.exe $(CMD_PATH)

# Optional Android library packaging via gomobile (requires Android NDK & gomobile init).
build-android-aar:
	@mkdir -p $(DIST_DIR)
	gomobile bind -target=android/arm64,android/amd64 -o $(DIST_DIR)/nknot.aar ./mobile

clean:
	rm -rf $(DIST_DIR) build/bin
