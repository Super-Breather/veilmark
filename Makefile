GOPATH_BIN := $(shell go env GOPATH)/bin
WAILS_ENV := PATH="$(GOPATH_BIN):$(PATH)" GOFLAGS="-trimpath"
WAILS_FLAGS := -skipbindings -trimpath -ldflags "-s -w"
MAC_PLATFORM ?= darwin/arm64

.PHONY: all build-mac build-win build-linux install-mac clean

all: build-mac build-win

build-mac:
	rm -rf "build/bin/轻印.app" "build/bin/veilmark.app"
	$(WAILS_ENV) wails build $(WAILS_FLAGS) -platform $(MAC_PLATFORM)
	[ -d "build/bin/veilmark.app" ] && mv "build/bin/veilmark.app" "build/bin/轻印.app" || true
	codesign --force --deep --sign - "build/bin/轻印.app"
	rm -rf frontend/wailsjs

build-win:
	$(WAILS_ENV) CGO_ENABLED=0 wails build $(WAILS_FLAGS) -platform windows/amd64 -o "轻印-windows-amd64.exe"
	rm -rf frontend/wailsjs

build-linux:
	$(WAILS_ENV) wails build $(WAILS_FLAGS) -platform linux/amd64 -o "轻印-linux-amd64"
	rm -rf frontend/wailsjs

install-mac:
	rm -rf "/Applications/轻印.app" && cp -R "build/bin/轻印.app" "/Applications/轻印.app" && codesign --force --deep --sign - "/Applications/轻印.app"

clean:
	rm -rf build/bin dist
