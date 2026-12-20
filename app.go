package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	stdruntime "runtime"
	"sync"

	"github.com/wailsapp/wails/v2/pkg/runtime"

	"nknot/internal/health"
	"nknot/internal/hub"
	"nknot/internal/hubs/registry"
	"nknot/internal/singbox"
	"nknot/internal/store"
)

// EngineStatus describes the live state of the embedded Hub engine.
type EngineStatus struct {
	Running bool        `json:"running"`
	Error   string      `json:"error"`
	Stats   []hub.Stats `json:"stats"`
}

// FilePayload carries the contents and filename returned by native open dialogs.
type FilePayload struct {
	Filename  string `json:"filename"`
	Path      string `json:"path"`
	Content   string `json:"content"`
	Cancelled bool   `json:"cancelled"`
}

// App exposes native Go methods directly to the Wails WebView frontend.
// All state is synchronized automatically with ~/.nknot/ (nknot.config, hubs/, chains/).
type App struct {
	ctx        context.Context
	mu         sync.Mutex
	manager    *hub.Manager
	store      *store.Store
	runner     *singbox.Runner
	runCancel  context.CancelFunc
	running    bool
	engineMode string
	lastError  string
}

// NewApp constructs the Wails application backend and initializes ~/.nknot/.
func NewApp() *App {
	baseDir, err := store.DefaultBaseDir()
	var st *store.Store
	var runner *singbox.Runner
	if err == nil {
		st, err = store.New(baseDir)
		runner = singbox.NewRunner(baseDir)
	}
	app := &App{
		manager: hub.NewManager(registry.BuildHub),
		store:   st,
		runner:  runner,
	}
	if err != nil {
		app.lastError = err.Error()
	}
	return app
}

// startup stores the Wails lifecycle context.
func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
}

// shutdown gracefully stops all running Hubs when the desktop window closes.
func (a *App) shutdown(_ context.Context) {
	_ = a.StopEngine()
}

func (a *App) requireStore() (*store.Store, error) {
	if a.store != nil {
		return a.store, nil
	}
	baseDir, err := store.DefaultBaseDir()
	if err != nil {
		return nil, err
	}
	st, err := store.New(baseDir)
	if err != nil {
		return nil, err
	}
	a.store = st
	if a.runner == nil {
		a.runner = singbox.NewRunner(baseDir)
	}
	return st, nil
}

func (a *App) requireRunner() (*singbox.Runner, error) {
	if a.runner != nil {
		return a.runner, nil
	}
	st, err := a.requireStore()
	if err != nil {
		return nil, err
	}
	a.runner = singbox.NewRunner(st.BaseDir())
	return a.runner, nil
}

// GetCoreInfo reports whether the updatable sing-box core binary is installed and running.
func (a *App) GetCoreInfo() singbox.CoreInfo {
	runner, err := a.requireRunner()
	if err != nil {
		return singbox.CoreInfo{Error: err.Error()}
	}
	return runner.Detect()
}

// UpdateSingBoxCore downloads or updates the latest official sing-box binary into ~/.nknot/bin/.
func (a *App) UpdateSingBoxCore() (singbox.CoreInfo, error) {
	runner, err := a.requireRunner()
	if err != nil {
		return singbox.CoreInfo{}, err
	}
	baseCtx := a.ctx
	if baseCtx == nil {
		baseCtx = context.Background()
	}
	return runner.InstallOrUpdate(baseCtx)
}

// ExportSingBoxConfig returns the compiled layered sing-box JSON for the active chains.
func (a *App) ExportSingBoxConfig() (string, error) {
	st, err := a.requireStore()
	if err != nil {
		return "", err
	}
	cfg, err := st.CompileActiveConfig()
	if err != nil {
		return "", err
	}
	raw, err := singbox.CompileJSON(cfg)
	if err != nil {
		return "", err
	}
	return string(raw), nil
}

// GetPlatform returns the host OS and architecture (e.g., "darwin/arm64").
func (a *App) GetPlatform() string {
	return fmt.Sprintf("%s/%s", stdruntime.GOOS, stdruntime.GOARCH)
}

// GetStorePath returns the local configuration root directory (~/.nknot).
func (a *App) GetStorePath() (string, error) {
	st, err := a.requireStore()
	if err != nil {
		return "", err
	}
	return st.BaseDir(), nil
}

// LoadWorkspace reads ~/.nknot/nknot.config, ~/.nknot/hubs/*.json, and ~/.nknot/chains/*.json.
func (a *App) LoadWorkspace() (store.WorkspaceSnapshot, error) {
	st, err := a.requireStore()
	if err != nil {
		return store.WorkspaceSnapshot{}, err
	}
	return st.Load()
}

// SaveUserConfig writes user-only settings to ~/.nknot/nknot.config.
func (a *App) SaveUserConfig(configJSON string) error {
	st, err := a.requireStore()
	if err != nil {
		return err
	}
	var cfg store.UserConfig
	if err := json.Unmarshal([]byte(configJSON), &cfg); err != nil {
		return fmt.Errorf("decode user config: %w", err)
	}
	return st.SaveUserConfig(cfg)
}

// SaveHub writes a single Hub definition to ~/.nknot/hubs/<id>.json.
func (a *App) SaveHub(hubJSON string) error {
	st, err := a.requireStore()
	if err != nil {
		return err
	}
	var rec store.HubRecord
	if err := json.Unmarshal([]byte(hubJSON), &rec); err != nil {
		return fmt.Errorf("decode hub: %w", err)
	}
	return st.SaveHub(rec)
}

// DeleteHub removes ~/.nknot/hubs/<id>.json.
func (a *App) DeleteHub(id string) error {
	st, err := a.requireStore()
	if err != nil {
		return err
	}
	return st.DeleteHub(id)
}

// SaveChain writes a single Chain definition to ~/.nknot/chains/<id>.json.
// Rejects activation if any referenced Hub is already active in another chain.
func (a *App) SaveChain(chainJSON string) error {
	st, err := a.requireStore()
	if err != nil {
		return err
	}
	var rec store.ChainRecord
	if err := json.Unmarshal([]byte(chainJSON), &rec); err != nil {
		return fmt.Errorf("decode chain: %w", err)
	}
	return st.SaveChain(rec)
}

// DeleteChain removes ~/.nknot/chains/<id>.json.
func (a *App) DeleteChain(id string) error {
	st, err := a.requireStore()
	if err != nil {
		return err
	}
	return st.DeleteChain(id)
}

// SetChainActive toggles a chain's active flag while enforcing that each Hub is active in at most one chain.
func (a *App) SetChainActive(chainID string, active bool) error {
	st, err := a.requireStore()
	if err != nil {
		return err
	}
	snap, err := st.Load()
	if err != nil {
		return err
	}
	var target *store.ChainRecord
	for i := range snap.Chains {
		if snap.Chains[i].ID == chainID {
			target = &snap.Chains[i]
			break
		}
	}
	if target == nil {
		return fmt.Errorf("chain %q not found", chainID)
	}
	target.Active = active
	return st.SaveChain(*target)
}

// StartEngine compiles active chains from ~/.nknot/ and runs them via the updatable
// sing-box core (when installed or required) or the built-in Go hub engine.
func (a *App) StartEngine() error {
	st, err := a.requireStore()
	if err != nil {
		a.setError(err)
		return err
	}
	cfg, err := st.CompileActiveConfig()
	if err != nil {
		a.setError(err)
		return err
	}
	if len(cfg.Hubs) == 0 {
		err := errors.New("no active hubs to run: activate a chain first")
		a.setError(err)
		return err
	}

	runner, err := a.requireRunner()
	if err != nil {
		a.setError(err)
		return err
	}
	coreInfo := runner.Detect()
	useSingBox := singbox.RequiresSingBox(cfg) || coreInfo.Installed

	a.mu.Lock()
	defer a.mu.Unlock()

	baseCtx := a.ctx
	if baseCtx == nil {
		baseCtx = context.Background()
	}

	if useSingBox {
		if !coreInfo.Installed {
			err := errors.New("sing-box core is not installed yet. Open Config -> Install / Update sing-box (or run: brew install sing-box)")
			a.lastError = err.Error()
			return err
		}
		sbJSON, err := singbox.CompileJSON(cfg)
		if err != nil {
			a.lastError = err.Error()
			return err
		}
		if a.runCancel != nil {
			a.runCancel()
			a.runCancel = nil
		}
		_ = a.manager.StopAll()
		if err := runner.Start(baseCtx, sbJSON); err != nil {
			a.running = false
			a.engineMode = ""
			a.lastError = err.Error()
			return err
		}
		a.running = true
		a.engineMode = "sing-box"
		a.lastError = ""
		return nil
	}

	_ = runner.Stop()
	if a.runCancel == nil {
		ctx, cancel := context.WithCancel(baseCtx)
		a.runCancel = cancel
		if err := a.manager.Apply(ctx, cfg); err != nil {
			cancel()
			a.runCancel = nil
			a.running = false
			a.engineMode = ""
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
	a.engineMode = "builtin"
	a.lastError = ""
	return nil
}

// StopEngine gracefully shuts down the active sing-box process and any built-in Hub listeners.
func (a *App) StopEngine() error {
	a.mu.Lock()
	defer a.mu.Unlock()

	if a.runner != nil {
		_ = a.runner.Stop()
	}
	if a.runCancel != nil {
		a.runCancel()
		a.runCancel = nil
	}
	a.running = false
	a.engineMode = ""
	a.lastError = ""
	return a.manager.StopAll()
}

// GetEngineStatus returns whether the Hub engine (sing-box or built-in) is active plus per-Hub counters.
func (a *App) GetEngineStatus() EngineStatus {
	a.mu.Lock()
	running := a.running
	mode := a.engineMode
	lastErr := a.lastError
	a.mu.Unlock()

	if mode == "sing-box" && a.runner != nil {
		info := a.runner.Detect()
		running = info.Running
		if !running && info.Error != "" {
			lastErr = info.Error
		}
	}

	return EngineStatus{
		Running: running,
		Error:   lastErr,
		Stats:   a.manager.Stats(),
	}
}

// ProbeHub tests whether a single Hub is currently working/reachable.
func (a *App) ProbeHub(hubJSON string) (health.Result, error) {
	var rec store.HubRecord
	if err := json.Unmarshal([]byte(hubJSON), &rec); err != nil {
		return health.Result{}, fmt.Errorf("decode hub: %w", err)
	}
	_, running := a.manager.Get(rec.ID)
	if a.runner != nil && a.runner.IsRunning() {
		running = true
	}
	baseCtx := a.ctx
	if baseCtx == nil {
		baseCtx = context.Background()
	}
	return health.Probe(baseCtx, rec, running), nil
}

// ProbeAllHubs checks connectivity/status for all Hubs saved under ~/.nknot/hubs/.
func (a *App) ProbeAllHubs() ([]health.Result, error) {
	st, err := a.requireStore()
	if err != nil {
		return nil, err
	}
	snap, err := st.Load()
	if err != nil {
		return nil, err
	}
	sbRunning := a.runner != nil && a.runner.IsRunning()
	runningIDs := make(map[string]bool, len(snap.Hubs))
	for _, h := range snap.Hubs {
		if sbRunning {
			runningIDs[h.ID] = true
			continue
		}
		if _, ok := a.manager.Get(h.ID); ok {
			runningIDs[h.ID] = true
		}
	}
	baseCtx := a.ctx
	if baseCtx == nil {
		baseCtx = context.Background()
	}
	return health.ProbeAll(baseCtx, snap.Hubs, runningIDs), nil
}

// ExportChainYAML opens a native save dialog to write a single self-contained chain YAML file.
func (a *App) ExportChainYAML(suggestedName, yamlContent string) (string, error) {
	selected, err := runtime.SaveFileDialog(a.ctx, runtime.SaveDialogOptions{
		Title:           "Export Chain YAML",
		DefaultFilename: suggestedName,
		Filters: []runtime.FileFilter{
			{
				DisplayName: "Nknot Chain YAML (*.yaml, *.yml)",
				Pattern:     "*.yaml;*.yml",
			},
		},
	})
	if err != nil {
		return "", err
	}
	if selected == "" {
		return "", nil
	}
	if err := os.WriteFile(selected, []byte(yamlContent), 0o600); err != nil {
		return "", fmt.Errorf("write %s: %w", selected, err)
	}
	return filepath.Base(selected), nil
}

// ImportChainYAML opens a native file dialog to read a single self-contained chain YAML file.
func (a *App) ImportChainYAML() (FilePayload, error) {
	selected, err := runtime.OpenFileDialog(a.ctx, runtime.OpenDialogOptions{
		Title: "Import Chain YAML",
		Filters: []runtime.FileFilter{
			{
				DisplayName: "Nknot Chain YAML (*.yaml, *.yml)",
				Pattern:     "*.yaml;*.yml",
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
	return FilePayload{
		Filename: filepath.Base(selected),
		Path:     selected,
		Content:  string(data),
	}, nil
}

// OpenTextFile opens a native dialog to read text configs (such as WireGuard .conf files).
func (a *App) OpenTextFile(title, pattern string) (FilePayload, error) {
	if title == "" {
		title = "Open Configuration File"
	}
	if pattern == "" {
		pattern = "*.conf;*.txt;*.wg"
	}
	selected, err := runtime.OpenFileDialog(a.ctx, runtime.OpenDialogOptions{
		Title: title,
		Filters: []runtime.FileFilter{
			{
				DisplayName: "Configuration Files",
				Pattern:     pattern,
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
	return FilePayload{
		Filename: filepath.Base(selected),
		Path:     selected,
		Content:  string(data),
	}, nil
}

// SaveTextFile saves auxiliary text exports (WireGuard .conf) through a native dialog.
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
