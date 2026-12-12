package store

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"

	"gocampcuss/internal/domain"
)

// JSONFile persists the whole database as one JSON file using atomic
// write-then-rename. It needs no external services and is used by the tests
// and for quick demos (DB_DRIVER=json).
type JSONFile struct {
	path string
}

// NewJSONFile returns a Persister that stores everything in path.
func NewJSONFile(path string) *JSONFile { return &JSONFile{path: path} }

// Load implements Persister.
func (j *JSONFile) Load() (*domain.DB, error) {
	if err := os.MkdirAll(filepath.Dir(j.path), 0o755); err != nil {
		return nil, err
	}
	b, err := os.ReadFile(j.path)
	switch {
	case err == nil:
		var db domain.DB
		if err := json.Unmarshal(b, &db); err != nil {
			return nil, errors.New("data file corrupt: " + err.Error())
		}
		return &db, nil
	case errors.Is(err, os.ErrNotExist):
		return &domain.DB{}, nil
	default:
		return nil, err
	}
}

// Prepare implements Persister.
func (j *JSONFile) Prepare(db *domain.DB) (func() error, error) {
	b, err := json.Marshal(db)
	if err != nil {
		return nil, err
	}
	return func() error {
		tmp := j.path + ".tmp"
		if err := os.WriteFile(tmp, b, 0o600); err != nil {
			return err
		}
		return os.Rename(tmp, j.path)
	}, nil
}

// Close implements Persister.
func (j *JSONFile) Close() error { return nil }
