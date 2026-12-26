//go:build windows

package shell

import (
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
)

func revealPlatform(absPath string, isDir bool) error {
	winPath := strings.ReplaceAll(filepath.Clean(absPath), "/", `\`)
	winPath = strings.ReplaceAll(winPath, `"`, "")

	cmd := exec.Command("explorer.exe")
	if isDir {
		cmd.SysProcAttr = &syscall.SysProcAttr{
			CmdLine: `explorer.exe "` + winPath + `"`,
		}
	} else {
		// Pass /select,"<path>" verbatim via CmdLine so paths with spaces or commas work reliably.
		cmd.SysProcAttr = &syscall.SysProcAttr{
			CmdLine: `explorer.exe /select,"` + winPath + `"`,
		}
	}
	// explorer.exe often exits with code 1 even on success; start and reap asynchronously.
	return startAndReap(cmd)
}
