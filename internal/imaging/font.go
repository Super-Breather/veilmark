package imaging

import (
	"image"
	"image/color"
	"math"
	"os"
	"strings"
	"sync"

	"golang.org/x/image/font"
	"golang.org/x/image/font/basicfont"
	"golang.org/x/image/font/opentype"
	"golang.org/x/image/math/fixed"
)

var (
	fallbackFontOnce sync.Once
	fallbackFont     *opentype.Font
)

var systemFontCandidates = []string{
	"/System/Library/Fonts/STHeiti Medium.ttc",
	"/System/Library/Fonts/Hiragino Sans GB.ttc",
	`C:\Windows\Fonts\msyh.ttc`,
	`C:\Windows\Fonts\simhei.ttf`,
	"/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
	"/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc",
}

func loadSystemFont() *opentype.Font {
	fallbackFontOnce.Do(func() {
		for _, p := range systemFontCandidates {
			data, err := os.ReadFile(p)
			if err != nil {
				continue
			}
			if strings.HasSuffix(strings.ToLower(p), ".ttc") {
				if coll, err := opentype.ParseCollection(data); err == nil && coll.NumFonts() > 0 {
					if f, err := coll.Font(0); err == nil {
						fallbackFont = f
						return
					}
				}
			}
			if f, err := opentype.Parse(data); err == nil {
				fallbackFont = f
				return
			}
		}
	})
	return fallbackFont
}

const maxFallbackStampDim = 4096

func measureFallbackFace(otf *opentype.Font, text string, refShort int) (font.Face, bool, int, int, int, int, int, int) {
	fontSize := math.Max(8, float64(refShort)*0.036)

	var face font.Face
	owned := false
	if otf != nil {
		if f, err := opentype.NewFace(otf, &opentype.FaceOptions{
			Size:    fontSize,
			DPI:     72,
			Hinting: font.HintingFull,
		}); err == nil {
			face = f
			owned = true
		}
	}
	if face == nil {
		face = basicfont.Face7x13
	}

	textBounds, adv := font.BoundString(face, text)
	textW := max(adv.Ceil(), (textBounds.Max.X - textBounds.Min.X).Ceil())
	ascent := max(face.Metrics().Ascent.Ceil(), -textBounds.Min.Y.Floor())
	descent := max(face.Metrics().Descent.Ceil(), textBounds.Max.Y.Ceil())
	textH := ascent + descent

	strokeR := max(1, int(math.Round(fontSize*0.05)))
	pad := strokeR + max(2, int(math.Round(fontSize*0.14)))
	canvasW := max(16, textW+pad*2)
	canvasH := max(16, textH+pad*2)
	baselineX := pad - min(0, textBounds.Min.X.Floor())
	baselineY := pad + ascent

	return face, owned, strokeR, canvasW, canvasH, baselineX, baselineY, textW
}

// renderFallbackStamp renders a pure-Go unrotated transparent watermark stamp for
// headless/CLI usage when the frontend canvas stampDataUrl is not provided.
// It clamps the stamp dimension to <= 4096px and returns the effective refShort.
func renderFallbackStamp(text, mode string, refShort int) (*image.NRGBA, int, int, int) {
	if refShort <= 0 {
		refShort = defaultStampRefShort
	}

	otf := loadSystemFont()
	effectiveRef := refShort
	face, owned, strokeR, canvasW, canvasH, baselineX, baselineY, _ := measureFallbackFace(otf, text, effectiveRef)

	for i := 0; i < 6; i++ {
		peakDim := max(canvasW, canvasH)
		if peakDim <= maxFallbackStampDim {
			break
		}
		clampScale := float64(maxFallbackStampDim-16) / float64(peakDim)
		nextRef := min(effectiveRef-1, int(math.Floor(float64(effectiveRef)*clampScale)))
		if nextRef < 224 {
			nextRef = 224
		}
		if nextRef == effectiveRef {
			break
		}
		if owned {
			_ = face.Close()
		}
		effectiveRef = nextRef
		face, owned, strokeR, canvasW, canvasH, baselineX, baselineY, _ = measureFallbackFace(otf, text, effectiveRef)
	}

	// Guard against adversarial multi-thousand-char CLI inputs that still exceed 4096px at minimum font size.
	runes := []rune(text)
	for canvasW > maxFallbackStampDim && len(runes) > 1 {
		keep := max(1, int(float64(len(runes))*float64(maxFallbackStampDim-32)/float64(canvasW)))
		if keep >= len(runes) {
			keep = len(runes) - 1
		}
		runes = runes[:keep]
		text = string(runes)
		if owned {
			_ = face.Close()
		}
		face, owned, strokeR, canvasW, canvasH, baselineX, baselineY, _ = measureFallbackFace(otf, text, effectiveRef)
	}
	if owned {
		defer face.Close()
	}

	stamp := image.NewNRGBA(image.Rect(0, 0, canvasW, canvasH))

	_ = mode
	const (
		textAlpha uint8 = 23 // ~9% opacity default for both tile and corner modes
		haloAlpha uint8 = 16
	)

	// Draw subtle light halo around the glyph silhouette for legibility on dark backgrounds.
	haloOffsets := [8][2]int{
		{-strokeR, 0}, {strokeR, 0}, {0, -strokeR}, {0, strokeR},
		{-strokeR, -strokeR}, {strokeR, -strokeR}, {-strokeR, strokeR}, {strokeR, strokeR},
	}
	haloDrawer := &font.Drawer{
		Dst:  stamp,
		Src:  image.NewUniform(color.NRGBA{R: 255, G: 255, B: 255, A: haloAlpha}),
		Face: face,
	}
	for _, off := range haloOffsets {
		haloDrawer.Dot = fixed.P(baselineX+off[0], baselineY+off[1])
		haloDrawer.DrawString(text)
	}

	// Draw crisp foreground gray (#57534E) text.
	textDrawer := &font.Drawer{
		Dst:  stamp,
		Src:  image.NewUniform(color.NRGBA{R: 87, G: 83, B: 78, A: textAlpha}),
		Face: face,
		Dot:  fixed.P(baselineX, baselineY),
	}
	textDrawer.DrawString(text)

	trimmed := trimTransparent(stamp, 2)
	return trimmed, trimmed.Bounds().Dx(), trimmed.Bounds().Dy(), effectiveRef
}

func trimTransparent(src *image.NRGBA, pad int) *image.NRGBA {
	w := src.Bounds().Dx()
	h := src.Bounds().Dy()
	minX, minY := w, h
	maxX, maxY := -1, -1

	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			if src.Pix[y*src.Stride+x*4+3] > 0 {
				if x < minX {
					minX = x
				}
				if y < minY {
					minY = y
				}
				if x > maxX {
					maxX = x
				}
				if y > maxY {
					maxY = y
				}
			}
		}
	}

	if maxX < minX || maxY < minY {
		return src
	}

	minX = max(0, minX-pad)
	minY = max(0, minY-pad)
	maxX = min(w-1, maxX+pad)
	maxY = min(h-1, maxY+pad)

	nw := maxX - minX + 1
	nh := maxY - minY + 1
	dst := image.NewNRGBA(image.Rect(0, 0, nw, nh))
	for y := 0; y < nh; y++ {
		si := (minY+y)*src.Stride + minX*4
		di := y * dst.Stride
		copy(dst.Pix[di:di+nw*4], src.Pix[si:si+nw*4])
	}
	return dst
}
