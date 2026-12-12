package main

import (
	"database/sql"
	"fmt"
	"log"
	"regexp"
	"time"

	"github.com/go-sql-driver/mysql"

	"gocampcuss/internal/config"
)

var dbNameRe = regexp.MustCompile(`^[A-Za-z0-9_]{1,64}$`)

// dsn builds the connection string. parseTime and loc=UTC are required by the store.
func dsn(cfg config.Config, dbName string) string {
	if cfg.DBDSN != "" {
		return cfg.DBDSN
	}
	c := mysql.NewConfig()
	c.User = cfg.DBUser
	c.Passwd = cfg.DBPassword
	c.Net = "tcp"
	c.Addr = cfg.DBHost + ":" + cfg.DBPort
	c.DBName = dbName
	c.ParseTime = true
	c.Loc = time.UTC
	c.Collation = "utf8mb4_unicode_ci"
	c.Params = map[string]string{"charset": "utf8mb4"}
	return c.FormatDSN()
}

// openMySQL connects (waiting up to ~30s for the server to come up) and, for
// local development, creates the database when it does not exist yet.
func openMySQL(cfg config.Config) (*sql.DB, error) {
	if cfg.DBDSN == "" && !dbNameRe.MatchString(cfg.DBName) {
		return nil, fmt.Errorf("DB_NAME %q tidak valid (hanya huruf, angka, underscore)", cfg.DBName)
	}
	if cfg.DBAutoCreate && cfg.DBDSN == "" {
		admin, err := sql.Open("mysql", dsn(cfg, ""))
		if err != nil {
			return nil, err
		}
		defer admin.Close()
		if err := waitFor(admin, cfg); err != nil {
			return nil, err
		}
		q := fmt.Sprintf("CREATE DATABASE IF NOT EXISTS `%s` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci", cfg.DBName)
		if _, err := admin.Exec(q); err != nil {
			return nil, fmt.Errorf("membuat database %q: %w (buat manual atau set DB_AUTO_CREATE=0)", cfg.DBName, err)
		}
	}
	db, err := sql.Open("mysql", dsn(cfg, cfg.DBName))
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(5)
	db.SetMaxIdleConns(2)
	db.SetConnMaxLifetime(30 * time.Minute)
	if err := waitFor(db, cfg); err != nil {
		_ = db.Close()
		return nil, err
	}
	if cfg.DBDSN == "" {
		log.Printf("database: MySQL %s:%s/%s", cfg.DBHost, cfg.DBPort, cfg.DBName)
	} else {
		log.Printf("database: MySQL (DB_DSN)")
	}
	return db, nil
}

func waitFor(db *sql.DB, cfg config.Config) error {
	var err error
	for i := 0; i < 30; i++ {
		if err = db.Ping(); err == nil {
			return nil
		}
		if i == 0 {
			log.Printf("menunggu MySQL di %s:%s ... (%v)", cfg.DBHost, cfg.DBPort, err)
		}
		time.Sleep(time.Second)
	}
	return fmt.Errorf("tidak bisa terhubung ke MySQL di %s:%s sebagai user %q: %w\n"+
		"Pastikan MySQL/MariaDB berjalan dan DB_USER/DB_PASSWORD benar (lihat docs/DATABASE.md)",
		cfg.DBHost, cfg.DBPort, cfg.DBUser, err)
}
