.DEFAULT_GOAL := help
.PHONY: help install deps dev-api dev-web build test lint run docker clean

help: ## Tampilkan daftar perintah
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-10s\033[0m %s\n", $$1, $$2}'

install: ## Install dependensi frontend
	cd frontend && npm install

deps: ## Unduh driver MySQL Go (sekali saja; memperbarui go.mod dan go.sum)
	cd backend && go get github.com/go-sql-driver/mysql@v1.8.1 && go mod tidy

dev-api: ## Jalankan API Go (http://localhost:8080)
	cd backend && go run ./cmd/server

dev-web: ## Jalankan frontend dengan hot reload (http://localhost:5173)
	cd frontend && npm run dev

build: ## Build frontend dan binary backend (hasil: backend/bin/server)
	cd frontend && npm run build
	cd backend && go build -o bin/server ./cmd/server

run: build ## Build lalu jalankan satu server yang menyajikan frontend + API
	cd backend && ./bin/server

test: ## Jalankan semua test (Go dengan -race, dan Vitest)
	cd backend && go test -race ./...
	cd frontend && npm test

lint: ## Cek format dan vet Go
	cd backend && test -z "$$(gofmt -l .)" || (gofmt -l . && exit 1)
	cd backend && go vet ./...

docker: ## Build image Docker
	docker build -t gocampcuss .

clean: ## Hapus artefak build
	rm -rf backend/bin backend/data frontend/dist
