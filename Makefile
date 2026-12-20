BINARY_NAME := nknotd
CMD_PATH    := ./cmd/nknotd
DIST_DIR    := dist
VERSION     := 0.1.0
LDFLAGS     := -s -w -X main.version=$(VERSION)

.PHONY: all clean test build-darwin build-darwin-arm64 build-darwin-amd64 \
        build-linux build-linux-amd64 build-linux-arm64 \
        build-windows build-windows-amd64 build-windows-arm64 \
        build-android-aar run

# Primary target builds native macOS binaries first.
all: build-darwin build-linux build-windows

test:
	go test -race -v ./...

run:
	go run $(CMD_PATH) -config configs/topology.nknot

# macOS (primary development target)
build-darwin: build-darwin-arm64 build-darwin-amd64

build-darwin-arm64:
	@mkdir -p $(DIST_DIR)
	CGO_ENABLED=0 GOOS=darwin GOARCH=arm64 go build -trimpath -ldflags "$(LDFLAGS)" -o $(DIST_DIR)/$(BINARY_NAME)-darwin-arm64 $(CMD_PATH)

build-darwin-amd64:
	@mkdir -p $(DIST_DIR)
	CGO_ENABLED=0 GOOS=darwin GOARCH=amd64 go build -trimpath -ldflags "$(LDFLAGS)" -o $(DIST_DIR)/$(BINARY_NAME)-darwin-amd64 $(CMD_PATH)

# Linux
build-linux: build-linux-amd64 build-linux-arm64

build-linux-amd64:
	@mkdir -p $(DIST_DIR)
	CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -ldflags "$(LDFLAGS)" -o $(DIST_DIR)/$(BINARY_NAME)-linux-amd64 $(CMD_PATH)

build-linux-arm64:
	@mkdir -p $(DIST_DIR)
	CGO_ENABLED=0 GOOS=linux GOARCH=arm64 go build -trimpath -ldflags "$(LDFLAGS)" -o $(DIST_DIR)/$(BINARY_NAME)-linux-arm64 $(CMD_PATH)

# Windows
build-windows: build-windows-amd64 build-windows-arm64

build-windows-amd64:
	@mkdir -p $(DIST_DIR)
	CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -trimpath -ldflags "$(LDFLAGS)" -o $(DIST_DIR)/$(BINARY_NAME)-windows-amd64.exe $(CMD_PATH)

build-windows-arm64:
	@mkdir -p $(DIST_DIR)
	CGO_ENABLED=0 GOOS=windows GOARCH=arm64 go build -trimpath -ldflags "$(LDFLAGS)" -o $(DIST_DIR)/$(BINARY_NAME)-windows-arm64.exe $(CMD_PATH)

# Android library packaging via gomobile (requires Android NDK & gomobile init).
build-android-aar:
	@mkdir -p $(DIST_DIR)
	gomobile bind -target=android/arm64,android/amd64 -o $(DIST_DIR)/nknot.aar ./mobile

clean:
	rm -rf $(DIST_DIR)
