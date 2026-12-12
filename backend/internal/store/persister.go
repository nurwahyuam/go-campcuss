package store

import "gocampcuss/internal/domain"

// Persister is the durable backend behind the in-memory Store.
//
// The Store keeps the working set in memory (guarded by Store.Mu) and asks the
// Persister to load it once at startup and to write changes in the background.
type Persister interface {
	// Load reads everything that was saved before. An empty database must
	// return an empty (non-nil) *domain.DB, not an error.
	Load() (*domain.DB, error)

	// Prepare is called with the Store read lock held. It must copy whatever it
	// needs from db and return a commit function that performs the actual I/O
	// without touching db again (the lock is released before commit runs).
	// It returns a nil commit function when there is nothing to write.
	Prepare(db *domain.DB) (commit func() error, err error)

	// Close releases resources (database connections, file handles).
	Close() error
}
