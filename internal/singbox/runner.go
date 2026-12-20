package singbox

import (
	"archive/tar"
	"archive/zip"
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"sync"
	"time"
)

var ansiEscapeRe = regexp.MustCompile(`\x1b\[[0-9;]*[a-zA-Z]`)

func stripANSI(s string) string {
	return ansiEscapeRe.ReplaceAllString(s, "")
}

// CoreInfo describes the installed external sing-box binary and its runtime state.
type CoreInfo struct {
	Installed bool   `json:"installed"`
	Path      string `json:"path"`
	Version   string `json:"version"`
	BinDir    string `json:"binDir"`
	Running   bool   `json:"running"`
	Error     string `json:"error"`
	Logs      string `json:"logs"`
}

// Runner manages an updatable sing-box binary located in ~/.nknot/bin/ or system PATH.
type Runner struct {
	mu      sync.Mutex
	baseDir string
	cmd     *exec.Cmd
	cancel  context.CancelFunc
	running bool
	lastErr string
	logs    []string
}

// NewRunner creates a Runner storing runtime configs and downloaded binaries under baseDir (~/.nknot).
func NewRunner(baseDir string) *Runner {
	return &Runner{baseDir: baseDir}
}

// BinDir returns ~/.nknot/bin where user-updatable core binaries live.
func (r *Runner) BinDir() string {
	return filepath.Join(r.baseDir, "bin")
}

// ConfigPath returns ~/.nknot/runtime/sing-box.json.
func (r *Runner) ConfigPath() string {
	return filepath.Join(r.baseDir, "runtime", "sing-box.json")
}

func binaryName() string {
	if runtime.GOOS == "windows" {
		return "sing-box.exe"
	}
	return "sing-box"
}

// FindBinary locates an updatable sing-box binary, preferring ~/.nknot/bin/.
func (r *Runner) FindBinary() (string, error) {
	name := binaryName()
	managed := filepath.Join(r.BinDir(), name)
	if info, err := os.Stat(managed); err == nil && !info.IsDir() {
		return managed, nil
	}
	if p, err := exec.LookPath(name); err == nil {
		return p, nil
	}
	// GUI apps on macOS often launch without Homebrew paths in PATH.
	if runtime.GOOS == "darwin" {
		for _, candidate := range []string{
			"/opt/homebrew/bin/sing-box",
			"/usr/local/bin/sing-box",
		} {
			if info, err := os.Stat(candidate); err == nil && !info.IsDir() {
				return candidate, nil
			}
		}
	}
	return "", fmt.Errorf("sing-box binary not found in %s or PATH", r.BinDir())
}

// Detect inspects the available sing-box executable and runtime status.
func (r *Runner) Detect() CoreInfo {
	r.mu.Lock()
	running := r.running
	lastErr := r.lastErr
	logs := strings.Join(r.logs, "\n")
	r.mu.Unlock()

	info := CoreInfo{
		BinDir:  r.BinDir(),
		Running: running,
		Error:   lastErr,
		Logs:    logs,
	}

	binPath, err := r.FindBinary()
	if err != nil {
		return info
	}
	info.Installed = true
	info.Path = binPath

	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	out, err := exec.CommandContext(ctx, binPath, "version").CombinedOutput()
	if err == nil {
		line := strings.TrimSpace(strings.Split(string(out), "\n")[0])
		info.Version = line
	} else {
		info.Version = "installed"
	}
	return info
}

// IsRunning reports whether the managed sing-box process is currently active.
func (r *Runner) IsRunning() bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.running
}

// Start writes the compiled JSON config, validates it with `sing-box check`,
// and launches `sing-box run -c <path>` tied to parentCtx.
func (r *Runner) Start(parentCtx context.Context, configJSON []byte) error {
	binPath, err := r.FindBinary()
	if err != nil {
		return errors.New("sing-box core is not installed yet. Open Config -> Install / Update sing-box (or run: brew install sing-box)")
	}

	cfgPath := r.ConfigPath()
	if err := os.MkdirAll(filepath.Dir(cfgPath), 0o700); err != nil {
		return fmt.Errorf("create runtime dir: %w", err)
	}
	if err := os.WriteFile(cfgPath, configJSON, 0o600); err != nil {
		return fmt.Errorf("write sing-box config: %w", err)
	}

	checkCtx, checkCancel := context.WithTimeout(parentCtx, 8*time.Second)
	defer checkCancel()
	if out, err := exec.CommandContext(checkCtx, binPath, "check", "-c", cfgPath).CombinedOutput(); err != nil {
		msg := strings.TrimSpace(stripANSI(string(out)))
		if msg == "" {
			msg = err.Error()
		}
		return fmt.Errorf("sing-box config check failed: %s", msg)
	}

	_ = r.Stop()

	ctx, cancel := context.WithCancel(parentCtx)
	cmd := exec.CommandContext(ctx, binPath, "run", "-c", cfgPath)
	var logBuf bytes.Buffer
	writer := &logTailWriter{r: r, buf: &logBuf}
	cmd.Stdout = writer
	cmd.Stderr = writer

	if err := cmd.Start(); err != nil {
		cancel()
		return fmt.Errorf("start sing-box: %w", err)
	}

	r.mu.Lock()
	r.cmd = cmd
	r.cancel = cancel
	r.running = true
	r.lastErr = ""
	r.logs = nil
	r.mu.Unlock()

	go func() {
		waitErr := cmd.Wait()
		r.mu.Lock()
		defer r.mu.Unlock()
		if r.cmd == cmd {
			r.running = false
			r.cmd = nil
			r.cancel = nil
			if waitErr != nil && ctx.Err() == nil {
				r.lastErr = fmt.Sprintf("sing-box exited: %v", waitErr)
			}
		}
	}()

	// Give sing-box a brief window to catch immediate bind errors (port already in use, etc.).
	time.Sleep(250 * time.Millisecond)
	r.mu.Lock()
	stillRunning := r.running
	errMsg := r.lastErr
	tail := strings.Join(r.logs, "\n")
	r.mu.Unlock()
	if !stillRunning {
		if errMsg == "" {
			errMsg = "sing-box exited immediately after start"
		}
		if tail != "" {
			return fmt.Errorf("%s\n%s", errMsg, tail)
		}
		return errors.New(errMsg)
	}

	return nil
}

// Stop terminates the running sing-box process if active.
func (r *Runner) Stop() error {
	r.mu.Lock()
	cancel := r.cancel
	cmd := r.cmd
	r.running = false
	r.cmd = nil
	r.cancel = nil
	r.mu.Unlock()

	if cancel != nil {
		cancel()
	}
	if cmd != nil && cmd.Process != nil {
		_ = cmd.Process.Signal(os.Interrupt)
		done := make(chan struct{})
		go func() {
			_, _ = cmd.Process.Wait()
			close(done)
		}()
		select {
		case <-done:
		case <-time.After(1500 * time.Millisecond):
			_ = cmd.Process.Kill()
		}
	}
	return nil
}

func (r *Runner) appendLog(line string) {
	trimmed := strings.TrimSpace(stripANSI(line))
	if trimmed == "" {
		return
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	r.logs = append(r.logs, trimmed)
	if len(r.logs) > 40 {
		r.logs = r.logs[len(r.logs)-40:]
	}
}

type logTailWriter struct {
	r   *Runner
	buf *bytes.Buffer
}

func (w *logTailWriter) Write(p []byte) (int, error) {
	lines := strings.Split(string(p), "\n")
	for _, l := range lines {
		w.r.appendLog(l)
	}
	return len(p), nil
}

// InstallOrUpdate downloads the latest official SagerNet/sing-box release archive
// matching the current OS/architecture into ~/.nknot/bin/sing-box.
func (r *Runner) InstallOrUpdate(ctx context.Context) (CoreInfo, error) {
	assetSuffix, err := releaseAssetSuffix(runtime.GOOS, runtime.GOARCH)
	if err != nil {
		return r.Detect(), err
	}

	reqCtx, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()

	client := &http.Client{Timeout: 2 * time.Minute}
	req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, "https://api.github.com/repos/SagerNet/sing-box/releases/latest", nil)
	if err != nil {
		return r.Detect(), err
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("User-Agent", "nknot-desktop")

	resp, err := client.Do(req)
	if err != nil {
		return r.Detect(), fmt.Errorf("fetch sing-box release info: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return r.Detect(), fmt.Errorf("github releases API returned %s", resp.Status)
	}

	var release struct {
		TagName string `json:"tag_name"`
		Assets  []struct {
			Name               string `json:"name"`
			BrowserDownloadURL string `json:"browser_download_url"`
		} `json:"assets"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&release); err != nil {
		return r.Detect(), fmt.Errorf("decode release metadata: %w", err)
	}

	var downloadURL, assetName string
	for _, a := range release.Assets {
		if strings.HasSuffix(a.Name, assetSuffix) {
			downloadURL = a.BrowserDownloadURL
			assetName = a.Name
			break
		}
	}
	if downloadURL == "" {
		return r.Detect(), fmt.Errorf("no sing-box %s asset found matching %s", release.TagName, assetSuffix)
	}

	dlReq, err := http.NewRequestWithContext(reqCtx, http.MethodGet, downloadURL, nil)
	if err != nil {
		return r.Detect(), err
	}
	dlReq.Header.Set("User-Agent", "nknot-desktop")

	dlResp, err := client.Do(dlReq)
	if err != nil {
		return r.Detect(), fmt.Errorf("download %s: %w", assetName, err)
	}
	defer dlResp.Body.Close()

	if dlResp.StatusCode != http.StatusOK {
		return r.Detect(), fmt.Errorf("download failed: %s", dlResp.Status)
	}

	archiveBytes, err := io.ReadAll(io.LimitReader(dlResp.Body, 128<<20))
	if err != nil {
		return r.Detect(), fmt.Errorf("read release archive: %w", err)
	}

	var binData []byte
	if strings.HasSuffix(assetName, ".zip") {
		binData, err = extractFromZip(archiveBytes, binaryName())
	} else {
		binData, err = extractFromTarGz(archiveBytes, binaryName())
	}
	if err != nil {
		return r.Detect(), err
	}

	if err := os.MkdirAll(r.BinDir(), 0o700); err != nil {
		return r.Detect(), fmt.Errorf("create bin dir: %w", err)
	}

	targetPath := filepath.Join(r.BinDir(), binaryName())
	tmpPath := targetPath + ".tmp"
	if err := os.WriteFile(tmpPath, binData, 0o755); err != nil {
		return r.Detect(), fmt.Errorf("write sing-box binary: %w", err)
	}
	if err := os.Rename(tmpPath, targetPath); err != nil {
		_ = os.Remove(tmpPath)
		return r.Detect(), fmt.Errorf("install sing-box binary: %w", err)
	}

	return r.Detect(), nil
}

func releaseAssetSuffix(goos, goarch string) (string, error) {
	switch goos {
	case "darwin":
		if goarch == "arm64" || goarch == "amd64" {
			return fmt.Sprintf("darwin-%s.tar.gz", goarch), nil
		}
	case "linux":
		if goarch == "amd64" || goarch == "arm64" {
			return fmt.Sprintf("linux-%s.tar.gz", goarch), nil
		}
	case "windows":
		if goarch == "amd64" || goarch == "arm64" {
			return fmt.Sprintf("windows-%s.zip", goarch), nil
		}
	}
	return "", fmt.Errorf("unsupported platform %s/%s for automatic sing-box download", goos, goarch)
}

func extractFromTarGz(data []byte, target string) ([]byte, error) {
	gr, err := gzip.NewReader(bytes.NewReader(data))
	if err != nil {
		return nil, fmt.Errorf("open gzip archive: %w", err)
	}
	defer gr.Close()

	tr := tar.NewReader(gr)
	for {
		hdr, err := tr.Next()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return nil, fmt.Errorf("read tar archive: %w", err)
		}
		if hdr.Typeflag == tar.TypeReg && filepath.Base(hdr.Name) == target {
			return io.ReadAll(tr)
		}
	}
	return nil, fmt.Errorf("%s not found in tar.gz archive", target)
}

func extractFromZip(data []byte, target string) ([]byte, error) {
	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return nil, fmt.Errorf("open zip archive: %w", err)
	}
	for _, f := range zr.File {
		if filepath.Base(f.Name) == target {
			rc, err := f.Open()
			if err != nil {
				return nil, err
			}
			defer rc.Close()
			return io.ReadAll(rc)
		}
	}
	return nil, fmt.Errorf("%s not found in zip archive", target)
}
