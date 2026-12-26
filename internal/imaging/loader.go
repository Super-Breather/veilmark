package imaging

import (
	"bytes"
	"encoding/base64"
	"fmt"
	"image"
	stdDraw "image/draw"
	_ "image/gif"
	"image/jpeg"
	"image/png"
	"math"
	"os"
	"path/filepath"
	"strings"

	"github.com/rwcarlsen/goexif/exif"
	_ "golang.org/x/image/bmp"
	xdraw "golang.org/x/image/draw"
	_ "golang.org/x/image/tiff"
	_ "golang.org/x/image/webp"
)

const maxPreviewEdge = 1280

// ImageInfo describes a loaded photo and its thumbnail preview for the frontend.
type ImageInfo struct {
	Path           string `json:"path"`
	Name           string `json:"name"`
	Dir            string `json:"dir"`
	Width          int    `json:"width"`
	Height         int    `json:"height"`
	SizeBytes      int64  `json:"sizeBytes"`
	PreviewDataURL string `json:"previewDataUrl"`
}

// LoadResult summarizes loaded images along with skipped unsupported or corrupted inputs.
type LoadResult struct {
	Images       []ImageInfo `json:"images"`
	SkippedCount int         `json:"skippedCount"`
	FailedNames  []string    `json:"failedNames"`
}

var supportedExts = map[string]bool{
	".jpg":  true,
	".jpeg": true,
	".png":  true,
	".webp": true,
	".bmp":  true,
	".gif":  true,
	".tif":  true,
	".tiff": true,
}

// IsSupportedImage reports whether the file path has a supported image extension.
func IsSupportedImage(path string) bool {
	return supportedExts[strings.ToLower(filepath.Ext(path))]
}

// LoadImages expands files and top-level folder images, decodes dimensions with EXIF upright
// orientation, and builds preview DataURLs (max edge 1280px).
func LoadImages(paths []string) (LoadResult, error) {
	candidates, skippedCount := expandImagePaths(paths)
	if len(candidates) == 0 {
		return LoadResult{
			Images:       []ImageInfo{},
			SkippedCount: skippedCount,
			FailedNames:  []string{},
		}, nil
	}

	results := make([]ImageInfo, 0, len(candidates))
	failedNames := make([]string, 0)
	var firstErr error

	for _, p := range candidates {
		stat, err := os.Stat(p)
		if err != nil {
			failedNames = append(failedNames, filepath.Base(p))
			if firstErr == nil {
				firstErr = err
			}
			continue
		}

		img, _, err := DecodeUpright(p)
		if err != nil {
			failedNames = append(failedNames, filepath.Base(p))
			if firstErr == nil {
				firstErr = fmt.Errorf("无法读取图片 %s: %w", filepath.Base(p), err)
			}
			continue
		}

		b := img.Bounds()
		previewURL, err := buildPreviewDataURL(img)
		if err != nil {
			failedNames = append(failedNames, filepath.Base(p))
			if firstErr == nil {
				firstErr = err
			}
			continue
		}

		results = append(results, ImageInfo{
			Path:           p,
			Name:           filepath.Base(p),
			Dir:            filepath.Dir(p),
			Width:          b.Dx(),
			Height:         b.Dy(),
			SizeBytes:      stat.Size(),
			PreviewDataURL: previewURL,
		})
	}

	if len(results) == 0 && firstErr != nil {
		return LoadResult{}, firstErr
	}
	return LoadResult{
		Images:       results,
		SkippedCount: skippedCount,
		FailedNames:  failedNames,
	}, nil
}

func expandImagePaths(paths []string) ([]string, int) {
	seen := make(map[string]struct{}, len(paths))
	out := make([]string, 0, len(paths))
	skipped := 0

	addFile := func(p string) bool {
		if !IsSupportedImage(p) {
			return false
		}
		abs, err := filepath.Abs(p)
		if err != nil {
			abs = filepath.Clean(p)
		}
		if _, exists := seen[abs]; exists {
			return true
		}
		seen[abs] = struct{}{}
		out = append(out, abs)
		return true
	}

	for _, raw := range paths {
		p := strings.TrimSpace(raw)
		if p == "" {
			continue
		}
		info, err := os.Stat(p)
		if err != nil {
			skipped++
			continue
		}
		if info.IsDir() {
			entries, err := os.ReadDir(p)
			if err != nil {
				skipped++
				continue
			}
			for _, entry := range entries {
				if entry.IsDir() {
					continue
				}
				addFile(filepath.Join(p, entry.Name()))
			}
			continue
		}
		if !addFile(p) {
			skipped++
		}
	}
	return out, skipped
}

// DecodeUpright decodes a supported image file and applies EXIF orientation (1..8) if present.
func DecodeUpright(path string) (image.Image, string, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, "", err
	}

	orientation := readEXIFOrientation(data)

	img, format, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return nil, "", err
	}

	if orientation >= 2 && orientation <= 8 {
		img = applyOrientation(img, orientation)
	}
	return img, format, nil
}

func readEXIFOrientation(data []byte) int {
	x, err := exif.Decode(bytes.NewReader(data))
	if x == nil || (err != nil && exif.IsCriticalError(err)) {
		return 1
	}
	tag, err := x.Get(exif.Orientation)
	if err != nil {
		return 1
	}
	v, err := tag.Int(0)
	if err != nil || v < 1 || v > 8 {
		return 1
	}
	return v
}

func applyOrientation(src image.Image, orientation int) *image.NRGBA {
	nrgba := toNRGBA(src)
	w := nrgba.Bounds().Dx()
	h := nrgba.Bounds().Dy()

	var dst *image.NRGBA
	if orientation >= 5 {
		dst = image.NewNRGBA(image.Rect(0, 0, h, w))
	} else {
		dst = image.NewNRGBA(image.Rect(0, 0, w, h))
	}

	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			var dx, dy int
			switch orientation {
			case 2: // Flip horizontal
				dx, dy = w-1-x, y
			case 3: // Rotate 180
				dx, dy = w-1-x, h-1-y
			case 4: // Flip vertical
				dx, dy = x, h-1-y
			case 5: // Transpose
				dx, dy = y, x
			case 6: // Rotate 90 CW
				dx, dy = h-1-y, x
			case 7: // Transverse
				dx, dy = h-1-y, w-1-x
			case 8: // Rotate 270 CW (90 CCW)
				dx, dy = y, w-1-x
			default:
				dx, dy = x, y
			}
			si := y*nrgba.Stride + x*4
			di := dy*dst.Stride + dx*4
			copy(dst.Pix[di:di+4], nrgba.Pix[si:si+4])
		}
	}
	return dst
}

func buildPreviewDataURL(img image.Image) (string, error) {
	b := img.Bounds()
	w, h := b.Dx(), b.Dy()
	target := img

	if w > maxPreviewEdge || h > maxPreviewEdge {
		scale := float64(maxPreviewEdge) / float64(max(w, h))
		tw := max(1, int(math.Round(float64(w)*scale)))
		th := max(1, int(math.Round(float64(h)*scale)))
		dst := image.NewRGBA(image.Rect(0, 0, tw, th))
		xdraw.CatmullRom.Scale(dst, dst.Bounds(), img, b, xdraw.Src, nil)
		target = dst
	}

	var buf bytes.Buffer
	usePNG := !isOpaqueImage(target)
	if usePNG {
		if err := png.Encode(&buf, target); err != nil {
			return "", err
		}
		return "data:image/png;base64," + base64.StdEncoding.EncodeToString(buf.Bytes()), nil
	}

	if err := jpeg.Encode(&buf, target, &jpeg.Options{Quality: 86}); err != nil {
		return "", err
	}
	return "data:image/jpeg;base64," + base64.StdEncoding.EncodeToString(buf.Bytes()), nil
}

func toNRGBA(src image.Image) *image.NRGBA {
	if img, ok := src.(*image.NRGBA); ok && img.Bounds().Min == (image.Point{}) {
		return img
	}
	b := src.Bounds()
	dst := image.NewNRGBA(image.Rect(0, 0, b.Dx(), b.Dy()))
	stdDraw.Draw(dst, dst.Bounds(), src, b.Min, stdDraw.Src)
	return dst
}

func toRGBA(src image.Image) *image.RGBA {
	b := src.Bounds()
	dst := image.NewRGBA(image.Rect(0, 0, b.Dx(), b.Dy()))
	stdDraw.Draw(dst, dst.Bounds(), src, b.Min, stdDraw.Src)
	return dst
}

func isOpaqueImage(img image.Image) bool {
	if op, ok := img.(interface{ Opaque() bool }); ok {
		return op.Opaque()
	}
	b := img.Bounds()
	for y := b.Min.Y; y < b.Max.Y; y++ {
		for x := b.Min.X; x < b.Max.X; x++ {
			_, _, _, a := img.At(x, y).RGBA()
			if a != 0xffff {
				return false
			}
		}
	}
	return true
}
