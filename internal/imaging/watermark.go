package imaging

import (
	"bytes"
	"encoding/base64"
	"errors"
	"fmt"
	"image"
	stdDraw "image/draw"
	"image/jpeg"
	"image/png"
	"math"
	"os"
	"path/filepath"
	"strings"

	"github.com/spf13/cast"
	xdraw "golang.org/x/image/draw"
	"golang.org/x/image/math/f64"
)

const (
	defaultStampRefShort = 1600
	defaultTileGap       = 1.35
	defaultTileAngle     = -30.0
	defaultMarginRatio   = 0.035
	defaultJPEGQuality   = 92
)

// WatermarkRequest defines the full-resolution watermark generation parameters.
type WatermarkRequest struct {
	Paths         []string `json:"paths"`
	Text          string   `json:"text"`
	Mode          string   `json:"mode"`          // "tile" | "corner"
	Position      string   `json:"position"`      // "bottom-right" | "bottom-left" | "top-right" | "top-left" | "center"
	StampDataURL  string   `json:"stampDataUrl"`
	StampRefShort int      `json:"stampRefShort"` // default 1600
	StampRawW     int      `json:"stampRawW"`     // unrotated stamp width at StampRefShort
	StampRawH     int      `json:"stampRawH"`     // unrotated stamp height at StampRefShort
	TileGap       float64  `json:"tileGap"`       // default 1.35
	TileAngle     *float64 `json:"tileAngle"`     // default -30 deg
	MarginRatio   float64  `json:"marginRatio"`   // default 0.035
	OutputDir     string   `json:"outputDir"`
	JPEGQuality   int      `json:"jpegQuality"`   // default 92
}

// GeneratedFile describes a single output photo produced by GenerateWatermarks.
type GeneratedFile struct {
	SourcePath string `json:"sourcePath"`
	OutputPath string `json:"outputPath"`
	OutputName string `json:"outputName"`
	Width      int    `json:"width"`
	Height     int    `json:"height"`
}

// GenerateResult summarizes a completed or partially completed watermark generation batch.
type GenerateResult struct {
	Files       []GeneratedFile `json:"files"`
	FailedNames []string        `json:"failedNames"`
	OutputDir   string          `json:"outputDir"`
	FirstFile   string          `json:"firstFile"`
}

// GenerateWatermarks renders full-resolution watermarked copies for all requested images
// without ever overwriting source files.
func GenerateWatermarks(req WatermarkRequest) (GenerateResult, error) {
	if len(req.Paths) == 0 {
		return GenerateResult{}, errors.New("请先选择至少一张照片")
	}
	if strings.TrimSpace(req.StampDataURL) == "" && strings.TrimSpace(req.Text) == "" {
		return GenerateResult{}, errors.New("请输入水印文字")
	}

	normalizeRequest(&req)

	baseStamp, rawW, rawH, effectiveRefShort, err := resolveBaseStamp(req)
	if err != nil {
		return GenerateResult{}, err
	}
	req.StampRefShort = effectiveRefShort

	files := make([]GeneratedFile, 0, len(req.Paths))
	failedNames := make([]string, 0)
	var firstErr error

	for _, rawPath := range req.Paths {
		trimmedPath := strings.TrimSpace(rawPath)
		if trimmedPath == "" {
			continue
		}
		srcPath, err := filepath.Abs(trimmedPath)
		if err != nil {
			srcPath = filepath.Clean(trimmedPath)
		}

		srcImg, _, err := DecodeUpright(srcPath)
		if err != nil {
			failedNames = append(failedNames, filepath.Base(srcPath))
			if firstErr == nil {
				firstErr = fmt.Errorf("无法读取照片 %s: %w", filepath.Base(srcPath), err)
			}
			continue
		}

		canvas := toRGBA(srcImg)
		applyWatermark(canvas, baseStamp, rawW, rawH, req)

		outPath, err := saveWatermarkedImage(canvas, srcPath, req.OutputDir, req.JPEGQuality)
		if err != nil {
			failedNames = append(failedNames, filepath.Base(srcPath))
			if firstErr == nil {
				firstErr = fmt.Errorf("保存 %s 失败: %w", filepath.Base(srcPath), err)
			}
			continue
		}

		b := canvas.Bounds()
		files = append(files, GeneratedFile{
			SourcePath: srcPath,
			OutputPath: outPath,
			OutputName: filepath.Base(outPath),
			Width:      b.Dx(),
			Height:     b.Dy(),
		})
	}

	if len(files) == 0 {
		if firstErr != nil {
			return GenerateResult{}, firstErr
		}
		return GenerateResult{}, errors.New("请先选择至少一张照片")
	}

	outDir := req.OutputDir
	firstFile := ""
	if len(files) > 0 {
		firstFile = files[0].OutputPath
		if outDir == "" {
			outDir = filepath.Dir(firstFile)
		}
	}

	return GenerateResult{
		Files:       files,
		FailedNames: failedNames,
		OutputDir:   outDir,
		FirstFile:   firstFile,
	}, nil
}

func normalizeRequest(req *WatermarkRequest) {
	if req.Mode != "corner" {
		req.Mode = "tile"
	}
	if req.Position == "" {
		req.Position = "bottom-right"
	}
	if req.StampRefShort <= 0 {
		req.StampRefShort = defaultStampRefShort
	}
	if req.TileGap <= 0 {
		req.TileGap = defaultTileGap
	}
	if req.TileAngle == nil {
		ang := defaultTileAngle
		req.TileAngle = &ang
	}
	if req.MarginRatio <= 0 {
		req.MarginRatio = defaultMarginRatio
	}
	if req.JPEGQuality <= 0 || req.JPEGQuality > 100 {
		req.JPEGQuality = defaultJPEGQuality
	}
	req.OutputDir = strings.TrimSpace(req.OutputDir)
}

func resolveBaseStamp(req WatermarkRequest) (*image.NRGBA, int, int, int, error) {
	if strings.TrimSpace(req.StampDataURL) != "" {
		stamp, err := decodeStampDataURL(req.StampDataURL)
		if err != nil {
			return nil, 0, 0, 0, err
		}
		rawW := req.StampRawW
		rawH := req.StampRawH
		if rawW <= 0 {
			rawW = stamp.Bounds().Dx()
		}
		if rawH <= 0 {
			rawH = stamp.Bounds().Dy()
		}
		return stamp, rawW, rawH, req.StampRefShort, nil
	}
	stamp, rawW, rawH, effectiveRef := renderFallbackStamp(strings.TrimSpace(req.Text), req.Mode, req.StampRefShort)
	return stamp, rawW, rawH, effectiveRef, nil
}

func decodeStampDataURL(dataURL string) (*image.NRGBA, error) {
	payload := strings.TrimSpace(dataURL)
	if idx := strings.Index(payload, ","); idx >= 0 {
		payload = payload[idx+1:]
	}
	raw, err := base64.StdEncoding.DecodeString(payload)
	if err != nil {
		return nil, fmt.Errorf("解码水印印章失败: %w", err)
	}
	img, err := png.Decode(bytes.NewReader(raw))
	if err != nil {
		img, _, err = image.Decode(bytes.NewReader(raw))
		if err != nil {
			return nil, fmt.Errorf("解析水印印章图像失败: %w", err)
		}
	}
	return toNRGBA(img), nil
}

func applyWatermark(canvas *image.RGBA, baseStamp *image.NRGBA, rawW, rawH int, req WatermarkRequest) {
	sr := baseStamp.Bounds()
	if sr.Empty() {
		return
	}
	w := canvas.Bounds().Dx()
	h := canvas.Bounds().Dy()
	shortEdge := min(w, h)
	scale := float64(shortEdge) / float64(req.StampRefShort)

	if req.Mode == "corner" {
		sw := max(1, int(math.Round(float64(sr.Dx())*scale)))
		sh := max(1, int(math.Round(float64(sr.Dy())*scale)))
		margin := int(math.Round(float64(shortEdge) * req.MarginRatio))
		maxW := max(1, w-2*margin)
		if sw > maxW {
			ratio := float64(maxW) / float64(sw)
			sw = max(1, int(math.Round(float64(sw)*ratio)))
			sh = max(1, int(math.Round(float64(sh)*ratio)))
		}
		maxH := max(1, h-2*margin)
		if sh > maxH {
			ratio := float64(maxH) / float64(sh)
			sw = max(1, int(math.Round(float64(sw)*ratio)))
			sh = max(1, int(math.Round(float64(sh)*ratio)))
		}

		scaled := scaleStamp(baseStamp, sw, sh)
		var x0, y0 int
		switch req.Position {
		case "bottom-left":
			x0 = margin
			y0 = h - margin - sh
		case "top-right":
			x0 = w - margin - sw
			y0 = margin
		case "top-left":
			x0 = margin
			y0 = margin
		case "center":
			x0 = (w - sw) / 2
			y0 = (h - sh) / 2
		default: // "bottom-right"
			x0 = w - margin - sw
			y0 = h - margin - sh
		}
		stdDraw.Draw(canvas, image.Rect(x0, y0, x0+sw, y0+sh), scaled, image.Point{}, stdDraw.Over)
		return
	}

	// Tile mode: composite the unrotated compact stamp directly onto the canvas via
	// affine transform so long text on high-res photos never allocates a huge rotated stamp.
	angleDeg := defaultTileAngle
	if req.TileAngle != nil {
		angleDeg = *req.TileAngle
	}
	rad := angleDeg * math.Pi / 180.0
	cosA := math.Cos(rad)
	sinA := math.Sin(rad)
	absCos := math.Abs(cosA)
	absSin := math.Abs(sinA)

	stampW := float64(sr.Dx())
	stampH := float64(sr.Dy())
	scaledW := stampW * scale
	scaledH := stampH * scale

	scaledRawW := float64(rawW) * scale
	scaledRawH := float64(rawH) * scale
	stepU := math.Max(1, scaledRawW+scaledRawH*1.8*req.TileGap)
	stepV := math.Max(1, scaledRawH*2.4*req.TileGap)

	canvasHalfU := (float64(w)/2.0)*absCos + (float64(h)/2.0)*absSin
	canvasHalfV := (float64(w)/2.0)*absSin + (float64(h)/2.0)*absCos
	limitU := canvasHalfU + scaledW/2.0
	limitV := canvasHalfV + scaledH/2.0

	maxRow := int(math.Ceil(limitV/stepV)) + 1
	maxCol := int(math.Ceil((limitU+stepU/2.0)/stepU)) + 1

	rotHalfW := (scaledW*absCos + scaledH*absSin) / 2.0
	rotHalfH := (scaledW*absSin + scaledH*absCos) / 2.0

	centerX := float64(w) / 2.0
	centerY := float64(h) / 2.0
	hx := float64(sr.Min.X) + stampW/2.0
	hy := float64(sr.Min.Y) + stampH/2.0

	a := scale * cosA
	b := -scale * sinA
	c := scale * sinA
	d := scale * cosA

	for row := -maxRow; row <= maxRow; row++ {
		v := float64(row) * stepV
		if math.Abs(v) > limitV {
			continue
		}
		staggerU := 0.0
		if row%2 != 0 {
			staggerU = stepU / 2.0
		}
		for col := -maxCol; col <= maxCol; col++ {
			u := float64(col)*stepU + staggerU
			if math.Abs(u) > limitU {
				continue
			}
			cx := centerX + u*cosA - v*sinA
			cy := centerY + u*sinA + v*cosA
			if cx+rotHalfW <= 0 || cx-rotHalfW >= float64(w) || cy+rotHalfH <= 0 || cy-rotHalfH >= float64(h) {
				continue
			}
			aff := f64.Aff3{
				a, b, cx - a*hx - b*hy,
				c, d, cy - c*hx - d*hy,
			}
			xdraw.BiLinear.Transform(canvas, aff, baseStamp, sr, xdraw.Over, nil)
		}
	}
}

func scaleStamp(src *image.NRGBA, tw, th int) *image.NRGBA {
	if src.Bounds().Dx() == tw && src.Bounds().Dy() == th {
		return src
	}
	dst := image.NewNRGBA(image.Rect(0, 0, tw, th))
	xdraw.CatmullRom.Scale(dst, dst.Bounds(), src, src.Bounds(), xdraw.Src, nil)
	return dst
}

func saveWatermarkedImage(canvas *image.RGBA, srcPath, outputDir string, jpegQuality int) (string, error) {
	targetDir := outputDir
	if targetDir == "" {
		targetDir = filepath.Dir(srcPath)
	}
	if err := os.MkdirAll(targetDir, 0o755); err != nil {
		return "", err
	}

	origExt := filepath.Ext(srcPath)
	lowerExt := strings.ToLower(origExt)
	base := strings.TrimSuffix(filepath.Base(srcPath), origExt)

	encodeAsPNG := false
	outExt := ".jpg"
	switch lowerExt {
	case ".jpg", ".jpeg":
		outExt = lowerExt
	case ".png":
		outExt = ".png"
		encodeAsPNG = true
	default:
		if !canvas.Opaque() {
			outExt = ".png"
			encodeAsPNG = true
		} else {
			outExt = ".jpg"
		}
	}

	outPath, f, err := createUniqueOutputFile(targetDir, base, outExt, srcPath)
	if err != nil {
		return "", err
	}
	defer f.Close()

	if encodeAsPNG {
		if err := png.Encode(f, canvas); err != nil {
			_ = os.Remove(outPath)
			return "", err
		}
	} else {
		if err := jpeg.Encode(f, canvas, &jpeg.Options{Quality: jpegQuality}); err != nil {
			_ = os.Remove(outPath)
			return "", err
		}
	}
	return outPath, nil
}

func createUniqueOutputFile(dir, base, ext, srcPath string) (string, *os.File, error) {
	cleanSrc := filepath.Clean(srcPath)
	for i := 1; ; i++ {
		name := base + "_水印" + ext
		if i > 1 {
			name = base + "_水印_" + cast.ToString(i) + ext
		}
		cand := filepath.Join(dir, name)
		if filepath.Clean(cand) == cleanSrc {
			continue
		}
		f, err := os.OpenFile(cand, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o644)
		if err == nil {
			return cand, f, nil
		}
		if !errors.Is(err, os.ErrExist) {
			return "", nil, err
		}
	}
}
