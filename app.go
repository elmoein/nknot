package main

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	stdruntime "runtime"
	"sync"

	"github.com/wailsapp/wails/v2/pkg/runtime"

	"nknot/internal/config"
	"nknot/internal/hub"
	"nknot/internal/hubs/registry"
)

// EngineStatus describes the live state of the embedded Hub engine.
type EngineStatus struct {
	Running bool        `json:"running"`
	Error   string      `json:"error"`
	Stats   []hub.Stats `json:"stats"`
}

// FilePayload carries the contents and filename returned by the native open dialog.
type FilePayload struct {
	Filename  string `json:"filename"`
	Path      string `json:"path"`
	Content   string `json:"content"`
	Cancelled bool   `json:"cancelled"`
}

// App exposes native Go methods directly to the Wails WebView frontend.
// The core Hub engine remains completely decoupled under internal/.
type App struct {
	ctx        context.Context
	mu         sync.Mutex
	manager    *hub.Manager
	runCancel  context.CancelFunc
	running    bool
	lastError  string
	activePath string
}

// NewApp constructs the Wails application backend.
func NewApp() *App {
	return &App{
		manager: hub.NewManager(registry.BuildHub),
	}
}

// startup stores the Wails lifecycle context.
func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
}

// shutdown gracefully stops all running Hubs when the desktop window closes.
func (a *App) shutdown(_ context.Context) {
	_ = a.StopEngine()
}

// GetPlatform returns the host OS and architecture (e.g., "darwin/arm64").
func (a *App) GetPlatform() string {
	return fmt.Sprintf("%s/%s", stdruntime.GOOS, stdruntime.GOARCH)
}

// ValidateConfig parses and validates a .nknot JSON topology using DFS cycle checks.
func (a *App) ValidateConfig(configJSON string) error {
	cfg, err := config.ParseJSON([]byte(configJSON))
	if err != nil {
		return err
	}
	return config.Validate(cfg)
}

// StartEngine validates and applies a .nknot JSON topology directly in-process.
// Unaffected Hubs stay alive during hot reloads.
func (a *App) StartEngine(configJSON string) error {
	cfg, err := config.ParseJSON([]byte(configJSON))
	if err != nil {
		a.setError(err)
		return err
	}
	if err := config.Validate(cfg); err != nil {
		a.setError(err)
		return err
	}

	a.mu.Lock()
	defer a.mu.Unlock()

	if a.runCancel == nil {
		baseCtx := a.ctx
		if baseCtx == nil {
			baseCtx = context.Background()
		}
		ctx, cancel := context.WithCancel(baseCtx)
		a.runCancel = cancel
		if err := a.manager.Apply(ctx, cfg); err != nil {
			cancel()
			a.runCancel = nil
			a.running = false
			a.lastError = err.Error()
			return err
		}
	} else {
		if err := a.manager.Apply(a.ctx, cfg); err != nil {
			a.lastError = err.Error()
			return err
		}
	}

	a.running = true
	a.lastError = ""
	return nil
}

// StopEngine gracefully shuts down every active listener and Hub connection.
func (a *App) StopEngine() error {
	a.mu.Lock()
	defer a.mu.Unlock()

	if a.runCancel != nil {
		a.runCancel()
		a.runCancel = nil
	}
	a.running = false
	a.lastError = ""
	return a.manager.StopAll()
}

// GetEngineStatus returns whether the in-process Hub engine is active plus per-Hub counters.
func (a *App) GetEngineStatus() EngineStatus {
	a.mu.Lock()
	running := a.running
	lastErr := a.lastError
	a.mu.Unlock()

	return EngineStatus{
		Running: running,
		Error:   lastErr,
		Stats:   a.manager.Stats(),
	}
}

// OpenNknotFile opens a native OS file dialog to read a .nknot JSON configuration file.
func (a *App) OpenNknotFile() (FilePayload, error) {
	selected, err := runtime.OpenFileDialog(a.ctx, runtime.OpenDialogOptions{
		Title: "Open Nknot Topology",
		Filters: []runtime.FileFilter{
			{
				DisplayName: "Nknot Topology (*.nknot, *.json)",
				Pattern:     "*.nknot;*.json",
			},
		},
	})
	if err != nil {
		return FilePayload{}, err
	}
	if selected == "" {
		return FilePayload{Cancelled: true}, nil
	}
	data, err := os.ReadFile(selected)
	if err != nil {
		return FilePayload{}, fmt.Errorf("read %s: %w", selected, err)
	}
	a.mu.Lock()
	a.activePath = selected
	a.mu.Unlock()

	return FilePayload{
		Filename: filepath.Base(selected),
		Path:     selected,
		Content:  string(data),
	}, nil
}

// SaveNknotFile writes a .nknot JSON configuration directly to disk via native save dialog.
func (a *App) SaveNknotFile(suggestedName, content string) (string, error) {
	a.mu.Lock()
	target := a.activePath
	a.mu.Unlock()

	if target == "" {
		selected, err := runtime.SaveFileDialog(a.ctx, runtime.SaveDialogOptions{
			Title:           "Save Nknot Topology",
			DefaultFilename: suggestedName,
			Filters: []runtime.FileFilter{
				{
					DisplayName: "Nknot Topology (*.nknot)",
					Pattern:     "*.nknot;*.json",
				},
			},
		})
		if err != nil {
			return "", err
		}
		if selected == "" {
			return "", nil
		}
		target = selected
	}

	if err := os.WriteFile(target, []byte(content), 0o600); err != nil {
		return "", fmt.Errorf("write %s: %w", target, err)
	}

	a.mu.Lock()
	a.activePath = target
	a.mu.Unlock()

	return filepath.Base(target), nil
}

// SaveTextFile saves auxiliary text exports (YAML, WireGuard .conf) through a native dialog.
func (a *App) SaveTextFile(suggestedName, content string) (string, error) {
	selected, err := runtime.SaveFileDialog(a.ctx, runtime.SaveDialogOptions{
		Title:           "Export File",
		DefaultFilename: suggestedName,
	})
	if err != nil {
		return "", err
	}
	if selected == "" {
		return "", nil
	}
	if err := os.WriteFile(selected, []byte(content), 0o600); err != nil {
		return "", fmt.Errorf("write %s: %w", selected, err)
	}
	return filepath.Base(selected), nil
}

func (a *App) setError(err error) {
	a.mu.Lock()
	a.lastError = err.Error()
	a.mu.Unlock()
}
