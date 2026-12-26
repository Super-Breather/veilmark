(() => {
  'use strict';

  const PREVIEW_REF_SHORT = 1600;
  const MAX_EXPORT_REF_SHORT = 3200;
  const MAX_STAMP_DIM = 4096;
  const MAX_IMAGE_CACHE = 6;
  const MAX_TEXT_LEN = 120;
  const MARGIN_RATIO = 0.035;
  const FONT_STACK =
    '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", system-ui, sans-serif';

  const COLOR_PRESETS = {
    white: {
      fill: '#FFFFFF',
      stroke: 'rgba(28, 25, 23, 0.72)',
    },
    dark: {
      fill: '#1C1917',
      stroke: 'rgba(255, 255, 255, 0.72)',
    },
    red: {
      fill: '#C82829',
      stroke: 'rgba(255, 255, 255, 0.76)',
    },
    gray: {
      fill: '#57534E',
      stroke: 'rgba(255, 255, 255, 0.68)',
    },
  };

  const state = {
    images: [],
    currentIndex: 0,
    text: '仅限办理业务，他用无效',
    mode: 'tile',
    color: 'gray',
    tweakOpen: false,
    isImporting: false,
    importAction: '',
    isGenerating: false,
    lastResult: null,
    tile: {
      opacity: 9,
      size: 3.6,
      gap: 1.35,
      angle: -30,
    },
    corner: {
      opacity: 9,
      size: 3.8,
      position: 'bottom-right',
    },
  };

  // DOM references
  const dom = {
    app: document.getElementById('app'),
    fileInput: document.getElementById('file-input'),
    stageCard: document.getElementById('stage-card'),
    emptyState: document.getElementById('empty-state'),
    emptyTitle: document.getElementById('empty-title'),
    previewStage: document.getElementById('preview-stage'),
    fileMeta: document.getElementById('file-meta'),
    imagePager: document.getElementById('image-pager'),
    pagerCount: document.getElementById('pager-count'),
    btnPrev: document.getElementById('btn-prev'),
    btnNext: document.getElementById('btn-next'),
    btnRemove: document.getElementById('btn-remove'),
    btnReplace: document.getElementById('btn-replace'),
    btnAdd: document.getElementById('btn-add'),
    btnClear: document.getElementById('btn-clear'),
    canvasFrame: document.getElementById('canvas-frame'),
    canvas: document.getElementById('preview-canvas'),
    textInput: document.getElementById('watermark-text'),
    btnClearText: document.getElementById('btn-clear-text'),
    presetChips: Array.from(document.querySelectorAll('.chip[data-preset]')),
    btnAppendDate: document.getElementById('btn-append-date'),
    modeButtons: Array.from(document.querySelectorAll('.seg-btn[data-mode]')),
    colorButtons: Array.from(document.querySelectorAll('.color-dot[data-color]')),
    btnTweak: document.getElementById('btn-tweak'),
    tweakPanel: document.getElementById('tweak-panel'),
    tweakTile: document.getElementById('tweak-tile'),
    tweakCorner: document.getElementById('tweak-corner'),
    positionButtons: Array.from(document.querySelectorAll('.pos-pill[data-position]')),
    sliderTileOpacity: document.getElementById('slider-tile-opacity'),
    valTileOpacity: document.getElementById('val-tile-opacity'),
    sliderTileSize: document.getElementById('slider-tile-size'),
    valTileSize: document.getElementById('val-tile-size'),
    sliderTileGap: document.getElementById('slider-tile-gap'),
    valTileGap: document.getElementById('val-tile-gap'),
    sliderTileAngle: document.getElementById('slider-tile-angle'),
    valTileAngle: document.getElementById('val-tile-angle'),
    sliderCornerOpacity: document.getElementById('slider-corner-opacity'),
    valCornerOpacity: document.getElementById('val-corner-opacity'),
    sliderCornerSize: document.getElementById('slider-corner-size'),
    valCornerSize: document.getElementById('val-corner-size'),
    btnGenerate: document.getElementById('btn-generate'),
    btnGenerateLabel: document.getElementById('btn-generate-label'),
    resultBar: document.getElementById('result-bar'),
    resultIcon: document.getElementById('result-icon'),
    resultMessage: document.getElementById('result-message'),
    btnReveal: document.getElementById('btn-reveal'),
  };

  // Runtime caches & sequence guards
  const imageCache = new Map();
  let stampCache = { key: '', value: null };
  let renderRafId = 0;
  let generationSeq = 0;
  let pendingReplaceMode = false;
  let lastDropKey = '';
  let lastDropTime = 0;
  let dragDepth = 0;

  function setImporting(action) {
    state.importAction = action || '';
    state.isImporting = Boolean(state.importAction);
  }

  function clearDragOver() {
    dragDepth = 0;
    dom.app.classList.remove('drag-over');
    dom.stageCard.classList.remove('drag-over');
  }

  function isWailsRuntime() {
    return Boolean(window.go && window.go.main && window.go.main.App);
  }

  function getTodayString() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function getParentDir(path) {
    const p = String(path || '');
    const idx = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
    return idx > 0 ? p.slice(0, idx) : '';
  }

  function updateRangeVisual(inputEl) {
    const min = parseFloat(inputEl.min);
    const max = parseFloat(inputEl.max);
    const val = parseFloat(inputEl.value);
    const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
    inputEl.style.setProperty('--pct', `${Math.max(0, Math.min(100, pct))}%`);
  }

  function measureStampLayout(mctx, trimmed, refShort, sizePct) {
    const fontSizePx = Math.max(8, Math.round(refShort * (sizePct / 100)));
    const font = `600 ${fontSizePx}px ${FONT_STACK}`;
    const lineWidth = Math.max(1.5, fontSizePx * 0.08);
    mctx.font = font;
    const metrics = mctx.measureText(trimmed);

    const textW = Math.max(1, Math.ceil(metrics.width));
    const ascent = Math.ceil(metrics.actualBoundingBoxAscent || fontSizePx * 0.82);
    const descent = Math.ceil(metrics.actualBoundingBoxDescent || fontSizePx * 0.24);
    const textH = Math.max(Math.ceil(fontSizePx * 1.15), ascent + descent);

    const pad = Math.ceil(lineWidth * 1.5 + Math.max(2, fontSizePx * 0.06));
    const rawW = textW + pad * 2;
    const rawH = textH + pad * 2;

    return { font, lineWidth, rawW, rawH };
  }

  // Unrotated compact stamp synthesis at target refShort with <= 4096px dimension clamping
  function buildStamp(refShort = PREVIEW_REF_SHORT) {
    const trimmed = state.text.trim();
    if (!trimmed) return null;

    const isTile = state.mode === 'tile';
    const opacity = isTile ? state.tile.opacity : state.corner.opacity;
    const sizePct = isTile ? state.tile.size : state.corner.size;
    const preset = COLOR_PRESETS[state.color] || COLOR_PRESETS.white;

    const key = `${trimmed}|${state.mode}|${state.color}|${opacity}|${sizePct}|${refShort}`;
    if (stampCache.key === key && stampCache.value) {
      return stampCache.value;
    }

    const measureCanvas = document.createElement('canvas');
    const mctx = measureCanvas.getContext('2d');

    let effectiveRefShort = refShort;
    let layout = measureStampLayout(mctx, trimmed, effectiveRefShort, sizePct);
    for (let i = 0; i < 6; i++) {
      const peakDim = Math.max(layout.rawW, layout.rawH);
      if (peakDim <= MAX_STAMP_DIM) break;
      const clampScale = (MAX_STAMP_DIM - 16) / peakDim;
      const nextRef = Math.min(effectiveRefShort - 1, Math.floor(effectiveRefShort * clampScale));
      if (nextRef < 32) {
        effectiveRefShort = 32;
        layout = measureStampLayout(mctx, trimmed, effectiveRefShort, sizePct);
        break;
      }
      effectiveRefShort = nextRef;
      layout = measureStampLayout(mctx, trimmed, effectiveRefShort, sizePct);
    }

    // Draw stroke + fill at full opacity on intermediate canvas to avoid stroke/fill overlap seams
    const rawCanvas = document.createElement('canvas');
    rawCanvas.width = layout.rawW;
    rawCanvas.height = layout.rawH;
    const rctx = rawCanvas.getContext('2d');
    rctx.font = layout.font;
    rctx.textAlign = 'center';
    rctx.textBaseline = 'middle';
    rctx.lineJoin = 'round';
    rctx.miterLimit = 2;
    rctx.lineWidth = layout.lineWidth;
    rctx.strokeStyle = preset.stroke;
    rctx.strokeText(trimmed, layout.rawW / 2, layout.rawH / 2);
    rctx.fillStyle = preset.fill;
    rctx.fillText(trimmed, layout.rawW / 2, layout.rawH / 2);

    const outCanvas = document.createElement('canvas');
    outCanvas.width = layout.rawW;
    outCanvas.height = layout.rawH;
    const octx = outCanvas.getContext('2d');
    octx.globalAlpha = Math.max(0.01, Math.min(1, opacity / 100));
    octx.drawImage(rawCanvas, 0, 0);

    const value = {
      canvas: outCanvas,
      rawW: layout.rawW,
      rawH: layout.rawH,
      refShort: effectiveRefShort,
    };
    stampCache = { key, value };
    return value;
  }

  function getCachedImage(dataUrl) {
    const img = imageCache.get(dataUrl);
    if (!img) return null;
    imageCache.delete(dataUrl);
    imageCache.set(dataUrl, img);
    return img;
  }

  function evictCachedImage(dataUrl) {
    const img = imageCache.get(dataUrl);
    if (!img) return;
    img.onload = null;
    img.onerror = null;
    img.src = '';
    imageCache.delete(dataUrl);
  }

  function setCachedImage(dataUrl, img) {
    if (imageCache.has(dataUrl)) {
      imageCache.delete(dataUrl);
    }
    imageCache.set(dataUrl, img);
    if (imageCache.size <= MAX_IMAGE_CACHE) return;

    const activeUrl = state.images[state.currentIndex]?.previewDataUrl;
    for (const key of imageCache.keys()) {
      if (imageCache.size <= MAX_IMAGE_CACHE) break;
      if (key === activeUrl || key === dataUrl) continue;
      evictCachedImage(key);
    }
    for (const key of imageCache.keys()) {
      if (imageCache.size <= MAX_IMAGE_CACHE) break;
      if (key === dataUrl) continue;
      evictCachedImage(key);
    }
  }

  function clearImageCache() {
    for (const key of Array.from(imageCache.keys())) {
      evictCachedImage(key);
    }
  }

  function loadImageElement(dataUrl) {
    const cached = getCachedImage(dataUrl);
    if (cached && cached.complete && cached.naturalWidth > 0) {
      return Promise.resolve(cached);
    }
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        setCachedImage(dataUrl, img);
        resolve(img);
      };
      img.onerror = reject;
      img.src = dataUrl;
    });
  }

  function schedulePreviewRender() {
    if (renderRafId) return;
    renderRafId = requestAnimationFrame(() => {
      renderRafId = 0;
      renderPreview();
    });
  }

  function renderPreview() {
    const current = state.images[state.currentIndex];
    if (!current || !current.previewDataUrl) return;

    const cachedImg = getCachedImage(current.previewDataUrl);
    if (!cachedImg || !cachedImg.complete || cachedImg.naturalWidth === 0) {
      loadImageElement(current.previewDataUrl)
        .then(() => schedulePreviewRender())
        .catch(() => {});
      return;
    }

    const frameRect = dom.canvasFrame.getBoundingClientRect();
    const styles = window.getComputedStyle(dom.canvasFrame);
    const padX = parseFloat(styles.paddingLeft) + parseFloat(styles.paddingRight);
    const padY = parseFloat(styles.paddingTop) + parseFloat(styles.paddingBottom);
    const availW = Math.max(60, frameRect.width - padX);
    const availH = Math.max(60, frameRect.height - padY);

    const imgW = cachedImg.naturalWidth;
    const imgH = cachedImg.naturalHeight;
    const fitScale = Math.min(availW / imgW, availH / imgH);
    const cssW = Math.max(1, Math.round(imgW * fitScale));
    const cssH = Math.max(1, Math.round(imgH * fitScale));

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pxW = Math.max(1, Math.round(cssW * dpr));
    const pxH = Math.max(1, Math.round(cssH * dpr));

    if (dom.canvas.width !== pxW || dom.canvas.height !== pxH) {
      dom.canvas.width = pxW;
      dom.canvas.height = pxH;
    }
    dom.canvas.style.width = `${cssW}px`;
    dom.canvas.style.height = `${cssH}px`;

    const ctx = dom.canvas.getContext('2d');
    ctx.clearRect(0, 0, pxW, pxH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(cachedImg, 0, 0, pxW, pxH);

    const stamp = buildStamp(PREVIEW_REF_SHORT);
    if (!stamp) return;

    const W = pxW;
    const H = pxH;
    const shortEdge = Math.min(W, H);
    const scale = shortEdge / stamp.refShort;
    const sw = Math.max(1, Math.round(stamp.canvas.width * scale));
    const sh = Math.max(1, Math.round(stamp.canvas.height * scale));

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    ctx.clip();

    if (state.mode === 'tile') {
      // Rotated brick-staggered lattice matching internal/imaging/watermark.go
      const rad = (state.tile.angle * Math.PI) / 180;
      const cosA = Math.cos(rad);
      const sinA = Math.sin(rad);
      const absCos = Math.abs(cosA);
      const absSin = Math.abs(sinA);

      const scaledW = stamp.canvas.width * scale;
      const scaledH = stamp.canvas.height * scale;
      const scaledRawW = stamp.rawW * scale;
      const scaledRawH = stamp.rawH * scale;
      const stepU = Math.max(1, scaledRawW + scaledRawH * 1.8 * state.tile.gap);
      const stepV = Math.max(1, scaledRawH * 2.4 * state.tile.gap);

      const canvasHalfU = (W / 2) * absCos + (H / 2) * absSin;
      const canvasHalfV = (W / 2) * absSin + (H / 2) * absCos;
      const limitU = canvasHalfU + scaledW / 2;
      const limitV = canvasHalfV + scaledH / 2;

      const maxRows = Math.ceil(limitV / stepV) + 1;
      const maxCols = Math.ceil((limitU + stepU / 2) / stepU) + 1;

      const rotHalfW = (scaledW * absCos + scaledH * absSin) / 2;
      const rotHalfH = (scaledW * absSin + scaledH * absCos) / 2;

      const centerX = W / 2;
      const centerY = H / 2;
      const halfW = scaledW / 2;
      const halfH = scaledH / 2;

      for (let row = -maxRows; row <= maxRows; row++) {
        const v = row * stepV;
        if (Math.abs(v) > limitV) continue;
        const staggerU = row % 2 !== 0 ? stepU / 2 : 0;
        for (let col = -maxCols; col <= maxCols; col++) {
          const u = col * stepU + staggerU;
          if (Math.abs(u) > limitU) continue;
          const cx = centerX + u * cosA - v * sinA;
          const cy = centerY + u * sinA + v * cosA;
          if (cx + rotHalfW <= 0 || cx - rotHalfW >= W || cy + rotHalfH <= 0 || cy - rotHalfH >= H) {
            continue;
          }
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(rad);
          ctx.drawImage(stamp.canvas, -halfW, -halfH, scaledW, scaledH);
          ctx.restore();
        }
      }
    } else {
      const margin = Math.round(shortEdge * MARGIN_RATIO);
      let drawSW = sw;
      let drawSH = sh;
      const maxW = Math.max(1, W - margin * 2);
      const maxH = Math.max(1, H - margin * 2);
      if (drawSW > maxW) {
        const ratio = maxW / drawSW;
        drawSW = Math.max(1, Math.round(drawSW * ratio));
        drawSH = Math.max(1, Math.round(drawSH * ratio));
      }
      if (drawSH > maxH) {
        const ratio = maxH / drawSH;
        drawSW = Math.max(1, Math.round(drawSW * ratio));
        drawSH = Math.max(1, Math.round(drawSH * ratio));
      }

      let x = W - margin - drawSW;
      let y = H - margin - drawSH;
      switch (state.corner.position) {
        case 'bottom-left':
          x = margin;
          y = H - margin - drawSH;
          break;
        case 'top-right':
          x = W - margin - drawSW;
          y = margin;
          break;
        case 'top-left':
          x = margin;
          y = margin;
          break;
        case 'center':
          x = Math.round((W - drawSW) / 2);
          y = Math.round((H - drawSH) / 2);
          break;
        case 'bottom-right':
        default:
          x = W - margin - drawSW;
          y = H - margin - drawSH;
          break;
      }

      ctx.drawImage(stamp.canvas, x, y, drawSW, drawSH);
    }

    ctx.restore();
  }

  // UI state synchronization
  function syncUI() {
    const count = state.images.length;
    const hasImages = count > 0;
    const hasText = state.text.trim().length > 0;
    const busy = state.isGenerating || state.isImporting;

    // Stage empty vs loaded
    dom.stageCard.classList.toggle('is-loaded', hasImages);
    dom.emptyState.hidden = hasImages;
    dom.emptyState.classList.toggle('is-loading', state.isImporting);
    dom.emptyTitle.textContent = state.isImporting ? '正在读取照片…' : '拖入或点击选择照片';
    dom.previewStage.hidden = !hasImages;

    if (hasImages) {
      if (state.currentIndex >= count) state.currentIndex = count - 1;
      if (state.currentIndex < 0) state.currentIndex = 0;

      const cur = state.images[state.currentIndex];
      const dimPart = cur.width && cur.height ? ` · ${cur.width}×${cur.height}` : '';
      dom.fileMeta.textContent = `${cur.name}${dimPart}`;
      dom.fileMeta.title = cur.path || cur.name;

      dom.imagePager.hidden = count <= 1;
      dom.pagerCount.textContent = `${state.currentIndex + 1} / ${count}`;
    } else {
      dom.fileMeta.textContent = '';
    }

    // Toolbar busy guards
    dom.btnReplace.disabled = busy;
    dom.btnAdd.disabled = busy;
    dom.btnAdd.textContent = state.importAction === 'add' ? '导入中…' : '添加';
    dom.btnClear.disabled = busy;
    dom.btnRemove.disabled = busy;

    // Text clear button & preset active highlights
    dom.btnClearText.hidden = state.text.length === 0;
    const trimmed = state.text.trim();
    dom.presetChips.forEach((chip) => {
      const preset = chip.dataset.preset;
      chip.classList.toggle('is-active', trimmed === preset);
    });
    const today = getTodayString();
    dom.btnAppendDate.classList.toggle('is-active', trimmed.includes(today));

    // Mode toggle & tweak visibility
    dom.modeButtons.forEach((btn) => {
      const active = btn.dataset.mode === state.mode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });

    dom.colorButtons.forEach((btn) => {
      const active = btn.dataset.color === state.color;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-checked', String(active));
    });

    dom.btnTweak.classList.toggle('is-open', state.tweakOpen);
    dom.btnTweak.setAttribute('aria-expanded', String(state.tweakOpen));
    dom.tweakPanel.hidden = !state.tweakOpen;
    dom.tweakTile.hidden = state.mode !== 'tile';
    dom.tweakCorner.hidden = state.mode !== 'corner';

    dom.positionButtons.forEach((btn) => {
      const active = btn.dataset.position === state.corner.position;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-checked', String(active));
    });

    // Slider labels & track fills
    dom.valTileOpacity.textContent = `${state.tile.opacity}%`;
    dom.valTileSize.textContent = `${state.tile.size.toFixed(1)}%`;
    dom.valTileGap.textContent = `${state.tile.gap.toFixed(2)}×`;
    dom.valTileAngle.textContent = `${state.tile.angle}°`;
    dom.valCornerOpacity.textContent = `${state.corner.opacity}%`;
    dom.valCornerSize.textContent = `${state.corner.size.toFixed(1)}%`;

    [
      dom.sliderTileOpacity,
      dom.sliderTileSize,
      dom.sliderTileGap,
      dom.sliderTileAngle,
      dom.sliderCornerOpacity,
      dom.sliderCornerSize,
    ].forEach(updateRangeVisual);

    // Primary CTA
    dom.btnGenerate.disabled = busy || !hasImages || !hasText;
    dom.btnGenerate.classList.toggle('is-loading', state.isGenerating);
    if (state.isGenerating) {
      dom.btnGenerateLabel.textContent = '正在生成…';
    } else if (count > 1) {
      dom.btnGenerateLabel.textContent = `生成水印图片 (${count} 张)`;
    } else {
      dom.btnGenerateLabel.textContent = '生成水印图片';
    }

    if (hasImages) {
      schedulePreviewRender();
    }
  }

  function showResult(message, { tone = 'success', revealPath = '', revealLabel = '打开所在文件夹', title = '' } = {}) {
    dom.resultBar.hidden = false;
    dom.resultBar.classList.toggle('is-error', tone === 'error');
    dom.resultBar.classList.toggle('is-warn', tone === 'warn');
    dom.resultMessage.textContent = message;
    dom.resultMessage.title = title || message;

    if (tone === 'error' || tone === 'warn') {
      dom.resultIcon.innerHTML =
        '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>';
    } else {
      dom.resultIcon.innerHTML =
        '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
    }

    dom.btnReveal.hidden = !revealPath;
    dom.btnReveal.dataset.path = revealPath || '';
    if (revealPath) {
      dom.btnReveal.textContent = revealLabel;
    }

    schedulePreviewRender();
  }

  function hideResult() {
    state.lastResult = null;
    dom.resultBar.hidden = true;
    dom.resultBar.classList.remove('is-error', 'is-warn');
    dom.btnReveal.dataset.path = '';
    schedulePreviewRender();
  }

  function invalidateResult() {
    if (state.lastResult || (!dom.resultBar.hidden && !dom.resultBar.classList.contains('is-error'))) {
      hideResult();
    }
  }

  function mergeImages(newItems) {
    if (!Array.isArray(newItems) || newItems.length === 0) return 0;

    const existingPaths = new Set(state.images.map((item) => item.path));
    const wasEmpty = state.images.length === 0;
    let firstAddedIndex = -1;
    let addedCount = 0;

    newItems.forEach((item) => {
      if (!item || !item.previewDataUrl) return;
      const key = item.path || `${item.name}-${item.sizeBytes || 0}`;
      if (existingPaths.has(key)) return;
      existingPaths.add(key);
      if (firstAddedIndex === -1) firstAddedIndex = state.images.length;
      state.images.push(item);
      addedCount++;
    });

    if (firstAddedIndex !== -1) {
      state.currentIndex = wasEmpty ? 0 : firstAddedIndex;
      hideResult();
      syncUI();
    }
    return addedCount;
  }

  function replaceCurrentImage(newItem) {
    if (!newItem || !newItem.previewDataUrl || state.images.length === 0) return;

    const idx = Math.max(0, Math.min(state.currentIndex, state.images.length - 1));
    const prev = state.images[idx];
    state.images[idx] = newItem;

    const newKey = newItem.path || `${newItem.name}-${newItem.sizeBytes || 0}`;
    const dupIdx = state.images.findIndex((item, i) => {
      if (i === idx) return false;
      const itemKey = item.path || `${item.name}-${item.sizeBytes || 0}`;
      return itemKey === newKey;
    });

    let removedDup = null;
    if (dupIdx !== -1) {
      [removedDup] = state.images.splice(dupIdx, 1);
      state.currentIndex = dupIdx < idx ? idx - 1 : idx;
    } else {
      state.currentIndex = idx;
    }

    [prev?.previewDataUrl, removedDup?.previewDataUrl].forEach((url) => {
      if (url && !state.images.some((img) => img.previewDataUrl === url)) {
        evictCachedImage(url);
      }
    });

    hideResult();
    syncUI();
  }

  function applyLoadResult(result, { silentIfEmpty = false } = {}) {
    const images = Array.isArray(result) ? result : Array.isArray(result?.images) ? result.images : [];
    const skippedCount = typeof result?.skippedCount === 'number' ? result.skippedCount : 0;
    const failedNames = Array.isArray(result?.failedNames) ? result.failedNames : [];
    const problemCount = skippedCount + failedNames.length;

    const addedCount = mergeImages(images);

    if (images.length === 0) {
      if (!silentIfEmpty || problemCount > 0) {
        const msg =
          problemCount > 0
            ? `未找到支持的图片文件（已跳过 ${problemCount} 个文件）`
            : '未找到支持的图片文件';
        showResult(msg, { tone: 'error' });
      }
      return;
    }

    if (problemCount > 0) {
      const detail =
        failedNames.length > 0 && skippedCount === 0
          ? `已跳过 ${failedNames.length} 个损坏或无法读取的文件`
          : `已跳过 ${problemCount} 个不支持或损坏的文件`;
      const prefix = addedCount > 0 ? `已导入 ${addedCount} 张，` : '';
      showResult(`${prefix}${detail}`, { tone: 'warn' });
    }
  }

  // Browser fallback file loader
  function readBrowserFile(file) {
    return new Promise((resolve) => {
      if (!file || !file.type.startsWith('image/')) {
        resolve(null);
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result || '');
        const img = new Image();
        img.onload = () => {
          const width = img.naturalWidth;
          const height = img.naturalHeight;
          img.onload = null;
          img.onerror = null;
          img.src = '';
          resolve({
            path: `Pictures/${file.name}`,
            name: file.name,
            dir: 'Pictures',
            width,
            height,
            sizeBytes: file.size || 0,
            previewDataUrl: dataUrl,
          });
        };
        img.onerror = () => resolve(null);
        img.src = dataUrl;
      };
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(file);
    });
  }

  async function handleBrowserFiles(fileList, { replace = false } = {}) {
    if (state.isGenerating || state.isImporting) return;
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    setImporting(replace ? 'replace' : 'add');
    syncUI();
    try {
      const targetFiles = replace ? files.slice(0, 1) : files;
      const loaded = await Promise.all(targetFiles.map(readBrowserFile));
      const valid = loaded.filter(Boolean);
      if (replace) {
        if (valid.length > 0) {
          replaceCurrentImage(valid[0]);
        } else {
          showResult('未检测到支持的图片格式', { tone: 'error' });
        }
      } else {
        applyLoadResult({
          images: valid,
          skippedCount: files.length - valid.length,
          failedNames: [],
        });
      }
    } finally {
      setImporting('');
      syncUI();
    }
  }

  async function handleSelectImages() {
    if (state.isGenerating || state.isImporting) return;
    if (isWailsRuntime()) {
      clearDragOver();
      setImporting('add');
      syncUI();
      try {
        const res = await window.go.main.App.SelectImages();
        applyLoadResult(res, { silentIfEmpty: true });
      } catch (err) {
        showResult(String(err || '选择图片失败'), { tone: 'error' });
      } finally {
        setImporting('');
        syncUI();
      }
    } else {
      pendingReplaceMode = false;
      dom.fileInput.multiple = true;
      dom.fileInput.value = '';
      dom.fileInput.click();
    }
  }

  async function handleReplaceImage() {
    if (state.isGenerating || state.isImporting || state.images.length === 0) return;
    if (isWailsRuntime()) {
      clearDragOver();
      setImporting('replace');
      syncUI();
      try {
        const res = await window.go.main.App.SelectSingleImage();
        const images = Array.isArray(res) ? res : Array.isArray(res?.images) ? res.images : [];
        const skippedCount = typeof res?.skippedCount === 'number' ? res.skippedCount : 0;
        const failedNames = Array.isArray(res?.failedNames) ? res.failedNames : [];
        const problemCount = skippedCount + failedNames.length;

        if (images.length > 0) {
          replaceCurrentImage(images[0]);
        } else if (problemCount > 0) {
          showResult(`未找到支持的图片文件（已跳过 ${problemCount} 个文件）`, { tone: 'error' });
        }
      } catch (err) {
        showResult(String(err || '更换照片失败'), { tone: 'error' });
      } finally {
        setImporting('');
        syncUI();
      }
    } else {
      pendingReplaceMode = true;
      dom.fileInput.multiple = false;
      dom.fileInput.value = '';
      dom.fileInput.click();
    }
  }

  async function handleDroppedPaths(paths) {
    if (state.isGenerating || state.isImporting) return;
    if (!Array.isArray(paths) || paths.length === 0) return;
    const key = [...paths].sort().join('\0');
    const now = Date.now();
    if (key === lastDropKey && now - lastDropTime < 200) {
      return;
    }
    lastDropKey = key;
    lastDropTime = now;

    clearDragOver();

    if (!isWailsRuntime()) return;
    setImporting('add');
    syncUI();
    try {
      const res = await window.go.main.App.LoadImages(paths);
      applyLoadResult(res);
    } catch (err) {
      showResult(String(err || '导入图片失败'), { tone: 'error' });
    } finally {
      setImporting('');
      syncUI();
    }
  }

  async function handleGenerate() {
    const trimmed = state.text.trim();
    if (state.isGenerating || state.isImporting || state.images.length === 0 || !trimmed) return;

    const maxShortEdge = state.images.reduce((acc, img) => {
      const se = Math.min(img.width || 0, img.height || 0);
      return Math.max(acc, se);
    }, 0);
    const exportRefShort = Math.min(MAX_EXPORT_REF_SHORT, Math.max(PREVIEW_REF_SHORT, maxShortEdge));

    const stamp = buildStamp(exportRefShort);
    if (!stamp) return;

    const seq = ++generationSeq;
    clearDragOver();
    state.isGenerating = true;
    syncUI();

    try {
      const stampDataUrl = stamp.canvas.toDataURL('image/png');
      if (!stampDataUrl || stampDataUrl === 'data:,') {
        throw new Error('水印印章生成失败，请缩短文字后重试');
      }

      const payload = {
        paths: state.images.map((img) => img.path),
        text: trimmed,
        mode: state.mode,
        position: state.corner.position,
        stampDataUrl,
        stampRefShort: stamp.refShort,
        stampRawW: stamp.rawW,
        stampRawH: stamp.rawH,
        tileGap: Number(state.tile.gap.toFixed(3)),
        tileAngle: state.tile.angle,
        marginRatio: MARGIN_RATIO,
        outputDir: '',
        jpegQuality: 92,
      };

      let result;
      if (isWailsRuntime()) {
        result = await window.go.main.App.GenerateWatermarks(payload);
      } else {
        await new Promise((r) => setTimeout(r, 160));
        const files = state.images.map((img) => {
          const dot = img.name.lastIndexOf('.');
          const base = dot > 0 ? img.name.slice(0, dot) : img.name;
          const rawExt = dot > 0 ? img.name.slice(dot).toLowerCase() : '.jpg';
          const ext = rawExt === '.png' ? '.png' : '.jpg';
          const outputName = `${base}_水印${ext}`;
          const dir = img.dir || 'Pictures';
          return {
            sourcePath: img.path,
            outputPath: `${dir}/${outputName}`,
            outputName,
            width: img.width,
            height: img.height,
          };
        });
        result = {
          files,
          outputDir: state.images[0]?.dir || 'Pictures',
          firstFile: files[0]?.outputPath || '',
        };
      }

      if (seq !== generationSeq) return;

      state.lastResult = result;
      const files = Array.isArray(result?.files) ? result.files : [];
      const failedNames = Array.isArray(result?.failedNames) ? result.failedNames : [];
      const firstFile = result?.firstFile || files[0]?.outputPath || result?.outputDir || '';
      const uniqueDirs = new Set(files.map((f) => getParentDir(f.outputPath)).filter(Boolean));

      if (files.length === 0) {
        showResult('未生成任何水印图片', { tone: 'error' });
        return;
      }

      let message;
      let title = '';
      let revealLabel = uniqueDirs.size > 1 ? '打开首张目录' : '打开所在文件夹';
      let tone = 'success';

      if (failedNames.length > 0) {
        tone = 'warn';
        const previewFailed = failedNames.slice(0, 2).join('、') + (failedNames.length > 2 ? ' 等' : '');
        message = `已生成 ${files.length} 张，${failedNames.length} 张失败（${previewFailed}）`;
        const dirNote = uniqueDirs.size > 1 ? `，已保存文件分布于 ${uniqueDirs.size} 个原图目录` : '';
        title = `已生成 ${files.length} 张${dirNote}；失败：${failedNames.join('、')}`;
      } else if (files.length === 1) {
        message = `已保存 ${files[0].outputName}`;
      } else if (uniqueDirs.size > 1) {
        message = `已生成 ${files.length} 张水印图片（分布于 ${uniqueDirs.size} 个原图目录）`;
      } else {
        message = `已生成 ${files.length} 张水印图片`;
      }

      showResult(message, { tone, revealPath: firstFile, revealLabel, title });
    } catch (err) {
      if (seq !== generationSeq) return;
      showResult(String(err || '生成失败，请重试'), { tone: 'error' });
    } finally {
      if (seq === generationSeq) {
        state.isGenerating = false;
        syncUI();
      }
    }
  }

  async function handleRevealInFolder() {
    const targetPath =
      dom.btnReveal.dataset.path ||
      state.lastResult?.firstFile ||
      state.lastResult?.outputDir ||
      '';
    if (!targetPath) return;

    if (isWailsRuntime()) {
      try {
        await window.go.main.App.RevealInFolder(targetPath);
      } catch (err) {
        showResult(String(err || '无法打开文件夹'), { tone: 'error' });
      }
    } else {
      const prev = dom.btnReveal.textContent;
      dom.btnReveal.textContent = '已定位文件';
      setTimeout(() => {
        dom.btnReveal.textContent = prev;
      }, 1200);
    }
  }

  // Event wiring
  function bindEvents() {
    dom.emptyState.addEventListener('click', handleSelectImages);
    dom.emptyState.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handleSelectImages();
      }
    });

    dom.fileInput.addEventListener('change', (e) => {
      const replaceMode = pendingReplaceMode;
      pendingReplaceMode = false;
      dom.fileInput.multiple = true;
      handleBrowserFiles(e.target.files, { replace: replaceMode });
    });

    dom.fileInput.addEventListener('cancel', () => {
      pendingReplaceMode = false;
      dom.fileInput.multiple = true;
    });

    dom.btnReplace.addEventListener('click', handleReplaceImage);
    dom.btnAdd.addEventListener('click', handleSelectImages);

    dom.btnRemove.addEventListener('click', () => {
      if (state.isGenerating || state.isImporting || state.images.length === 0) return;
      const [removed] = state.images.splice(state.currentIndex, 1);
      if (
        removed?.previewDataUrl &&
        !state.images.some((img) => img.previewDataUrl === removed.previewDataUrl)
      ) {
        evictCachedImage(removed.previewDataUrl);
      }
      if (state.currentIndex >= state.images.length) {
        state.currentIndex = Math.max(0, state.images.length - 1);
      }
      hideResult();
      syncUI();
    });

    dom.btnClear.addEventListener('click', () => {
      if (state.isGenerating || state.isImporting) return;
      generationSeq++;
      state.images = [];
      state.currentIndex = 0;
      clearImageCache();
      hideResult();
      syncUI();
    });

    dom.btnPrev.addEventListener('click', () => {
      if (state.images.length <= 1) return;
      state.currentIndex = (state.currentIndex - 1 + state.images.length) % state.images.length;
      syncUI();
    });

    dom.btnNext.addEventListener('click', () => {
      if (state.images.length <= 1) return;
      state.currentIndex = (state.currentIndex + 1) % state.images.length;
      syncUI();
    });

    dom.textInput.addEventListener('input', (e) => {
      state.text = e.target.value.slice(0, MAX_TEXT_LEN);
      invalidateResult();
      syncUI();
    });

    dom.btnClearText.addEventListener('click', () => {
      state.text = '';
      dom.textInput.value = '';
      dom.textInput.focus();
      invalidateResult();
      syncUI();
    });

    dom.presetChips.forEach((chip) => {
      chip.addEventListener('click', () => {
        state.text = (chip.dataset.preset || '').slice(0, MAX_TEXT_LEN);
        dom.textInput.value = state.text;
        invalidateResult();
        syncUI();
      });
    });

    dom.btnAppendDate.addEventListener('click', () => {
      const today = getTodayString();
      const trimmed = state.text.trim();
      if (trimmed.includes(today)) {
        state.text = trimmed.replace(today, '').replace(/\s{2,}/g, ' ').trim();
      } else if (!trimmed) {
        state.text = today;
      } else {
        const maxBase = Math.max(0, MAX_TEXT_LEN - today.length - 1);
        const base = trimmed.slice(0, maxBase).trimEnd();
        state.text = base ? `${base} ${today}` : today;
      }
      dom.textInput.value = state.text;
      invalidateResult();
      syncUI();
    });

    dom.modeButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextMode = btn.dataset.mode;
        if (nextMode !== 'tile' && nextMode !== 'corner') return;
        if (state.mode === nextMode) return;
        state.mode = nextMode;
        invalidateResult();
        syncUI();
      });
    });

    dom.colorButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextColor = btn.dataset.color;
        if (!COLOR_PRESETS[nextColor] || state.color === nextColor) return;
        state.color = nextColor;
        invalidateResult();
        syncUI();
      });
    });

    dom.btnTweak.addEventListener('click', () => {
      state.tweakOpen = !state.tweakOpen;
      syncUI();
    });

    dom.positionButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const pos = btn.dataset.position;
        if (!pos || state.corner.position === pos) return;
        state.corner.position = pos;
        invalidateResult();
        syncUI();
      });
    });

    dom.sliderTileOpacity.addEventListener('input', (e) => {
      state.tile.opacity = parseInt(e.target.value, 10);
      invalidateResult();
      syncUI();
    });
    dom.sliderTileSize.addEventListener('input', (e) => {
      state.tile.size = parseFloat(e.target.value);
      invalidateResult();
      syncUI();
    });
    dom.sliderTileGap.addEventListener('input', (e) => {
      state.tile.gap = parseFloat(e.target.value);
      invalidateResult();
      syncUI();
    });
    dom.sliderTileAngle.addEventListener('input', (e) => {
      state.tile.angle = parseInt(e.target.value, 10);
      invalidateResult();
      syncUI();
    });
    dom.sliderCornerOpacity.addEventListener('input', (e) => {
      state.corner.opacity = parseInt(e.target.value, 10);
      invalidateResult();
      syncUI();
    });
    dom.sliderCornerSize.addEventListener('input', (e) => {
      state.corner.size = parseFloat(e.target.value);
      invalidateResult();
      syncUI();
    });

    dom.btnGenerate.addEventListener('click', handleGenerate);
    dom.btnReveal.addEventListener('click', handleRevealInFolder);

    // Keyboard shortcuts
    window.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        handleGenerate();
        return;
      }
      const active = document.activeElement;
      if (
        active &&
        (active.tagName === 'INPUT' ||
          active.tagName === 'TEXTAREA' ||
          active.tagName === 'SELECT' ||
          active.isContentEditable)
      ) {
        return;
      }
      if (state.images.length > 1) {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          state.currentIndex = (state.currentIndex - 1 + state.images.length) % state.images.length;
          syncUI();
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          state.currentIndex = (state.currentIndex + 1) % state.images.length;
          syncUI();
        }
      }
    });

    // Register native Wails file drop listener BEFORE custom dragover so our
    // busy-state dropEffect='none' runs after Wails's internal onDragOver.
    if (window.runtime && typeof window.runtime.OnFileDrop === 'function') {
      window.runtime.OnFileDrop((_x, _y, paths) => {
        handleDroppedPaths(paths);
      }, false);
    }

    // HTML5 drag events: toggle visual drop-veil and block WebView default file navigation in both
    // Wails runtime and browser preview; skip browser FileReader on drop when Wails handles paths.
    const isFileDrag = (e) => {
      const types = e.dataTransfer?.types;
      return !types || Array.from(types).includes('Files');
    };

    window.addEventListener('dragenter', (e) => {
      if (!isFileDrag(e)) return;
      e.preventDefault();
      dragDepth++;
      if (!state.isGenerating && !state.isImporting) {
        dom.app.classList.add('drag-over');
      }
    });

    window.addEventListener('dragover', (e) => {
      if (!isFileDrag(e)) return;
      e.preventDefault();
      const busy = state.isGenerating || state.isImporting;
      dom.app.classList.toggle('drag-over', !busy);
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = busy ? 'none' : 'copy';
      }
    });

    window.addEventListener('dragleave', (e) => {
      if (!isFileDrag(e)) return;
      e.preventDefault();
      dragDepth = Math.max(0, dragDepth - 1);
      const outsideViewport =
        e.relatedTarget === null &&
        (e.clientX <= 0 ||
          e.clientY <= 0 ||
          e.clientX >= window.innerWidth ||
          e.clientY >= window.innerHeight);
      if (dragDepth === 0 || outsideViewport) {
        clearDragOver();
      }
    });

    window.addEventListener('dragend', clearDragOver);
    window.addEventListener('blur', clearDragOver);

    window.addEventListener('drop', (e) => {
      if (!isFileDrag(e)) return;
      e.preventDefault();
      clearDragOver();
      if (isWailsRuntime() || state.isGenerating || state.isImporting) return;
      if (e.dataTransfer?.files?.length) {
        handleBrowserFiles(e.dataTransfer.files);
      }
    });

    // Responsive canvas re-render on container resize
    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(() => {
        if (state.images.length > 0) {
          schedulePreviewRender();
        }
      });
      ro.observe(dom.canvasFrame);
    } else {
      window.addEventListener('resize', schedulePreviewRender);
    }
  }

  bindEvents();
  syncUI();
})();
