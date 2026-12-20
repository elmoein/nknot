package main

import (
	"context"
	"flag"
	"log"
	"os"
	"os/signal"
	"syscall"
	"time"

	"nknot/internal/api"
	"nknot/internal/config"
	"nknot/internal/hub"
	"nknot/internal/hubs/registry"
)

var version = "0.1.0"

func main() {
	configPath := flag.String("config", "configs/topology.nknot", "Path to .nknot JSON configuration file")
	flag.Parse()

	log.Printf("nknotd v%s starting (config=%s)", version, *configPath)

	cfg, err := config.Load(*configPath)
	if err != nil {
		log.Fatalf("failed to load configuration: %v", err)
	}

	if err := config.Validate(cfg); err != nil {
		log.Fatalf("invalid topology configuration: %v", err)
	}

	manager := hub.NewManager(registry.BuildHub)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	if err := manager.Apply(ctx, cfg); err != nil {
		log.Fatalf("failed to initialize hubs: %v", err)
	}

	apiServer := api.NewServer(cfg.API.Listen, *configPath, manager)
	go func() {
		if err := apiServer.Start(ctx); err != nil {
			log.Printf("control api stopped: %v", err)
		}
	}()

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)
	sig := <-sigCh
	log.Printf("received signal %s, shutting down gracefully", sig)

	shutdownCtx, shutdownCancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer shutdownCancel()
	cancel()

	if err := apiServer.Stop(shutdownCtx); err != nil {
		log.Printf("control api shutdown error: %v", err)
	}
	if err := manager.StopAll(); err != nil {
		log.Printf("hub manager shutdown error: %v", err)
	}
	log.Println("nknotd exited cleanly")
}
