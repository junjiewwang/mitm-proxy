.PHONY: build test clean release lint vet cover cover-func cover-html start stop restart status

BINARY_NAME := mitm-proxy
MAIN_PATH   := ./cmd/mitm-proxy
BIN_DIR     := bin
PID_FILE    := .mitm-proxy.pid
LOG_FILE    := mitm-proxy.log
VERSION     := $(shell git describe --tags --always --dirty 2>/dev/null || echo "dev")
BUILD_TIME  := $(shell date -u '+%Y-%m-%dT%H:%M:%SZ')
LDFLAGS     := -ldflags "-s -w -X main.version=$(VERSION) -X main.buildTime=$(BUILD_TIME)"
GOFLAGS     := -trimpath

# === 构建 ===

build:
	@mkdir -p $(BIN_DIR)
	go build $(GOFLAGS) $(LDFLAGS) -o $(BIN_DIR)/$(BINARY_NAME) $(MAIN_PATH)

run:
	go run $(MAIN_PATH)

build-linux:
	@mkdir -p $(BIN_DIR)
	GOOS=linux GOARCH=amd64 go build $(GOFLAGS) $(LDFLAGS) -o $(BIN_DIR)/$(BINARY_NAME)-linux-amd64 $(MAIN_PATH)

build-darwin:
	@mkdir -p $(BIN_DIR)
	GOOS=darwin GOARCH=arm64 go build $(GOFLAGS) $(LDFLAGS) -o $(BIN_DIR)/$(BINARY_NAME)-darwin-arm64 $(MAIN_PATH)

build-all: build-linux build-darwin

# === 测试 ===

test:
	go test -v -race -count=1 ./...

test-short:
	go test -short ./...

bench:
	go test -bench=. -benchmem -run=^$$ ./rule/ ./core/...

# === 覆盖率 ===

COVER_PROFILE := coverage.out

cover:
	go test -race -count=1 -covermode=atomic -coverprofile=$(COVER_PROFILE) ./...
	@echo ""
	@echo "=== 各包覆盖率 ==="
	@go tool cover -func=$(COVER_PROFILE) | tail -1

cover-func: cover
	@echo ""
	@echo "=== 逐函数覆盖率 ==="
	@go tool cover -func=$(COVER_PROFILE)

cover-html: cover
	go tool cover -html=$(COVER_PROFILE) -o coverage.html
	@echo "报告已生成：coverage.html"

# === 代码质量 ===

vet:
	go vet ./...

lint: vet
	@echo "=== Build check ==="
	go build ./...
	@echo "=== Sensitive info scan ==="
	@! grep -rEn "(cloud\.tencent\.com|1500000|700001|251005942|9\.223|\.woa\.com)" \
		--include="*.go" --include="*.yaml" --include="*.md" \
		| grep -v ".rules" | grep -v "docs/" | grep -v "examples/" | grep -v "Makefile" | grep -v ".gitignore" \
		&& echo "PASS: No sensitive info found" || echo "WARNING: Sensitive info detected (review above)"

# === 清理 ===

clean:
	rm -rf $(BIN_DIR)
	rm -rf dist/
	rm -f $(COVER_PROFILE) coverage.html
	rm -f $(PID_FILE) $(LOG_FILE)

# === 进程管理 ===

# 通用停止/状态宏：$(1)=pidfile $(2)=显示名
define svc-stop
	@if [ -f $(1) ]; then \
		pid=$$(cat $(1)); \
		if kill -0 $$pid 2>/dev/null; then \
			kill $$pid && echo "$(2) stopped (pid $$pid)"; \
			for i in $$(seq 1 20); do kill -0 $$pid 2>/dev/null || break; sleep 0.25; done; \
		else \
			echo "$(2) process $$pid not running, cleaning pid file"; \
		fi; \
		rm -f $(1); \
	else \
		echo "$(2) not running (no pid file)"; \
	fi
endef

define svc-status
	@if [ -f $(1) ] && kill -0 $$(cat $(1)) 2>/dev/null; then \
		echo "$(2) running (pid $$(cat $(1)))"; \
	else \
		echo "$(2) not running"; \
	fi
endef

# start 后台启动 18081 浏览器代理（编译后 nohup 运行，pid 写入 PID_FILE）
start:
	@if [ -f $(PID_FILE) ] && kill -0 $$(cat $(PID_FILE)) 2>/dev/null; then \
		echo "mitm-proxy already running (pid $$(cat $(PID_FILE)))"; \
	else \
		$(MAKE) build; \
		nohup $(BIN_DIR)/$(BINARY_NAME) config.yaml > $(LOG_FILE) 2>&1 & \
		echo $$! > $(PID_FILE); \
		sleep 1; \
		if kill -0 $$(cat $(PID_FILE)) 2>/dev/null; then \
			echo "mitm-proxy started (pid $$(cat $(PID_FILE))), log: $(LOG_FILE)"; \
		else \
			echo "mitm-proxy failed to start; tail of $(LOG_FILE):"; tail -20 $(LOG_FILE); rm -f $(PID_FILE); exit 1; \
		fi; \
	fi

stop:
	$(call svc-stop,$(PID_FILE),mitm-proxy)

restart: stop start

status:
	$(call svc-status,$(PID_FILE),mitm-proxy)

# === 发布 ===

release: lint test build-all
	@echo "Release artifacts:"
	@ls -lh $(BIN_DIR)/$(BINARY_NAME)-*

# === 帮助 ===

help:
	@echo "Available targets:"
	@echo "  build       - Build binary for current platform"
	@echo "  build-all   - Cross-compile for linux/amd64 + darwin/arm64"
	@echo "  run         - Run proxy directly"
	@echo "  test        - Run all tests with race detector"
	@echo "  cover       - Run tests with coverage, print the total"
	@echo "  cover-func  - Coverage broken down per function"
	@echo "  cover-html  - Generate coverage.html and open-able report"
	@echo "  bench       - Run benchmarks (rule matching, JS scripts)"
	@echo "  vet         - Run go vet"
	@echo "  lint        - Full lint (build + vet + sensitive scan)"
	@echo "  clean       - Remove build artifacts"
	@echo "  release     - Lint + test + build-all"
	@echo "  install-ca  - Install CA cert into system trust store"
	@echo "  start       - Build & run 18081 proxy in background (nohup)"
	@echo "  stop        - Stop background proxy"
	@echo "  restart     - stop + start"
	@echo "  status      - Show proxy process status"
	@echo ""
	@echo "Quick start:"
	@echo "  make install-ca  # First time: install & trust CA certificate"
	@echo "  make run          # Start proxy"

# === CA 证书安装 ===
install-ca:
	@if [ ! -f certs/ca.crt ]; then \
		echo "No CA cert found, generating..."; \
		rm -rf certs/ 2>/dev/null; \
		go run $(MAIN_PATH) & \
		TMP_PID=$$!; \
		sleep 2; \
		kill $$TMP_PID 2>/dev/null; \
		wait $$TMP_PID 2>/dev/null; \
	fi
	@echo "Installing CA certificate..."
	@case $$(uname) in \
		Darwin) \
			sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain certs/ca.crt; \
			echo "✅ CA installed (Chrome + Firefox on macOS)"; \
			;; \
		Linux) \
			sudo cp certs/ca.crt /usr/local/share/ca-certificates/mitm-proxy.crt 2>/dev/null && sudo update-ca-certificates 2>/dev/null; \
			echo "✅ CA installed (system, Chrome). Firefox needs manual import: about:preferences#privacy → Certificates → View → Import certs/ca.crt"; \
			;; \
		*) echo "Unsupported OS, manually import certs/ca.crt into your browser";; \
	esac
	@echo "  lint        - Full lint (build + vet + sensitive scan)"
	@echo "  clean       - Remove build artifacts"
	@echo "  release     - Lint + test + build-all"
