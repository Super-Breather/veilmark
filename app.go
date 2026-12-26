package main

import (
	"context"

	"github.com/wailsapp/wails/v2/pkg/runtime"

	"watermark/internal/imaging"
	"watermark/internal/shell"
)

// App exposes backend bindings to the Wails WebView frontend.
type App struct {
	ctx context.Context
}

// NewApp creates a new App instance.
func NewApp() *App {
	return &App{}
}

func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
}

var imageFileFilters = []runtime.FileFilter{
	{
		DisplayName: "图片文件 (*.jpg, *.png, *.webp, *.bmp, *.gif, *.tiff)",
		Pattern:     "*.jpg;*.JPG;*.jpeg;*.JPEG;*.png;*.PNG;*.webp;*.WEBP;*.bmp;*.BMP;*.gif;*.GIF;*.tif;*.TIF;*.tiff;*.TIFF",
	},
}

// SelectImages opens a native multi-file picker for supported image types.
func (a *App) SelectImages() (imaging.LoadResult, error) {
	paths, err := runtime.OpenMultipleFilesDialog(a.ctx, runtime.OpenDialogOptions{
		Title:   "选择照片",
		Filters: imageFileFilters,
	})
	if err != nil {
		return imaging.LoadResult{}, err
	}
	if len(paths) == 0 {
		return imaging.LoadResult{Images: []imaging.ImageInfo{}}, nil
	}
	return a.LoadImages(paths)
}

// SelectSingleImage opens a native single-file picker to replace the active photo.
func (a *App) SelectSingleImage() (imaging.LoadResult, error) {
	path, err := runtime.OpenFileDialog(a.ctx, runtime.OpenDialogOptions{
		Title:   "更换照片",
		Filters: imageFileFilters,
	})
	if err != nil {
		return imaging.LoadResult{}, err
	}
	if path == "" {
		return imaging.LoadResult{Images: []imaging.ImageInfo{}}, nil
	}
	return a.LoadImages([]string{path})
}

// LoadImages inspects image files or top-level images inside folders and returns preview payloads.
func (a *App) LoadImages(paths []string) (imaging.LoadResult, error) {
	return imaging.LoadImages(paths)
}

// GenerateWatermarks composites full-resolution watermarks onto the selected photos.
func (a *App) GenerateWatermarks(req imaging.WatermarkRequest) (imaging.GenerateResult, error) {
	return imaging.GenerateWatermarks(req)
}

// RevealInFolder opens the OS file manager and highlights targetPath when supported.
func (a *App) RevealInFolder(targetPath string) error {
	return shell.RevealInFolder(targetPath)
}
