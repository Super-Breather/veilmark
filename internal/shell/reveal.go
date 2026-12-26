package shell

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

// RevealInFolder opens the platform file manager and highlights targetPath when it is a file.
// If the target file no longer exists, it falls back to opening its parent directory.
func RevealInFolder(targetPath string) error {
	p := strings.TrimSpace(targetPath)
	if p == "" {
		return errors.New("目标路径为空")
	}

	absPath, err := filepath.Abs(p)
	if err != nil {
		absPath = filepath.Clean(p)
	}

	info, statErr := os.Stat(absPath)
	if statErr != nil {
		parent := filepath.Dir(absPath)
		if pInfo, pErr := os.Stat(parent); pErr == nil && pInfo.IsDir() {
			return revealPlatform(parent, true)
		}
		return fmt.Errorf("目标路径不存在: %w", statErr)
	}

	return revealPlatform(absPath, info.IsDir())
}

func startAndReap(cmd *exec.Cmd) error {
	if err := cmd.Start(); err != nil {
		return err
	}
	go func() {
		_ = cmd.Wait()
	}()
	return nil
}
