package main

import (
	"embed"
	"encoding/json"
	"fmt"
	"os"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	"github.com/wailsapp/wails/v2/pkg/options/mac"

	"watermark/internal/imaging"
)

//go:embed frontend/index.html frontend/styles.css frontend/app.js
var assets embed.FS

func main() {
	if len(os.Args) >= 3 && os.Args[1] == "--cli-verify" {
		inputImage := os.Args[2]
		text := "仅限办理业务，他用无效"
		if len(os.Args) >= 4 {
			text = os.Args[3]
		}
		res, err := imaging.GenerateWatermarks(imaging.WatermarkRequest{
			Paths:       []string{inputImage},
			Text:        text,
			Mode:        "tile",
			JPEGQuality: 92,
		})
		if err != nil {
			fmt.Fprintf(os.Stderr, "cli-verify failed: %v\n", err)
			os.Exit(1)
		}
		enc := json.NewEncoder(os.Stdout)
		enc.SetIndent("", "  ")
		if err := enc.Encode(res); err != nil {
			fmt.Fprintf(os.Stderr, "encode result failed: %v\n", err)
			os.Exit(1)
		}
		os.Exit(0)
	}

	app := NewApp()
	err := wails.Run(&options.App{
		Title:            "轻印",
		Width:            540,
		Height:           700,
		MinWidth:         480,
		MinHeight:        620,
		AssetServer:      &assetserver.Options{Assets: assets},
		BackgroundColour: options.NewRGB(246, 245, 242),
		OnStartup:        app.startup,
		Bind:             []interface{}{app},
		DragAndDrop: &options.DragAndDrop{
			EnableFileDrop: true,
		},
		Mac: &mac.Options{
			TitleBar: mac.TitleBarDefault(),
			About: &mac.AboutInfo{
				Title:   "轻印",
				Message: "本地离线轻水印工具",
			},
		},
	})
	if err != nil {
		fmt.Fprintf(os.Stderr, "wails run failed: %v\n", err)
		os.Exit(1)
	}
}
