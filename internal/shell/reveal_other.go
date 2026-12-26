//go:build !windows

package shell

import (
	"context"
	"net/url"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

func revealPlatform(absPath string, isDir bool) error {
	if runtime.GOOS == "darwin" {
		if isDir {
			return exec.Command("open", absPath).Run()
		}
		return exec.Command("open", "-R", absPath).Run()
	}

	// Linux and other Unix desktops: try org.freedesktop.FileManager1 first, then xdg-open.
	if !isDir {
		// Escape commas because dbus-send splits array:string items on ','.
		fileURI := strings.ReplaceAll((&url.URL{Scheme: "file", Path: absPath}).String(), ",", "%2C")
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		cmd := exec.CommandContext(
			ctx,
			"dbus-send",
			"--session",
			"--print-reply",
			"--dest=org.freedesktop.FileManager1",
			"--type=method_call",
			"/org/freedesktop/FileManager1",
			"org.freedesktop.FileManager1.ShowItems",
			"array:string:"+fileURI,
			"string:",
		)
		if err := cmd.Run(); err == nil {
			return nil
		}
	}

	dirPath := absPath
	if !isDir {
		dirPath = filepath.Dir(absPath)
	}
	return startAndReap(exec.Command("xdg-open", dirPath))
}
