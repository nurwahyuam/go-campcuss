// Command server runs the Go Campcuss API (and serves the built frontend if present).
package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os/signal"
	"syscall"
	"time"
	_ "time/tzdata" // embed tz database so TZ_NAME works on minimal images

	"gocampcuss/internal/config"
	"gocampcuss/internal/httpapi"
	"gocampcuss/internal/store"
)

func openPersister(cfg config.Config) (store.Persister, error) {
	switch cfg.DBDriver {
	case "mysql":
		db, err := openMySQL(cfg)
		if err != nil {
			return nil, err
		}
		p, err := store.NewMySQL(db)
		if err != nil {
			_ = db.Close()
			return nil, err
		}
		return p, nil
	case "json":
		log.Printf("database: file JSON %s (hanya untuk demo/test)", cfg.DataFile)
		return store.NewJSONFile(cfg.DataFile), nil
	default:
		return nil, fmt.Errorf("DB_DRIVER %q tidak dikenal (pilih mysql atau json)", cfg.DBDriver)
	}
}

func main() {
	cfg := config.Load()

	persister, err := openPersister(cfg)
	if err != nil {
		log.Fatal(err)
	}
	st, err := store.OpenWith(persister)
	if err != nil {
		log.Fatal(err)
	}

	api := httpapi.New(st, cfg)
	api.Seed()

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	go api.RunHousekeeping(ctx)

	srv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           api.Handler(),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		IdleTimeout:       120 * time.Second,
		// no WriteTimeout: SSE connections are long-lived (per-request deadlines are used instead)
	}
	go func() {
		log.Printf("Go Campcuss API listening on %s", srv.Addr)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatal(err)
		}
	}()

	<-ctx.Done()
	log.Println("shutting down...")
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = srv.Shutdown(shutdownCtx)
	st.Close()
}
