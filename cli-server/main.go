// cli-server is the SSH and Gemini front-end for cbassuarez.com.
//
// Both surfaces share one content layer (content.go) which fetches live state
// from the Cloudflare worker (https://seb-feed.cbassuarez.workers.dev) and
// renders the same hand-typed-letter prose for every page.
//
// A no-command PTY opens the welcome. Plain stdout and direct commands stay
// streamable. Public reading is anonymous; a key/certificate supplies an
// optional return address. Owner actions require the worker allowlist.
package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"sync"
	"syscall"
	"time"

	"github.com/cbassuarez/cbassuarez.github.io/cli-server/repl"
)

type Config struct {
	SSHEnabled      bool
	SSHAddr         string
	SSHHostKeys     []string
	GeminiEnabled   bool
	GeminiAddr      string
	GeminiHost      string
	GeminiCert      string
	GeminiKey       string
	WorkerURL       string
	LetterURL       string
	PortfolioURL    string
	RelaySecret     string // Fly secret; same value as the worker's RELAY_SECRET
	ReplManifestURL string
	TenneyHTTP      bool
	TenneyAddr      string
	TenneyPublicURL string
}

func loadConfig() Config {
	return Config{
		SSHEnabled:      envBool("SSH_ENABLED", true),
		SSHAddr:         envStr("SSH_ADDR", ":2222"),
		SSHHostKeys:     envList("SSH_HOST_KEY_PATHS", "/secrets/ssh_host_ed25519"),
		GeminiEnabled:   envBool("GEMINI_ENABLED", true),
		GeminiAddr:      envStr("GEMINI_ADDR", ":1965"),
		GeminiHost:      envStr("GEMINI_HOST", "gemini.cbassuarez.com"),
		GeminiCert:      envStr("GEMINI_CERT_PATH", "/secrets/gemini.crt"),
		GeminiKey:       envStr("GEMINI_KEY_PATH", "/secrets/gemini.key"),
		WorkerURL:       envStr("WORKER_URL", "https://seb-feed.cbassuarez.workers.dev"),
		LetterURL:       envStr("LETTER_URL", "https://cbassuarez.com/.well-known/cli-letter.txt"),
		PortfolioURL:    envStr("PORTFOLIO_URL", "https://cbassuarez.com/.well-known"),
		RelaySecret:     os.Getenv("RELAY_SECRET"),
		ReplManifestURL: envStr("REPL_MANIFEST_URL", "https://cbassuarez.com/labs/repl/samples/manifest.json"),
		TenneyHTTP:      envBool("TENNEY_HTTP_ENABLED", true),
		TenneyAddr:      envStr("TENNEY_HTTP_ADDR", "127.0.0.1:8080"),
		TenneyPublicURL: envStr("TENNEY_PUBLIC_URL", "http://127.0.0.1:8080"),
	}
}

func main() {
	cfg := loadConfig()
	log.SetFlags(log.LstdFlags | log.LUTC)
	materializeSecrets(cfg)
	content := NewContent(cfg.WorkerURL, cfg.LetterURL, cfg.PortfolioURL, cfg.RelaySecret)
	// Wire the REPL sample bank — lazy-loads the manifest on first SSH `repl` call.
	content.SetSampleBank(repl.NewSampleBank(cfg.ReplManifestURL))

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	var wg sync.WaitGroup
	if cfg.TenneyHTTP {
		hub := newTenneySoundHub(cfg.TenneyPublicURL, envStr("FLY_MACHINE_ID", "local"))
		defer hub.Close()
		content.tenneySound = hub
		wg.Add(1)
		go func() {
			defer wg.Done()
			if err := startTenneySoundServer(ctx, cfg.TenneyAddr, hub); err != nil {
				log.Printf("Tenney sound server: %v", err)
			}
		}()
	}

	if cfg.SSHEnabled {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if err := startSSHServer(ctx, cfg, content); err != nil {
				log.Printf("ssh server: %v", err)
			}
		}()
	}

	if cfg.GeminiEnabled {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if err := startGeminiServer(ctx, cfg, content); err != nil {
				log.Printf("gemini server: %v", err)
			}
		}()
	}

	sig := make(chan os.Signal, 1)
	signal.Notify(sig, syscall.SIGINT, syscall.SIGTERM)
	<-sig
	log.Println("shutdown signal received")
	cancel()
	wg.Wait()
}

func startTenneySoundServer(ctx context.Context, addr string, hub *tenneySoundHub) error {
	srv := &http.Server{Addr: addr, Handler: hub, ReadHeaderTimeout: 5 * time.Second, IdleTimeout: time.Minute}
	go func() {
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = srv.Shutdown(shutdown)
	}()
	log.Printf("Tenney sound: listening on %s", addr)
	if err := srv.ListenAndServe(); err != http.ErrServerClosed {
		return err
	}
	return nil
}

func envStr(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func envBool(key string, fallback bool) bool {
	v := os.Getenv(key)
	if v == "" {
		return fallback
	}
	return v == "1" || v == "true" || v == "TRUE" || v == "yes"
}

func materializeSecretFile(envKey, path string, mode os.FileMode) {
	value := os.Getenv(envKey)
	if value == "" || path == "" {
		return
	}

	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		log.Printf("secret: mkdir for %s failed: %v", path, err)
		return
	}

	if err := os.WriteFile(path, []byte(value), mode); err != nil {
		log.Printf("secret: write %s failed: %v", path, err)
		return
	}

	log.Printf("secret: materialized %s", path)
}

func materializeSecrets(cfg Config) {
	materializeSecretFile("SSH_HOST_KEY", cfg.SSHHostKeys[0], 0600)
	materializeSecretFile("GEMINI_CERT", cfg.GeminiCert, 0600)
	materializeSecretFile("GEMINI_KEY", cfg.GeminiKey, 0600)
}

func envList(key, fallback string) []string {
	v := os.Getenv(key)
	if v == "" {
		v = fallback
	}
	out := []string{}
	cur := ""
	for _, ch := range v {
		if ch == ',' || ch == ':' {
			if cur != "" {
				out = append(out, cur)
				cur = ""
			}
			continue
		}
		cur += string(ch)
	}
	if cur != "" {
		out = append(out, cur)
	}
	return out
}
