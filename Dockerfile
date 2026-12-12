# --- frontend ---
FROM node:22-alpine AS web
WORKDIR /w
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# --- backend ---
FROM golang:1.24-alpine AS api
WORKDIR /b
COPY backend/ ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /server ./cmd/server

# --- runtime ---
FROM alpine:3.20
RUN adduser -D -u 10001 app && mkdir -p /app/data && chown app /app/data
WORKDIR /app
COPY --from=api /server /app/server
COPY --from=web /w/dist /app/dist
ENV STATIC_DIR=/app/dist DATA_FILE=/app/data/db.json PORT=8080
USER app
VOLUME /app/data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8080/api/health || exit 1
CMD ["/app/server"]
