// Package config loads runtime configuration from environment variables.
package config

import (
	"os"
	"time"
)

// Config holds every setting the server needs at startup.
type Config struct {
	Port string

	// DBDriver selects the storage backend: "mysql" (default) or "json".
	DBDriver     string
	DBHost       string
	DBPort       string
	DBUser       string
	DBPassword   string
	DBName       string
	DBDSN        string // optional full DSN; overrides the individual DB_* settings
	DBAutoCreate bool   // CREATE DATABASE IF NOT EXISTS on start (handy for local dev)
	DataFile     string // only used when DBDriver is "json"

	StaticDir     string
	CORSOrigin    string
	AdminEmail    string
	AdminPassword string
	SeedDemo      bool
	TZName        string
}

// Env returns the environment variable k, or d when it is unset or empty.
func Env(k, d string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return d
}

// Load reads the configuration from the environment, applying defaults.
func Load() Config {
	return Config{
		Port:          Env("PORT", "8080"),
		DBDriver:      Env("DB_DRIVER", "mysql"),
		DBHost:        Env("DB_HOST", "127.0.0.1"),
		DBPort:        Env("DB_PORT", "3306"),
		DBUser:        Env("DB_USER", "root"),
		DBPassword:    os.Getenv("DB_PASSWORD"),
		DBName:        Env("DB_NAME", "gocampcuss"),
		DBDSN:         os.Getenv("DB_DSN"),
		DBAutoCreate:  Env("DB_AUTO_CREATE", "1") != "0",
		DataFile:      Env("DATA_FILE", "data/db.json"),
		StaticDir:     Env("STATIC_DIR", "../frontend/dist"),
		CORSOrigin:    Env("CORS_ORIGIN", "*"),
		AdminEmail:    Env("ADMIN_EMAIL", "admin@campcuss.id"),
		AdminPassword: Env("ADMIN_PASSWORD", "Admin#12345"),
		SeedDemo:      Env("SEED_DEMO", "1") != "0",
		TZName:        Env("TZ_NAME", "Asia/Jakarta"),
	}
}

// Location resolves TZName, falling back to UTC.
func (c Config) Location() *time.Location {
	loc, err := time.LoadLocation(c.TZName)
	if err != nil {
		return time.UTC
	}
	return loc
}
