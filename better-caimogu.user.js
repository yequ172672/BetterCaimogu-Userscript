// ==UserScript==
// @name         BetterCaimogu 助手（踩蘑菇社区增强）
// @namespace    https://github.com/yequ172672/BetterCaimogu-Userscript
// @version      1.2.2
// @description  针对踩蘑菇社区 (caimogu.cc)：1) 发帖/回帖超限图片高质量自动压缩；2) 评论区重复回帖与楼中楼折叠；3) 发帖页自定义多模板保存与一键填入；4) 屏蔽点赞/关注红点并自动已读；5) 钱包页今日收入统计与顶栏通知栏简略收入条。
// @author       yequ172672
// @license      MIT
// @homepageURL  https://github.com/yequ172672/BetterCaimogu-Userscript
// @supportURL   https://github.com/yequ172672/BetterCaimogu-Userscript/issues
// @updateURL    https://raw.githubusercontent.com/yequ172672/BetterCaimogu-Userscript/main/better-caimogu.user.js
// @downloadURL  https://raw.githubusercontent.com/yequ172672/BetterCaimogu-Userscript/main/better-caimogu.user.js
// @icon         https://www.caimogu.cc/favicon.ico
// @match        https://www.caimogu.cc/*
// @run-at       document-end
// @grant        GM_addStyle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        unsafeWindow
// ==/UserScript==

(function () {
  'use strict';

  const DEFAULT_CONFIG = Object.freeze({
    enableAutoCompress: true,
    bodyMaxMB: 1.95,
    headerMaxMB: 4.5,
    enableDuplicateFold: true,
    foldSubReplies: true,
    enablePostTemplates: true,
    enableRedDotFilter: true,
    enableIncomeStats: true,
  });

  const CONFIG_STORAGE_KEY = 'better_caimogu_config_v2';
  const TEMPLATES_STORAGE_KEY = 'better_caimogu_post_templates_v1';
  const INCOME_CACHE_STORAGE_KEY = 'better_caimogu_income_cache_v1';
  const INCOME_CACHE_TTL_TODAY_MS = 10 * 60 * 1000;
  const INCOME_CACHE_TTL_PAST_MS = 24 * 60 * 60 * 1000;
  const HEADER_MIN_WIDTH = 478;
  const HEADER_MIN_HEIGHT = 160;
  const COMMENT_MAX_IMAGES = 3;

  const STYLE_TEXT = `
    .cmg-us-toast-wrap {
      position: fixed;
      top: 20px;
      right: 20px;
      z-index: 2147483647;
      display: flex;
      flex-direction: column;
      gap: 8px;
      pointer-events: none;
    }
    .cmg-us-toast {
      min-width: 220px;
      max-width: 380px;
      padding: 10px 14px;
      border-radius: 8px;
      font-size: 13px;
      line-height: 1.45;
      color: #fff;
      background: rgba(31, 35, 41, 0.92);
      box-shadow: 0 6px 20px rgba(0, 0, 0, 0.22);
      pointer-events: auto;
      transition: opacity 0.2s ease, transform 0.2s ease;
      word-break: break-word;
    }
    .cmg-us-toast--success {
      background: rgba(24, 128, 72, 0.94);
    }
    .cmg-us-toast--warn {
      background: rgba(180, 106, 12, 0.94);
    }
    .cmg-us-toast--error {
      background: rgba(196, 49, 49, 0.94);
    }
    .cmg-dup-hidden {
      display: none !important;
    }
    .cmg-dup-expanded-item {
      border-left: 3px solid #9cb5ff !important;
      padding-left: 10px !important;
      background: rgba(238, 244, 255, 0.45) !important;
    }
    .cmg-dup-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      margin: 8px 0 4px;
      padding: 6px 10px;
      border-radius: 6px;
      background: #f5f7fa;
      border: 1px solid #e4e8f0;
      color: #5c6675;
      font-size: 12px;
      line-height: 1.4;
    }
    .cmg-dup-bar--sub {
      margin: 6px 0 2px;
      padding: 4px 8px;
      font-size: 12px;
    }
    .cmg-dup-bar-text {
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .cmg-dup-toggle-btn {
      flex-shrink: 0;
      padding: 2px 10px;
      border: 1px solid #cfd7e3;
      border-radius: 4px;
      background: #fff;
      color: #3662ec;
      font-size: 12px;
      cursor: pointer;
      transition: background 0.15s ease, border-color 0.15s ease;
    }
    .cmg-dup-toggle-btn:hover {
      background: #eef3ff;
      border-color: #9cb5ff;
    }
    .cmg-dup-toolbar-pill {
      float: right;
      margin-left: auto;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 12px;
      border-radius: 999px;
      border: 1px solid #dce2ec;
      background: #f7f9fc;
      color: #4b5563;
      font-size: 12px;
      cursor: pointer;
      user-select: none;
      transition: all 0.15s ease;
    }
    .cmg-dup-toolbar-pill.is-active {
      border-color: #c2d4ff;
      background: #eef4ff;
      color: #2c55d6;
    }

    /* Red-dot mute */
    html.cmg-mute-social-dots .header > .info > .notice .tabs > .tab[data-type="praise"] .dot,
    html.cmg-mute-social-dots .header > .info > .notice .tabs > .tab[data-type="fans"] .dot,
    html.cmg-mute-social-dots .header > .info > .notice .tabs > .tab[data-type="up"] .dot,
    html.cmg-mute-social-dots .info-container .tabs > .item[data-type="praise"] .dot,
    html.cmg-mute-social-dots .info-container .tabs > .item[data-type="fans"] .dot,
    html.cmg-mute-social-dots .info-container .tabs > .item[data-type="up"] .dot {
      display: none !important;
      visibility: hidden !important;
    }

    /* Post templates bar & modal */
    .cmg-tpl-bar {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
      margin-bottom: 12px;
      padding: 8px 12px;
      border-radius: 8px;
      background: #f6f8fc;
      border: 1px solid #e3e8f2;
      font-size: 13px;
      color: #334155;
    }
    .cmg-tpl-label {
      font-weight: 600;
      color: #1e293b;
      white-space: nowrap;
    }
    .cmg-tpl-select {
      flex: 1 1 180px;
      min-width: 140px;
      height: 30px;
      padding: 0 8px;
      border: 1px solid #cfd7e3;
      border-radius: 6px;
      background: #fff;
      color: #1e293b;
      font-size: 13px;
    }
    .cmg-tpl-btn {
      height: 30px;
      padding: 0 10px;
      border: 1px solid #cfd7e3;
      border-radius: 6px;
      background: #fff;
      color: #334155;
      font-size: 12px;
      cursor: pointer;
      white-space: nowrap;
      transition: background 0.15s ease, border-color 0.15s ease;
    }
    .cmg-tpl-btn:hover {
      background: #eef3ff;
      border-color: #9cb5ff;
      color: #2c55d6;
    }
    .cmg-tpl-btn--primary {
      background: #3662ec;
      border-color: #3662ec;
      color: #fff;
    }
    .cmg-tpl-btn--primary:hover {
      background: #2851d1;
      border-color: #2851d1;
      color: #fff;
    }
    .cmg-tpl-btn--danger {
      color: #c43131;
    }
    .cmg-tpl-btn--danger:hover {
      background: #fff1f2;
      border-color: #fca5a5;
      color: #b91c1c;
    }
    .cmg-tpl-modal-mask {
      position: fixed;
      inset: 0;
      z-index: 2147483640;
      background: rgba(15, 23, 42, 0.48);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
    }
    .cmg-tpl-modal {
      width: 560px;
      max-width: 100%;
      max-height: 85vh;
      display: flex;
      flex-direction: column;
      background: #fff;
      border-radius: 10px;
      box-shadow: 0 16px 40px rgba(15, 23, 42, 0.25);
      overflow: hidden;
    }
    .cmg-tpl-modal-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 12px 16px;
      border-bottom: 1px solid #e5e7eb;
      font-size: 15px;
      font-weight: 600;
      color: #111827;
    }
    .cmg-tpl-modal-body {
      padding: 14px 16px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .cmg-tpl-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 10px 12px;
      border: 1px solid #e5e7eb;
      border-radius: 8px;
      background: #f9fafb;
    }
    .cmg-tpl-row-info {
      min-width: 0;
      flex: 1;
    }
    .cmg-tpl-row-name {
      font-weight: 600;
      font-size: 13px;
      color: #111827;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .cmg-tpl-row-meta {
      margin-top: 2px;
      font-size: 12px;
      color: #6b7280;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .cmg-tpl-row-actions {
      display: flex;
      gap: 6px;
      flex-shrink: 0;
    }
    .cmg-tpl-io-area {
      width: 100%;
      min-height: 90px;
      padding: 8px;
      border: 1px solid #d1d5db;
      border-radius: 6px;
      font-family: monospace;
      font-size: 12px;
      box-sizing: border-box;
      resize: vertical;
    }

    /* Notice income stats panel */
    .cmg-income-card {
      margin-bottom: 12px;
      padding: 14px 18px;
      border-radius: 8px;
      background: #fff;
      border: 1px solid #e6ebf2;
    }
    .cmg-income-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
      margin-bottom: 12px;
    }
    .cmg-income-title {
      font-size: 15px;
      font-weight: 600;
      color: #1e293b;
    }
    .cmg-income-actions {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .cmg-income-pill {
      padding: 3px 10px;
      border-radius: 999px;
      border: 1px solid #dce2ec;
      background: #f8fafc;
      color: #475569;
      font-size: 12px;
      cursor: pointer;
    }
    .cmg-income-pill.is-active {
      border-color: #9cb5ff;
      background: #eef4ff;
      color: #2c55d6;
      font-weight: 600;
    }
    .cmg-income-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 12px;
    }
    .cmg-income-stat {
      padding: 12px 14px;
      border-radius: 8px;
      background: #f7f9fc;
      border: 1px solid #e8edf5;
    }
    .cmg-income-stat-label {
      font-size: 12px;
      color: #64748b;
      margin-bottom: 4px;
    }
    .cmg-income-stat-val {
      font-size: 20px;
      font-weight: 700;
      color: #1e293b;
    }
    .cmg-income-stat-val--gold {
      color: #d97706;
    }
    .cmg-income-stat-val--blue {
      color: #2563eb;
    }
    .cmg-income-stat-sub {
      margin-top: 4px;
      font-size: 12px;
      color: #64748b;
    }
    .cmg-income-details {
      margin-top: 12px;
      padding-top: 10px;
      border-top: 1px dashed #e2e8f0;
      max-height: 260px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .cmg-income-detail-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 12px;
      color: #334155;
      padding: 4px 6px;
      border-radius: 4px;
      background: #f8fafc;
    }
    .cmg-income-detail-left {
      min-width: 0;
      flex: 1;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .cmg-income-detail-amt {
      flex-shrink: 0;
      font-weight: 600;
    }
    .cmg-income-detail-amt--reward {
      color: #d97706;
    }
    .cmg-income-detail-amt--influence {
      color: #2563eb;
    }

    /* Header notice dropdown mini income bar */
    .header > .info > .notice > .float {
      height: auto !important;
    }
    .cmg-notice-income-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 7px 12px;
      border-top: 1px solid #f0f0f0;
      background: #fafbfe;
      font-size: 12px;
      color: #475569;
      line-height: 1.4;
      border-radius: 0 0 8px 8px;
    }
    .cmg-notice-income-summary {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .cmg-notice-income-gold {
      font-weight: 600;
      color: #d97706;
    }
    .cmg-notice-income-inf {
      font-weight: 600;
      color: #2563eb;
    }
    .cmg-notice-income-right {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      flex-shrink: 0;
    }
    .cmg-notice-income-refresh {
      padding: 1px 6px;
      border: 1px solid #d5dce6;
      border-radius: 4px;
      background: #fff;
      color: #475569;
      font-size: 11px;
      cursor: pointer;
    }
    .cmg-notice-income-refresh:hover {
      border-color: #9cb5ff;
      color: #2563eb;
    }
    .cmg-notice-income-link {
      color: #3662ec !important;
      text-decoration: none;
      font-weight: 500;
      white-space: nowrap;
    }
    .cmg-notice-income-link:hover {
      text-decoration: underline;
    }
  `;

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function renameToJpeg(filename) {
    const raw = typeof filename === 'string' && filename.trim() ? filename.trim() : 'image.jpg';
    const dotIdx = raw.lastIndexOf('.');
    const base = dotIdx > 0 ? raw.slice(0, dotIdx) : raw;
    return `${base}.jpg`;
  }

  function createConfigStore(gmGet, gmSet, storage) {
    function load() {
      let saved = null;
      try {
        if (typeof gmGet === 'function') {
          saved = gmGet(CONFIG_STORAGE_KEY, null);
        } else if (storage) {
          const raw = storage.getItem(CONFIG_STORAGE_KEY);
          saved = raw ? JSON.parse(raw) : null;
        }
      } catch (_) {
        saved = null;
      }
      if (typeof saved === 'string') {
        try {
          saved = JSON.parse(saved);
        } catch (_) {
          saved = null;
        }
      }
      return Object.assign({}, DEFAULT_CONFIG, saved && typeof saved === 'object' ? saved : {});
    }

    function save(nextConfig) {
      const merged = Object.assign({}, DEFAULT_CONFIG, nextConfig || {});
      try {
        if (typeof gmSet === 'function') {
          gmSet(CONFIG_STORAGE_KEY, merged);
        } else if (storage) {
          storage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(merged));
        }
      } catch (_) {
        // Ignore storage write failure in restricted contexts
      }
      return merged;
    }

    return { load, save };
  }

  function createToastManager(doc) {
    let wrap = null;

    function ensureWrap() {
      if (!doc || !doc.body) return null;
      if (wrap && wrap.isConnected) return wrap;
      wrap = doc.createElement('div');
      wrap.className = 'cmg-us-toast-wrap';
      doc.body.appendChild(wrap);
      return wrap;
    }

    function show(message, type = 'info', durationMs = 3200) {
      const container = ensureWrap();
      if (!container) return null;
      const el = doc.createElement('div');
      el.className = `cmg-us-toast cmg-us-toast--${type}`;
      el.textContent = String(message || '');
      container.appendChild(el);
      if (durationMs > 0) {
        setTimeout(() => {
          el.style.opacity = '0';
          el.style.transform = 'translateY(-4px)';
          setTimeout(() => el.remove(), 220);
        }, durationMs);
      }
      return el;
    }

    return { show };
  }

  function injectStyles(doc, gmAddStyle) {
    if (typeof gmAddStyle === 'function') {
      gmAddStyle(STYLE_TEXT);
      return;
    }
    if (!doc || !doc.head) return;
    if (doc.getElementById('cmg-userscript-style')) return;
    const styleEl = doc.createElement('style');
    styleEl.id = 'cmg-userscript-style';
    styleEl.textContent = STYLE_TEXT;
    doc.head.appendChild(styleEl);
  }

  function createDefaultImageDeps(win, doc) {
    async function decodeImage(file) {
      if (win && typeof win.createImageBitmap === 'function') {
        const bitmap = await win.createImageBitmap(file);
        return {
          width: bitmap.width,
          height: bitmap.height,
          source: bitmap,
          close: () => {
            if (typeof bitmap.close === 'function') bitmap.close();
          },
        };
      }
      const urlApi = (win && win.URL) || URL;
      const objectUrl = urlApi.createObjectURL(file);
      return new Promise((resolve, reject) => {
        const ImageCtor = (win && win.Image) || Image;
        const img = new ImageCtor();
        img.onload = () => {
          resolve({
            width: img.naturalWidth || img.width,
            height: img.naturalHeight || img.height,
            source: img,
            close: () => urlApi.revokeObjectURL(objectUrl),
          });
        };
        img.onerror = (err) => {
          urlApi.revokeObjectURL(objectUrl);
          reject(err || new Error('Failed to decode image'));
        };
        img.src = objectUrl;
      });
    }

    function createCanvas(width, height) {
      if (win && typeof win.OffscreenCanvas === 'function') {
        return new win.OffscreenCanvas(width, height);
      }
      const canvas = doc.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      return canvas;
    }

    function canvasToBlob(canvas, mimeType, quality) {
      if (typeof canvas.convertToBlob === 'function') {
        return canvas.convertToBlob({ type: mimeType, quality });
      }
      return new Promise((resolve) => {
        canvas.toBlob((blob) => resolve(blob), mimeType, quality);
      });
    }

    function createFile(parts, name, options) {
      const FileCtor = (win && win.File) || File;
      return new FileCtor(parts, name, options);
    }

    return { decodeImage, createCanvas, canvasToBlob, createFile };
  }

  /**
   * Compress an image File to fit within `maxBytes` via fast binary-search quality
   * tuning and gentle proportional downscaling while preserving native resolution
   * first and respecting minimum dimension bounds.
   */
  async function compressImageFile(file, options = {}) {
    const {
      maxBytes,
      minWidth = 0,
      minHeight = 0,
      initialQuality = 0.99,
      minQuality = 0.72,
      fallbackMinQuality = 0.55,
      maxDimension = 0,
      maxCanvasDimension = 12000,
      maxCanvasPixels = 32_000_000,
      maxScaleRounds = 5,
      binarySearchSteps = 4,
      earlyExitRatio = 0.92,
      deps = null,
    } = options;

    if (!file || typeof file.type !== 'string' || !file.type.startsWith('image/')) {
      return {
        file,
        compressed: false,
        originalSize: file ? file.size : 0,
        finalSize: file ? file.size : 0,
        withinLimit: true,
        encodeCount: 0,
      };
    }

    if (Number.isFinite(maxBytes) && file.size <= maxBytes) {
      return {
        file,
        compressed: false,
        originalSize: file.size,
        finalSize: file.size,
        withinLimit: true,
        encodeCount: 0,
      };
    }

    if (file.type === 'image/gif') {
      return {
        file,
        compressed: false,
        skippedGif: true,
        originalSize: file.size,
        finalSize: file.size,
        withinLimit: false,
        encodeCount: 0,
      };
    }

    const activeDeps = deps || createDefaultImageDeps(
      typeof window !== 'undefined' ? window : null,
      typeof document !== 'undefined' ? document : null
    );

    const decoded = await activeDeps.decodeImage(file);
    let encodeCount = 0;

    function buildCompressedResult(blob, width, height) {
      const compressedFile = activeDeps.createFile(
        [blob],
        renameToJpeg(file.name),
        { type: 'image/jpeg', lastModified: Date.now() }
      );
      return {
        file: compressedFile,
        compressed: true,
        originalSize: file.size,
        finalSize: compressedFile.size,
        width,
        height,
        withinLimit: !Number.isFinite(maxBytes) || compressedFile.size <= maxBytes,
        encodeCount,
      };
    }

    try {
      const origW = Math.max(1, Number(decoded.width) || 1);
      const origH = Math.max(1, Number(decoded.height) || 1);
      const effectiveMinW = minWidth > 0 && origW >= minWidth ? minWidth : 1;
      const effectiveMinH = minHeight > 0 && origH >= minHeight ? minHeight : 1;

      const minScale = Math.max(effectiveMinW / origW, effectiveMinH / origH);
      let initialScale = 1;
      if (maxDimension > 0 && Math.max(origW, origH) > maxDimension) {
        initialScale = Math.min(initialScale, maxDimension / Math.max(origW, origH));
      }
      if (maxCanvasDimension > 0 && Math.max(origW, origH) * initialScale > maxCanvasDimension) {
        initialScale = Math.min(initialScale, maxCanvasDimension / Math.max(origW, origH));
      }
      if (maxCanvasPixels > 0 && origW * origH * initialScale * initialScale > maxCanvasPixels) {
        initialScale = Math.min(initialScale, Math.sqrt(maxCanvasPixels / (origW * origH)));
      }
      initialScale = Math.max(minScale, initialScale);

      let currentW = Math.max(effectiveMinW, Math.round(origW * initialScale));
      let currentH = Math.max(effectiveMinH, Math.round(origH * initialScale));

      const highQ = Math.max(initialQuality, minQuality);
      const lowQ = Math.min(initialQuality, minQuality);
      let smallestBlob = null;

      async function binarySearchQuality(canvas, loStart, hiStart, initialBest) {
        let lo = loStart;
        let hi = hiStart;
        let bestUnderLimit = initialBest;
        for (let step = 0; step < binarySearchSteps; step++) {
          if (bestUnderLimit.size >= maxBytes * earlyExitRatio) break;
          const mid = Number(((lo + hi) / 2).toFixed(3));
          if (mid <= lo || mid >= hi) break;
          const blobMid = await activeDeps.canvasToBlob(canvas, 'image/jpeg', mid);
          encodeCount += 1;
          if (!blobMid) break;
          if (!smallestBlob || blobMid.size < smallestBlob.size) {
            smallestBlob = blobMid;
          }
          if (blobMid.size <= maxBytes) {
            bestUnderLimit = blobMid;
            lo = mid;
          } else {
            hi = mid;
          }
        }
        return bestUnderLimit;
      }

      for (let round = 0; round < maxScaleRounds; round++) {
        const canvas = activeDeps.createCanvas(currentW, currentH);
        const ctx = canvas.getContext('2d');
        if (ctx) {
          // Fill white so transparent PNG/WebP images don't get black backgrounds in JPEG
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, currentW, currentH);
          ctx.drawImage(decoded.source, 0, 0, currentW, currentH);
        }

        const hi = highQ;
        const lo = lowQ;

        const blobHi = await activeDeps.canvasToBlob(canvas, 'image/jpeg', hi);
        encodeCount += 1;
        if (blobHi && (!smallestBlob || blobHi.size < smallestBlob.size)) {
          smallestBlob = blobHi;
        }
        if (blobHi && (!Number.isFinite(maxBytes) || blobHi.size <= maxBytes)) {
          return buildCompressedResult(blobHi, currentW, currentH);
        }

        let probeSize = blobHi ? blobHi.size : 0;

        if (lo < hi) {
          const blobLo = await activeDeps.canvasToBlob(canvas, 'image/jpeg', lo);
          encodeCount += 1;
          if (blobLo && (!smallestBlob || blobLo.size < smallestBlob.size)) {
            smallestBlob = blobLo;
          }
          if (blobLo) {
            probeSize = blobLo.size;
            if (blobLo.size <= maxBytes) {
              const best = await binarySearchQuality(canvas, lo, hi, blobLo);
              return buildCompressedResult(best, currentW, currentH);
            }
          }
        }

        // Min quality still exceeded maxBytes: compute gentler proportional scale factor
        let scaleFactor = 0.9;
        if (Number.isFinite(maxBytes) && probeSize > maxBytes && probeSize > 0) {
          const ratio = maxBytes / probeSize;
          scaleFactor = Math.min(0.9, Math.max(0.65, Math.sqrt(ratio) * 0.95));
        }

        const nextW = Math.round(currentW * scaleFactor);
        const nextH = Math.round(currentH * scaleFactor);
        let canScaleFurther = true;
        let targetW = nextW;
        let targetH = nextH;

        if (nextW < effectiveMinW || nextH < effectiveMinH) {
          const clampedW = Math.max(effectiveMinW, Math.round(origW * minScale));
          const clampedH = Math.max(effectiveMinH, Math.round(origH * minScale));
          if (clampedW === currentW && clampedH === currentH) {
            canScaleFurther = false;
          } else {
            targetW = clampedW;
            targetH = clampedH;
          }
        } else if (nextW < 64 || nextH < 64) {
          canScaleFurther = false;
        }

        const isFinalRound = round === maxScaleRounds - 1;
        if ((!canScaleFurther || isFinalRound) && fallbackMinQuality < lo) {
          const blobFallback = await activeDeps.canvasToBlob(canvas, 'image/jpeg', fallbackMinQuality);
          encodeCount += 1;
          if (blobFallback && (!smallestBlob || blobFallback.size < smallestBlob.size)) {
            smallestBlob = blobFallback;
          }
          if (blobFallback && blobFallback.size <= maxBytes) {
            const best = await binarySearchQuality(canvas, fallbackMinQuality, lo, blobFallback);
            return buildCompressedResult(best, currentW, currentH);
          }
        }

        if (!canScaleFurther) break;
        currentW = targetW;
        currentH = targetH;
      }

      if (smallestBlob && smallestBlob.size < file.size) {
        return buildCompressedResult(smallestBlob, currentW, currentH);
      }

      return {
        file,
        compressed: false,
        originalSize: file.size,
        finalSize: file.size,
        withinLimit: !Number.isFinite(maxBytes) || file.size <= maxBytes,
        encodeCount,
      };
    } finally {
      if (typeof decoded.close === 'function') {
        decoded.close();
      }
    }
  }

  async function mapWithConcurrency(items, limit, worker) {
    if (!items || items.length === 0) return [];
    const results = new Array(items.length);
    const concurrency = Math.max(1, Math.min(limit, items.length));
    let nextIdx = 0;

    async function runWorker() {
      while (nextIdx < items.length) {
        const idx = nextIdx++;
        results[idx] = await worker(items[idx], idx);
      }
    }

    await Promise.all(Array.from({ length: concurrency }, () => runWorker()));
    return results;
  }

  function dataUrlToFile(dataUrl, filename = 'pasted.png', win = null) {
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) return null;
    try {
      const commaIdx = dataUrl.indexOf(',');
      if (commaIdx < 0) return null;
      const meta = dataUrl.slice(5, commaIdx);
      const body = dataUrl.slice(commaIdx + 1);
      const mime = meta.split(';')[0] || 'image/png';
      const isBase64 = meta.includes(';base64');
      const decodeBase64 = (win && win.atob) || (typeof atob === 'function' ? atob : null);
      let bytes;
      if (isBase64 && decodeBase64) {
        const binary = decodeBase64(body);
        bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
      } else {
        const decoded = decodeURIComponent(body);
        bytes = new Uint8Array(decoded.length);
        for (let i = 0; i < decoded.length; i++) {
          bytes[i] = decoded.charCodeAt(i);
        }
      }
      const ext = mime.split('/')[1]?.split('+')[0] || 'png';
      const finalName = filename.includes('.') ? filename : `${filename}.${ext}`;
      const FileCtor = (win && win.File) || File;
      return new FileCtor([bytes], finalName, { type: mime, lastModified: Date.now() });
    } catch (_) {
      return null;
    }
  }

  function isPureImagePaste(plainText, htmlText) {
    const cleanPlain = String(plainText || '').replace(/[\u200B-\u200D\uFEFF\s]/g, '');
    if (cleanPlain.length > 0) return false;
    if (typeof htmlText === 'string' && htmlText.trim()) {
      const withoutImgs = htmlText
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/<img\b[^>]*>/gi, '')
        .replace(/<[^>]+>/g, '')
        .replace(/&nbsp;|[\u200B-\u200D\uFEFF\s]/g, '');
      if (withoutImgs.length > 0) return false;
    }
    return true;
  }

  function extractPastedImages(clipboardData, win = null) {
    if (!clipboardData) return { files: [], hasHtml: false, pureImage: false };

    const plainText = typeof clipboardData.getData === 'function' ? clipboardData.getData('text/plain') : '';
    const htmlText = typeof clipboardData.getData === 'function' ? clipboardData.getData('text/html') : '';
    const files = [];

    const items = clipboardData.items ? Array.from(clipboardData.items) : [];
    for (const item of items) {
      if (item && item.kind === 'file' && typeof item.type === 'string' && item.type.startsWith('image/')) {
        const f = typeof item.getAsFile === 'function' ? item.getAsFile() : null;
        if (f) files.push(f);
      }
    }

    if (files.length === 0 && clipboardData.files && clipboardData.files.length > 0) {
      for (const f of Array.from(clipboardData.files)) {
        if (f && typeof f.type === 'string' && f.type.startsWith('image/')) {
          files.push(f);
        }
      }
    }

    if (files.length === 0 && typeof htmlText === 'string' && htmlText) {
      const dataUrlRegex = /<img\b[^>]*\bsrc=["'](data:image\/[^"']+)["'][^>]*>/gi;
      let match;
      let idx = 0;
      while ((match = dataUrlRegex.exec(htmlText)) !== null) {
        idx += 1;
        const file = dataUrlToFile(match[1], `pasted-${idx}.png`, win);
        if (file) files.push(file);
      }
    }

    return {
      files,
      hasHtml: Boolean(htmlText && htmlText.trim()),
      pureImage: files.length > 0 && isPureImagePaste(plainText, htmlText),
    };
  }

  function shouldHandleCommentBoxPaste(uploadInput, extraction, maxBytes) {
    if (!uploadInput || !extraction || !extraction.pureImage || extraction.files.length === 0) {
      return false;
    }
    const anyOversized = extraction.files.some((f) => f.size > maxBytes);
    const hasRawFileWithoutHtml = !extraction.hasHtml;
    return anyOversized || hasRawFileWithoutHtml;
  }

  function normalizeCommentText(text) {
    return String(text || '')
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(/\u3000/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function extractMediaToken(rawUrl, prefix) {
    if (typeof rawUrl !== 'string') return '';
    const trimmed = rawUrl.trim();
    if (!trimmed) return '';
    let normalized = trimmed;
    try {
      const u = new URL(trimmed, 'https://www.caimogu.cc');
      normalized = u.pathname;
    } catch (_) {
      normalized = trimmed.split('?')[0].split('#')[0];
    }
    if (prefix === 'img' && normalized.endsWith('/image/placeholder.gif')) {
      return '';
    }
    if (prefix === 'emoji') {
      const idx = normalized.lastIndexOf('/');
      if (idx >= 0) normalized = normalized.slice(idx + 1);
    }
    return `[${prefix}:${normalized.toLowerCase()}]`;
  }

  function collectCommentNodeTokens(node, isSubReply) {
    if (!node) return '';
    if (node.nodeType === 3) {
      return node.nodeValue || '';
    }
    if (node.nodeType !== 1) return '';

    const tag = (node.tagName || '').toUpperCase();
    const classList = node.classList;

    if (isSubReply) {
      if (
        (tag === 'A' && classList && (classList.contains('reply-from') || classList.contains('reply-to'))) ||
        (tag === 'I' && classList && classList.contains('icon-reply-to'))
      ) {
        return '';
      }
    }

    if (tag === 'BR') return ' ';

    if (classList && classList.contains('emoji-inline')) {
      const img = node.querySelector ? node.querySelector('img') : null;
      const src = img ? (img.getAttribute('src') || '') : '';
      const token = extractMediaToken(src, 'emoji');
      return token ? ` ${token} ` : '';
    }

    if (tag === 'IMG') {
      const src = node.getAttribute('data-source') || node.getAttribute('data-original') || node.getAttribute('src') || '';
      const prefix = classList && classList.contains('emoji') ? 'emoji' : 'img';
      const token = extractMediaToken(src, prefix);
      return token ? ` ${token} ` : '';
    }

    const blockTags = tag === 'P' || tag === 'DIV' || tag === 'LI' || tag === 'BLOCKQUOTE';
    let inner = '';
    const children = node.childNodes ? Array.from(node.childNodes) : [];
    for (const child of children) {
      inner += collectCommentNodeTokens(child, isSubReply);
    }
    return blockTags ? ` ${inner} ` : inner;
  }

  function getDirectChildren(parent, className) {
    if (!parent || !parent.children) return [];
    const list = Array.from(parent.children);
    return className ? list.filter((el) => el.classList && el.classList.contains(className)) : list;
  }

  function getDirectChild(parent, className) {
    return getDirectChildren(parent, className)[0] || null;
  }

  /**
   * Compute a canonical comparison key for a top-level or sub-reply comment item.
   * Returns null when the item has no comparable text or media content.
   */
  function computeCommentSignature(itemEl, isSubReply = false) {
    if (!itemEl) return null;
    const infoEl = getDirectChild(itemEl, 'info');
    if (!infoEl) return null;

    const commentEl = getDirectChild(infoEl, 'comment');
    const textPart = commentEl ? normalizeCommentText(collectCommentNodeTokens(commentEl, isSubReply)) : '';

    const imageTokens = [];
    const imageBox = getDirectChild(infoEl, 'image');
    if (imageBox && imageBox.querySelectorAll) {
      for (const img of Array.from(imageBox.querySelectorAll('img'))) {
        const src = img.getAttribute('data-source') || img.getAttribute('data-original') || img.getAttribute('src') || '';
        const prefix = img.classList && img.classList.contains('emoji') ? 'emoji' : 'img';
        const token = extractMediaToken(src, prefix);
        if (token) imageTokens.push(token);
      }
    }

    const combined = [textPart, imageTokens.join(' ')].filter(Boolean).join(' ').trim();
    return combined || null;
  }

  function getCommentAuthorName(itemEl, isSubReply = false) {
    if (!itemEl) return '匿名用户';
    const infoEl = getDirectChild(itemEl, 'info');
    if (!infoEl) return '匿名用户';

    if (isSubReply) {
      const commentEl = getDirectChild(infoEl, 'comment');
      const fromEl = (commentEl && getDirectChild(commentEl, 'reply-from')) || (infoEl.querySelector && infoEl.querySelector('a.reply-from'));
      if (fromEl && fromEl.textContent.trim()) return fromEl.textContent.trim();
    }

    if (infoEl.querySelector) {
      const nickEl = infoEl.querySelector('.nickname-container .nickname a') || infoEl.querySelector('.nickname-container .nickname');
      if (nickEl && nickEl.textContent.trim()) return nickEl.textContent.trim();
    }
    return '匿名用户';
  }

  function isPinnedOrSelectedItem(itemEl) {
    if (!itemEl || !itemEl.classList) return false;
    if (itemEl.classList.contains('selected-comment-item')) return true;
    const pinned = itemEl.querySelector && itemEl.querySelector('.nickname-container .pin-top.active');
    return Boolean(pinned);
  }

  function resetCommentListFolding(listEl) {
    if (!listEl || !listEl.querySelectorAll) return;
    for (const bar of Array.from(listEl.querySelectorAll('.cmg-dup-bar'))) {
      bar.remove();
    }
    for (const hidden of Array.from(listEl.querySelectorAll('.cmg-dup-hidden'))) {
      hidden.classList.remove('cmg-dup-hidden');
    }
    for (const expanded of Array.from(listEl.querySelectorAll('.cmg-dup-expanded-item'))) {
      expanded.classList.remove('cmg-dup-expanded-item');
    }
  }

  function formatAuthorSummary(names) {
    const unique = [];
    const seen = new Set();
    for (const n of names) {
      const clean = (n || '').trim();
      if (clean && !seen.has(clean)) {
        seen.add(clean);
        unique.push(clean);
      }
    }
    if (unique.length === 0) return '';
    if (unique.length <= 3) return unique.join('、');
    return `${unique.slice(0, 3).join('、')}等`;
  }

  /**
   * Fold duplicate direct `.item` children inside a single `.comment-list` or `.reply > .list`.
   * Returns statistics about folded items.
   */
  function foldCommentList(listEl, options = {}) {
    const {
      isSubReply = false,
      doc = typeof document !== 'undefined' ? document : null,
      expandedKeys = null,
    } = options;

    if (!listEl || !doc) {
      return { foldedCount: 0, hiddenSubReplyCount: 0, groupCount: 0 };
    }

    // Clear only direct-level bars & hidden classes in this list before re-evaluating
    const directItems = getDirectChildren(listEl, 'item');
    for (const item of directItems) {
      item.classList.remove('cmg-dup-hidden', 'cmg-dup-expanded-item');
      const infoEl = getDirectChild(item, 'info');
      if (infoEl) {
        for (const bar of getDirectChildren(infoEl, 'cmg-dup-bar')) {
          bar.remove();
        }
      }
    }

    const groups = new Map();
    for (const item of directItems) {
      const sig = computeCommentSignature(item, isSubReply);
      if (!sig) continue;
      if (!groups.has(sig)) groups.set(sig, []);
      groups.get(sig).push(item);
    }

    let foldedCount = 0;
    let hiddenSubReplyCount = 0;
    let groupCount = 0;

    for (const [sig, items] of groups.entries()) {
      if (items.length < 2) continue;
      groupCount += 1;

      const repIndex = items.findIndex((it) => isPinnedOrSelectedItem(it));
      const representative = repIndex >= 0 ? items[repIndex] : items[0];
      const duplicates = items.filter((it) => it !== representative);
      const groupKey = `${isSubReply ? 'sub' : 'top'}:${sig}`;
      const isExpanded = Boolean(expandedKeys && expandedKeys.has(groupKey));

      const dupAuthors = [];
      let groupSubReplies = 0;
      let anchor = representative;
      for (const dup of duplicates) {
        // Place duplicates directly after the representative item so expanding shows them inline
        if (typeof listEl.insertBefore === 'function' && dup.previousSibling !== anchor) {
          listEl.insertBefore(dup, anchor.nextSibling || null);
        }
        anchor = dup;

        dup.classList.toggle('cmg-dup-hidden', !isExpanded);
        dup.classList.toggle('cmg-dup-expanded-item', isExpanded);
        dupAuthors.push(getCommentAuthorName(dup, isSubReply));
        if (!isSubReply) {
          const dupInfo = getDirectChild(dup, 'info');
          const dupReply = dupInfo ? getDirectChild(dupInfo, 'reply') : null;
          const dupSubList = dupReply ? getDirectChild(dupReply, 'list') : null;
          if (dupSubList) {
            groupSubReplies += getDirectChildren(dupSubList, 'item').length;
          }
        }
      }

      foldedCount += duplicates.length;
      hiddenSubReplyCount += groupSubReplies;

      const repInfo = getDirectChild(representative, 'info');
      if (!repInfo) continue;

      const bar = doc.createElement('div');
      bar.className = isSubReply ? 'cmg-dup-bar cmg-dup-bar--sub' : 'cmg-dup-bar';

      const textSpan = doc.createElement('span');
      textSpan.className = 'cmg-dup-bar-text';
      const authorText = formatAuthorSummary(dupAuthors);
      const authorSuffix = authorText ? `（${authorText}）` : '';
      const subSuffix = groupSubReplies > 0 ? `，含 ${groupSubReplies} 条楼中楼` : '';
      const labelNoun = isSubReply ? '重复回复' : '重复回帖';
      textSpan.textContent = `已折叠 ${duplicates.length} 条${labelNoun}${authorSuffix}${subSuffix}`;

      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'cmg-dup-toggle-btn';
      btn.textContent = isExpanded ? '收起重复' : '展开查看';
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const currentlyHidden = duplicates.some((d) => d.classList.contains('cmg-dup-hidden'));
        for (const d of duplicates) {
          d.classList.toggle('cmg-dup-hidden', !currentlyHidden);
          d.classList.toggle('cmg-dup-expanded-item', currentlyHidden);
        }
        if (expandedKeys) {
          if (currentlyHidden) expandedKeys.add(groupKey);
          else expandedKeys.delete(groupKey);
        }
        btn.textContent = currentlyHidden ? '收起重复' : '展开查看';
      });

      bar.appendChild(textSpan);
      bar.appendChild(btn);

      const replyContainer = Array.from(repInfo.children).find((c) => c.classList && c.classList.contains('reply'));
      if (replyContainer) {
        repInfo.insertBefore(bar, replyContainer);
      } else {
        repInfo.appendChild(bar);
      }
    }

    return { foldedCount, hiddenSubReplyCount, groupCount };
  }

  function foldAllComments(commentListEl, options = {}) {
    const {
      enabled = true,
      foldSubReplies = true,
      doc = typeof document !== 'undefined' ? document : null,
      expandedKeys = null,
    } = options;

    if (!commentListEl || !doc) {
      return { foldedCount: 0, hiddenSubReplyCount: 0, groupCount: 0 };
    }

    if (!enabled) {
      resetCommentListFolding(commentListEl);
      return { foldedCount: 0, hiddenSubReplyCount: 0, groupCount: 0 };
    }

    const topStats = foldCommentList(commentListEl, {
      isSubReply: false,
      doc,
      expandedKeys,
    });

    let subFolded = 0;
    let subGroups = 0;

    if (foldSubReplies) {
      const topItems = getDirectChildren(commentListEl, 'item');
      for (const topItem of topItems) {
        const infoEl = getDirectChild(topItem, 'info');
        const replyEl = infoEl ? getDirectChild(infoEl, 'reply') : null;
        const subList = replyEl ? getDirectChild(replyEl, 'list') : null;
        if (!subList) continue;
        const subStats = foldCommentList(subList, {
          isSubReply: true,
          doc,
          expandedKeys,
        });
        subFolded += subStats.foldedCount;
        subGroups += subStats.groupCount;
      }
    }

    return {
      foldedCount: topStats.foldedCount + subFolded,
      topFoldedCount: topStats.foldedCount,
      subFoldedCount: subFolded,
      hiddenSubReplyCount: topStats.hiddenSubReplyCount,
      groupCount: topStats.groupCount + subGroups,
    };
  }

  function formatLocalDate(date = new Date()) {
    const d = date instanceof Date ? date : new Date(date);
    if (Number.isNaN(d.getTime())) return '';
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function createTemplateStore(gmGet, gmSet, storage) {
    function parseEnvelope(raw) {
      let data = raw;
      if (data === null || data === undefined || data === '') return null;
      if (typeof data === 'string') {
        try {
          data = JSON.parse(data);
        } catch (_) {
          return null;
        }
      }
      if (Array.isArray(data)) {
        let maxTs = 0;
        for (const item of data) {
          if (item && typeof item === 'object') {
            const ts = Number(item.updatedAt);
            if (Number.isFinite(ts) && ts > maxTs) maxTs = ts;
          }
        }
        return {
          v: 1,
          updatedAt: data.length > 0 ? Math.max(1, maxTs) : 0,
          items: data,
        };
      }
      if (data && typeof data === 'object' && Array.isArray(data.items)) {
        const ts = Number(data.updatedAt);
        return {
          v: Number.isFinite(Number(data.v)) ? Number(data.v) : 2,
          updatedAt: Number.isFinite(ts) ? ts : (data.items.length > 0 ? 1 : 0),
          items: data.items,
        };
      }
      return null;
    }

    function readFromGm() {
      if (typeof gmGet !== 'function') return null;
      try {
        return parseEnvelope(gmGet(TEMPLATES_STORAGE_KEY, null));
      } catch (_) {
        return null;
      }
    }

    function readFromLocalStorage() {
      if (!storage || typeof storage.getItem !== 'function') return null;
      try {
        return parseEnvelope(storage.getItem(TEMPLATES_STORAGE_KEY));
      } catch (_) {
        return null;
      }
    }

    function writeToGm(envelope) {
      if (typeof gmSet !== 'function') return { attempted: false, ok: false };
      try {
        gmSet(TEMPLATES_STORAGE_KEY, envelope);
        return { attempted: true, ok: true };
      } catch (err) {
        return { attempted: true, ok: false, error: err };
      }
    }

    function writeToLocalStorage(envelope) {
      if (!storage || typeof storage.setItem !== 'function') return { attempted: false, ok: false };
      try {
        storage.setItem(TEMPLATES_STORAGE_KEY, JSON.stringify(envelope));
        return { attempted: true, ok: true };
      } catch (err) {
        return { attempted: true, ok: false, error: err };
      }
    }

    function readState() {
      const gmState = readFromGm();
      const lsState = readFromLocalStorage();

      if (!gmState && !lsState) {
        return { updatedAt: 0, items: [] };
      }
      if (gmState && !lsState) {
        if (gmState.items.length > 0 || gmState.v >= 2) {
          writeToLocalStorage({ v: 2, updatedAt: gmState.updatedAt, items: gmState.items });
        }
        return { updatedAt: gmState.updatedAt, items: gmState.items };
      }
      if (!gmState && lsState) {
        if (lsState.items.length > 0 || lsState.v >= 2) {
          writeToGm({ v: 2, updatedAt: lsState.updatedAt, items: lsState.items });
        }
        return { updatedAt: lsState.updatedAt, items: lsState.items };
      }

      if (gmState.updatedAt > lsState.updatedAt) {
        writeToLocalStorage({ v: 2, updatedAt: gmState.updatedAt, items: gmState.items });
        return { updatedAt: gmState.updatedAt, items: gmState.items };
      }
      if (lsState.updatedAt > gmState.updatedAt) {
        writeToGm({ v: 2, updatedAt: lsState.updatedAt, items: lsState.items });
        return { updatedAt: lsState.updatedAt, items: lsState.items };
      }

      if (lsState.items.length > gmState.items.length) {
        writeToGm({ v: 2, updatedAt: lsState.updatedAt, items: lsState.items });
        return { updatedAt: lsState.updatedAt, items: lsState.items };
      }
      if (gmState.items.length > lsState.items.length) {
        writeToLocalStorage({ v: 2, updatedAt: gmState.updatedAt, items: gmState.items });
        return { updatedAt: gmState.updatedAt, items: gmState.items };
      }

      return { updatedAt: gmState.updatedAt, items: gmState.items };
    }

    function writeState(items, updatedAt) {
      const envelope = {
        v: 2,
        updatedAt: Number.isFinite(Number(updatedAt)) ? Number(updatedAt) : Date.now(),
        items,
      };
      const gmRes = writeToGm(envelope);
      const lsRes = writeToLocalStorage(envelope);
      if (!gmRes.ok && !lsRes.ok) {
        if (!gmRes.attempted && !lsRes.attempted) {
          throw new Error('没有可用的本地存储，模板无法持久保存');
        }
        const reason =
          (lsRes.error && lsRes.error.message) ||
          (gmRes.error && gmRes.error.message) ||
          '写入失败';
        throw new Error(`模板保存失败：${reason}`);
      }
      return envelope;
    }

    function normalizeTemplate(item) {
      if (!item || typeof item !== 'object') return null;
      const name = typeof item.name === 'string' ? item.name.trim() : '';
      if (!name) return null;
      const id =
        typeof item.id === 'string' && item.id.trim()
          ? item.id.trim()
          : `tpl_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const tagIds = Array.isArray(item.tagIds)
        ? item.tagIds.map((t) => String(t)).filter(Boolean)
        : [];
      return {
        id,
        name,
        title: typeof item.title === 'string' ? item.title : '',
        contentHtml: typeof item.contentHtml === 'string' ? item.contentHtml : '',
        circleId: item.circleId !== undefined && item.circleId !== null && String(item.circleId).trim()
          ? String(item.circleId).trim()
          : null,
        tagIds,
        updatedAt: Number.isFinite(Number(item.updatedAt)) ? Number(item.updatedAt) : Date.now(),
      };
    }

    function normalizeItems(rawItems) {
      return rawItems
        .map(normalizeTemplate)
        .filter(Boolean)
        .sort((a, b) => b.updatedAt - a.updatedAt);
    }

    function list() {
      return normalizeItems(readState().items);
    }

    function saveNew(payload) {
      const current = readState();
      const nextTs = Math.max(Date.now(), Number(current.updatedAt || 0) + 1);
      const normalized = normalizeTemplate(Object.assign({}, payload, { id: null, updatedAt: nextTs }));
      if (!normalized) throw new Error('模板名称不能为空');
      const items = normalizeItems(current.items);
      items.unshift(normalized);
      writeState(items, nextTs);
      return normalized;
    }

    function update(id, patch) {
      const targetId = String(id || '').trim();
      const current = readState();
      const items = normalizeItems(current.items);
      const idx = items.findIndex((t) => t.id === targetId);
      if (idx < 0) return null;
      const nextTs = Math.max(Date.now(), Number(current.updatedAt || 0) + 1);
      const updated = normalizeTemplate(
        Object.assign({}, items[idx], patch || {}, { id: targetId, updatedAt: nextTs })
      );
      if (!updated) throw new Error('模板名称不能为空');
      items[idx] = updated;
      writeState(items, nextTs);
      return updated;
    }

    function remove(id) {
      const targetId = String(id || '').trim();
      const current = readState();
      const items = normalizeItems(current.items);
      const filtered = items.filter((t) => t.id !== targetId);
      if (filtered.length === items.length) return false;
      const nextTs = Math.max(Date.now(), Number(current.updatedAt || 0) + 1);
      writeState(filtered, nextTs);
      return true;
    }

    function exportJson() {
      return JSON.stringify(list(), null, 2);
    }

    function importJson(jsonText) {
      let parsed;
      try {
        parsed = JSON.parse(String(jsonText || ''));
      } catch (_) {
        throw new Error('JSON 格式无效');
      }
      const arr = Array.isArray(parsed)
        ? parsed
        : parsed && Array.isArray(parsed.templates)
          ? parsed.templates
          : null;
      if (!arr) throw new Error('模板 JSON 必须为数组');

      const currentState = readState();
      const current = normalizeItems(currentState.items);
      const byId = new Map(current.map((t) => [t.id, t]));
      let importedCount = 0;
      for (const raw of arr) {
        const normalized = normalizeTemplate(raw);
        if (!normalized) continue;
        byId.set(normalized.id, normalized);
        importedCount += 1;
      }
      const merged = Array.from(byId.values()).sort((a, b) => b.updatedAt - a.updatedAt);
      const nextTs = Math.max(Date.now(), Number(currentState.updatedAt || 0) + 1);
      writeState(merged, nextTs);
      return { importedCount, total: merged.length };
    }

    return { list, saveNew, update, remove, exportJson, importJson };
  }

  function applyTemplateToEditor({ template, doc, pageWin = null, scheduleFn = setTimeout }) {
    if (!template || !doc) return false;
    const EventCtor = (pageWin && pageWin.Event) || (typeof Event !== 'undefined' ? Event : null);

    const titleEl = doc.querySelector('#title');
    if (titleEl) {
      titleEl.textContent = template.title || '';
      if (EventCtor) {
        titleEl.dispatchEvent(new EventCtor('input', { bubbles: true }));
        titleEl.dispatchEvent(new EventCtor('keyup', { bubbles: true }));
      }
    }

    const html = template.contentHtml || '';
    const quill = pageWin && pageWin.FY && pageWin.FY.editor;
    const editorEl = doc.querySelector('.editor-container .ql-editor') || doc.querySelector('.ql-editor');
    if (quill && quill.clipboard && typeof quill.clipboard.dangerouslyPasteHTML === 'function') {
      if (typeof quill.setText === 'function') quill.setText('');
      if (html) {
        quill.clipboard.dangerouslyPasteHTML(0, html);
      }
    } else if (editorEl) {
      editorEl.innerHTML = html;
      if (EventCtor) {
        editorEl.dispatchEvent(new EventCtor('input', { bubbles: true }));
      }
    }

    if (template.circleId) {
      const circleItem = doc.querySelector(`.circle-container .circle-often > .item[data-id="${template.circleId}"]`) ||
        doc.querySelector(`.circle-container .item[data-id="${template.circleId}"]`);
      if (circleItem && !circleItem.classList.contains('active') && typeof circleItem.click === 'function') {
        circleItem.click();
      }
    }

    if (Array.isArray(template.tagIds) && template.tagIds.length > 0 && typeof scheduleFn === 'function') {
      scheduleFn(() => {
        for (const tagId of template.tagIds) {
          const tagEl = doc.querySelector(`.tags-container .tags-list > .item[data-id="${tagId}"]`);
          if (tagEl && !tagEl.classList.contains('active') && typeof tagEl.click === 'function') {
            tagEl.click();
          }
        }
      }, 150);
    }

    return true;
  }

  const KEPT_NOTICE_TYPES = new Set(['comment', 'system']);
  const MUTED_NOTICE_TYPES = new Set(['praise', 'fans', 'up']);

  function computeFilteredNoticeCounts(tabs) {
    let keptTotal = 0;
    const mutedTypesToMarkRead = [];
    for (const tab of Array.isArray(tabs) ? tabs : []) {
      if (!tab || !tab.type) continue;
      const count = Math.max(0, parseInt(tab.count, 10) || 0);
      if (KEPT_NOTICE_TYPES.has(tab.type)) {
        if (tab.hasDot !== false) {
          keptTotal += count;
        }
      } else if (MUTED_NOTICE_TYPES.has(tab.type)) {
        if (count > 0 || tab.hasDot) {
          mutedTypesToMarkRead.push(tab.type);
        }
      }
    }
    return { keptTotal, mutedTypesToMarkRead };
  }

  const INFLUENCE_TYPE_LABELS = {
    6: '主题评分',
    11: '评论评分',
    24: '影响力变动',
    36: '回复评分',
  };

  const LIGHT_SUB_LABELS = {
    1: '点亮了你',
    2: '点亮作品集',
    3: '点亮作品',
    4: '订阅模组',
    5: '订阅合集',
  };

  const EXCLUDED_NOTICE_TYPES = new Set([4, 5, 7, 8, 9, 14, 15, 16, 18, 20, 21, 22, 25, 26, 27, 34, 35, 42, 43, 44, 48]);

  /**
   * Classify a raw system notice JSON item into influence or reward income,
   * strictly excluding withdrawals (type 26/27) and negative deductions.
   */
  function classifyNoticeIncome(item) {
    if (!item || typeof item !== 'object') return null;

    const typeNum = Number(item.type);
    if (EXCLUDED_NOTICE_TYPES.has(typeNum)) return null;

    const subTypeNum = Number(item.sub_type);
    const date =
      (typeof item.time_dot === 'string' && item.time_dot.trim()) ||
      (typeof item.datetime === 'string' ? item.datetime.slice(0, 10) : '');
    const time =
      (typeof item.time === 'string' && item.time.trim()) ||
      (typeof item.datetime === 'string' && item.datetime.length >= 16 ? item.datetime.slice(11, 16) : '');

    if (Object.prototype.hasOwnProperty.call(INFLUENCE_TYPE_LABELS, typeNum)) {
      const amount = parseInt(item.value, 10);
      if (!Number.isFinite(amount) || amount <= 0) return null;
      return {
        id: item.id ?? null,
        kind: 'influence',
        subKind: 'influence',
        amount,
        label: INFLUENCE_TYPE_LABELS[typeNum],
        title: typeof item.name === 'string' ? item.name : '',
        author: typeof item.author_name === 'string' ? item.author_name : '',
        sourceId: item.source_id ?? null,
        time,
        datetime: typeof item.datetime === 'string' ? item.datetime : '',
        date,
      };
    }

    if (typeNum === 23 || typeNum === 49 || typeNum === 46) {
      const amount = parseFloat(item.value);
      if (!Number.isFinite(amount) || amount <= 0) return null;
      let label = typeNum === 49 ? '打赏分享主题' : '打赏主题';
      if (typeNum === 46) {
        label = LIGHT_SUB_LABELS[subTypeNum] || '点亮/订阅';
      }
      return {
        id: item.id ?? null,
        kind: 'reward',
        subKind: typeNum === 46 ? 'light_or_sub' : 'tip',
        amount,
        label,
        title: typeof item.name === 'string' ? item.name : '',
        author: typeof item.author_name === 'string' ? item.author_name : '',
        sourceId: item.source_id ?? null,
        time,
        datetime: typeof item.datetime === 'string' ? item.datetime : '',
        date,
      };
    }

    // Defensive text fallback only when type is absent or unknown
    const combinedText = `${item.reason || ''} ${item.content || ''} ${item.name || ''}`;
    if (combinedText.includes('提现')) return null;

    const goldMatch = combinedText.match(/(\d+(?:\.\d+)?)\s*金蘑菇/);
    if (goldMatch) {
      const amount = parseFloat(goldMatch[1]);
      if (Number.isFinite(amount) && amount > 0) {
        return {
          id: item.id ?? null,
          kind: 'reward',
          subKind: 'tip',
          amount,
          label: '金蘑菇收益',
          title: typeof item.name === 'string' ? item.name : '',
          author: typeof item.author_name === 'string' ? item.author_name : '',
          sourceId: item.source_id ?? null,
          time,
          datetime: typeof item.datetime === 'string' ? item.datetime : '',
          date,
        };
      }
    }

    const infMatch = combinedText.match(/影响力[：:\s]*\+(\d+)/);
    if (infMatch) {
      const amount = parseInt(infMatch[1], 10);
      if (Number.isFinite(amount) && amount > 0) {
        return {
          id: item.id ?? null,
          kind: 'influence',
          subKind: 'influence',
          amount,
          label: '影响力收益',
          title: typeof item.name === 'string' ? item.name : '',
          author: typeof item.author_name === 'string' ? item.author_name : '',
          sourceId: item.source_id ?? null,
          time,
          datetime: typeof item.datetime === 'string' ? item.datetime : '',
          date,
        };
      }
    }

    return null;
  }

  function aggregateIncomeByDate(items, targetDate) {
    const seenIds = new Set();
    let influenceTotal = 0;
    let influenceCount = 0;
    let rewardTotal = 0;
    let rewardCount = 0;
    let tipTotal = 0;
    let tipCount = 0;
    let lightSubTotal = 0;
    let lightSubCount = 0;
    const entries = [];

    for (const raw of Array.isArray(items) ? items : []) {
      const classified = classifyNoticeIncome(raw);
      if (!classified || classified.date !== targetDate) continue;
      if (classified.id !== null && classified.id !== undefined) {
        const key = String(classified.id);
        if (seenIds.has(key)) continue;
        seenIds.add(key);
      }

      entries.push(classified);
      if (classified.kind === 'influence') {
        influenceTotal += classified.amount;
        influenceCount += 1;
      } else if (classified.kind === 'reward') {
        rewardTotal += classified.amount;
        rewardCount += 1;
        if (classified.subKind === 'light_or_sub') {
          lightSubTotal += classified.amount;
          lightSubCount += 1;
        } else {
          tipTotal += classified.amount;
          tipCount += 1;
        }
      }
    }

    return {
      date: targetDate,
      influenceTotal,
      influenceCount,
      rewardTotal: Number(rewardTotal.toFixed(2)),
      rewardCount,
      tipTotal: Number(tipTotal.toFixed(2)),
      tipCount,
      lightSubTotal: Number(lightSubTotal.toFixed(2)),
      lightSubCount,
      entries,
    };
  }

  async function ajaxGetJson(url, fetcher) {
    if (typeof fetcher !== 'function') throw new Error('fetch 不可用');
    const resp = await fetcher(url, {
      credentials: 'same-origin',
      headers: {
        'X-Requested-With': 'XMLHttpRequest',
        Accept: 'application/json, text/javascript, */*; q=0.01',
      },
    });
    if (!resp || (typeof resp.ok === 'boolean' && !resp.ok)) {
      throw new Error(`HTTP ${resp ? resp.status : 'error'}`);
    }
    let rawText = '';
    if (typeof resp.text === 'function') {
      rawText = await resp.text();
    } else if (typeof resp.json === 'function') {
      return resp.json();
    }
    const trimmed = String(rawText || '').trim();
    if (!trimmed) {
      throw new Error('接口返回空内容，请确认已登录');
    }
    try {
      return JSON.parse(trimmed);
    } catch (_) {
      throw new Error('接口返回格式异常');
    }
  }

  async function fetchNoticesForDate(targetDate, fetcher, maxPages = 20) {
    const collected = [];
    let pagesFetched = 0;
    let reachedOlderDate = false;

    for (let page = 1; page <= maxPages; page++) {
      pagesFetched = page;
      const json = await ajaxGetJson(`/user/act/my_list?act=notice&type=2&page=${page}`, fetcher);
      if (!json || Number(json.status) !== 1 || !json.data || !Array.isArray(json.data.list)) {
        throw new Error((json && json.info) || '获取通知列表失败');
      }

      const list = json.data.list;
      if (list.length === 0) {
        reachedOlderDate = true;
        break;
      }

      collected.push(...list);

      const pageDates = list
        .map((it) => (typeof it.time_dot === 'string' && it.time_dot.trim()) || (typeof it.datetime === 'string' ? it.datetime.slice(0, 10) : ''))
        .filter(Boolean);
      const oldestDateOnPage = pageDates.length > 0 ? pageDates[pageDates.length - 1] : '';
      if (oldestDateOnPage && oldestDateOnPage < targetDate) {
        reachedOlderDate = true;
        break;
      }
    }

    return {
      items: collected,
      pagesFetched,
      truncated: !reachedOlderDate,
    };
  }

  function aggregateWalletIncomeByDate({ incomeItems = [], pointItems = [] }, targetDate) {
    const seenIncomeKeys = new Set();
    let rewardGoldTotal = 0;
    let realIncomeTotal = 0;
    let rewardCount = 0;

    const seenPointIds = new Set();
    let influenceTotal = 0;
    let influenceCount = 0;
    let influenceDeducted = 0;
    let influenceDeductedCount = 0;

    const entries = [];

    for (const item of Array.isArray(incomeItems) ? incomeItems : []) {
      if (!item || typeof item !== 'object') continue;
      const dt = typeof item.create_time === 'string' ? item.create_time.trim() : '';
      const date = dt.slice(0, 10);
      if (date !== targetDate) continue;

      const dedupKey = `${dt}|${item.from_user_id ?? ''}|${item.relation_id ?? item.post_id ?? ''}|${item.gold_num ?? ''}`;
      if (seenIncomeKeys.has(dedupKey)) continue;
      seenIncomeKeys.add(dedupKey);

      const goldNum = parseFloat(item.gold_num);
      if (!Number.isFinite(goldNum) || goldNum <= 0) continue;
      const realIncome = parseFloat(item.real_income);
      const validReal = Number.isFinite(realIncome) && realIncome > 0 ? realIncome : 0;

      rewardGoldTotal += goldNum;
      realIncomeTotal += validReal;
      rewardCount += 1;

      entries.push({
        kind: 'reward',
        time: dt.length >= 16 ? dt.slice(11, 16) : '',
        datetime: dt,
        author: typeof item.from_user_name === 'string' ? item.from_user_name : '',
        title: typeof item.post_title === 'string' ? item.post_title : '',
        amount: goldNum,
        realIncome: validReal,
        label: '打赏收益',
      });
    }

    for (const item of Array.isArray(pointItems) ? pointItems : []) {
      if (!item || typeof item !== 'object') continue;
      const dt = typeof item.datetime === 'string' ? item.datetime.trim() : '';
      const date = dt.slice(0, 10);
      if (date !== targetDate) continue;

      if (item.id !== null && item.id !== undefined) {
        const key = String(item.id);
        if (seenPointIds.has(key)) continue;
        seenPointIds.add(key);
      }

      const val = parseInt(item.value, 10);
      if (!Number.isFinite(val) || val === 0) continue;

      if (val > 0) {
        influenceTotal += val;
        influenceCount += 1;
        entries.push({
          kind: 'influence',
          time: dt.length >= 16 ? dt.slice(11, 16) : '',
          datetime: dt,
          author: typeof item.author_name === 'string' ? item.author_name : '',
          title: typeof item.name === 'string' ? item.name : '',
          amount: val,
          realIncome: 0,
          label: '影响力入账',
        });
      } else {
        influenceDeducted += Math.abs(val);
        influenceDeductedCount += 1;
      }
    }

    entries.sort((a, b) => (b.datetime || b.time || '').localeCompare(a.datetime || a.time || ''));

    return {
      date: targetDate,
      rewardGoldTotal: Number(rewardGoldTotal.toFixed(2)),
      realIncomeTotal: Number(realIncomeTotal.toFixed(2)),
      rewardCount,
      influenceTotal,
      influenceCount,
      influenceDeducted,
      influenceDeductedCount,
      entries,
    };
  }

  async function fetchWalletLedgerForDate(act, targetDate, fetcher, maxPages = 20) {
    const collected = [];
    let pagesFetched = 0;
    let reachedOlderDate = false;

    for (let page = 1; page <= maxPages; page++) {
      pagesFetched = page;
      const json = await ajaxGetJson(`/user/my/wallet/list?act=${encodeURIComponent(act)}&page=${page}`, fetcher);
      if (!json || Number(json.status) !== 1 || !json.data || !Array.isArray(json.data.list)) {
        throw new Error((json && json.info) || `获取钱包记录(${act})失败`);
      }

      const list = json.data.list;
      if (list.length === 0) {
        reachedOlderDate = true;
        break;
      }

      collected.push(...list);

      const pageDates = list
        .map((it) => {
          const raw = typeof it.create_time === 'string' ? it.create_time : (typeof it.datetime === 'string' ? it.datetime : '');
          return raw.trim().slice(0, 10);
        })
        .filter(Boolean);
      const oldestDateOnPage = pageDates.length > 0 ? pageDates[pageDates.length - 1] : '';
      if (oldestDateOnPage && oldestDateOnPage < targetDate) {
        reachedOlderDate = true;
        break;
      }
    }

    return {
      items: collected,
      pagesFetched,
      truncated: !reachedOlderDate,
    };
  }

  async function fetchWalletIncomeForDate(targetDate, fetcher, maxPages = 20) {
    const [incRes, ptRes] = await Promise.all([
      fetchWalletLedgerForDate('income', targetDate, fetcher, maxPages),
      fetchWalletLedgerForDate('point', targetDate, fetcher, maxPages),
    ]);
    const summary = aggregateWalletIncomeByDate(
      { incomeItems: incRes.items, pointItems: ptRes.items },
      targetDate
    );
    return Object.assign({}, summary, {
      pagesFetched: Math.max(incRes.pagesFetched, ptRes.pagesFetched),
      truncated: incRes.truncated || ptRes.truncated,
    });
  }

  function formatTimeHHMM(ts) {
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '';
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  function createIncomeCacheStore(gmGet, gmSet, storage) {
    function readMap() {
      let raw = null;
      try {
        if (typeof gmGet === 'function') {
          raw = gmGet(INCOME_CACHE_STORAGE_KEY, null);
        } else if (storage) {
          const text = storage.getItem(INCOME_CACHE_STORAGE_KEY);
          raw = text ? JSON.parse(text) : null;
        }
      } catch (_) {
        raw = null;
      }
      if (typeof raw === 'string') {
        try {
          raw = JSON.parse(raw);
        } catch (_) {
          raw = null;
        }
      }
      return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    }

    function writeMap(map) {
      try {
        if (typeof gmSet === 'function') {
          gmSet(INCOME_CACHE_STORAGE_KEY, map);
        } else if (storage) {
          storage.setItem(INCOME_CACHE_STORAGE_KEY, JSON.stringify(map));
        }
      } catch (_) {
        // Ignore storage errors in restricted contexts
      }
      return map;
    }

    function get(date, now = Date.now(), todayDate = formatLocalDate(new Date(now))) {
      if (!date) return null;
      const map = readMap();
      const entry = map[date];
      if (!entry || typeof entry !== 'object' || !entry.summary) return null;
      const cachedAt = Number(entry.cachedAt);
      if (!Number.isFinite(cachedAt)) return null;
      const ttl = date < todayDate ? INCOME_CACHE_TTL_PAST_MS : INCOME_CACHE_TTL_TODAY_MS;
      return {
        summary: entry.summary,
        cachedAt,
        isFresh: now - cachedAt < ttl,
      };
    }

    function set(date, summary, now = Date.now()) {
      if (!date || !summary) return null;
      const map = readMap();
      map[date] = { summary, cachedAt: now };
      const keptKeys = Object.keys(map).sort().reverse().slice(0, 7);
      const pruned = {};
      for (const k of keptKeys) {
        pruned[k] = map[k];
      }
      writeMap(pruned);
      return { summary, cachedAt: now };
    }

    function clear() {
      writeMap({});
    }

    return { get, set, clear };
  }

  function createUserscriptApp(env = {}) {
    const win = env.win || (typeof window !== 'undefined' ? window : null);
    const pageWin = env.pageWin || (typeof unsafeWindow !== 'undefined' ? unsafeWindow : win);
    const doc = env.doc || (typeof document !== 'undefined' ? document : null);
    const fetcher = env.fetcher || (win && typeof win.fetch === 'function' ? win.fetch.bind(win) : (typeof fetch === 'function' ? fetch : null));
    const gmGet = env.gmGet ?? (typeof GM_getValue === 'function' ? GM_getValue : null);
    const gmSet = env.gmSet ?? (typeof GM_setValue === 'function' ? GM_setValue : null);
    const gmAddStyle = env.gmAddStyle ?? (typeof GM_addStyle === 'function' ? GM_addStyle : null);
    const gmRegisterMenu = env.gmRegisterMenu ?? (typeof GM_registerMenuCommand === 'function' ? GM_registerMenuCommand : null);

    let storage = null;
    try {
      storage = (pageWin && pageWin.localStorage) || (win && win.localStorage) || null;
    } catch (_) {
      try {
        storage = win && win.localStorage ? win.localStorage : null;
      } catch (__) {
        storage = null;
      }
    }
    const configStore = createConfigStore(gmGet, gmSet, storage);
    const templateStore = createTemplateStore(gmGet, gmSet, storage);
    const incomeCacheStore = createIncomeCacheStore(gmGet, gmSet, storage);
    const inFlightIncomePromises = new Map();
    let config = configStore.load();
    const toast = createToastManager(doc);
    const imageDeps = env.imageDeps || (doc ? createDefaultImageDeps(win, doc) : null);
    const expandedKeys = new Set();
    const autoReadSentTypes = new Set();

    let isMutatingComments = false;
    let foldDebounceTimer = null;
    let commentObserver = null;
    let noticeObserver = null;
    let lastFoldStats = { foldedCount: 0 };

    function getUploadLimitOptions(inputEl) {
      if (!inputEl) return null;
      if (inputEl.id === 'upload') {
        return {
          maxBytes: Math.round(config.bodyMaxMB * 1024 * 1024),
          minWidth: 0,
          minHeight: 0,
        };
      }
      if (inputEl.id === 'upload_header_img') {
        return {
          maxBytes: Math.round(config.headerMaxMB * 1024 * 1024),
          minWidth: HEADER_MIN_WIDTH,
          minHeight: HEADER_MIN_HEIGHT,
        };
      }
      return null;
    }

    function dispatchFilesToInput(inputEl, files) {
      const DataTransferCtor = (win && win.DataTransfer) || DataTransfer;
      const dt = new DataTransferCtor();
      for (const file of files) {
        dt.items.add(file);
      }
      inputEl.files = dt.files;
      inputEl.__cmgBypassCompress = true;
      const EventCtor = (win && win.Event) || Event;
      inputEl.dispatchEvent(new EventCtor('change', { bubbles: true }));
    }

    async function compressFileBatch(files, compressOpts) {
      let compressedCount = 0;
      let totalBefore = 0;
      let totalAfter = 0;
      let skippedGifCount = 0;

      const processed = await mapWithConcurrency(files, 3, async (file) => {
        try {
          const result = await compressImageFile(file, Object.assign({}, compressOpts, { deps: imageDeps }));
          if (result.compressed) {
            compressedCount += 1;
            totalBefore += result.originalSize;
            totalAfter += result.finalSize;
          } else if (result.skippedGif) {
            skippedGifCount += 1;
          }
          return result.file;
        } catch (_) {
          return file;
        }
      });

      return { processed, compressedCount, totalBefore, totalAfter, skippedGifCount };
    }

    async function handleFileChangeCapture(event) {
      if (!config.enableAutoCompress) return;
      const target = event.target;
      if (!target || target.tagName !== 'INPUT' || target.type !== 'file') return;

      const limitOpts = getUploadLimitOptions(target);
      if (!limitOpts) return;

      if (target.__cmgBypassCompress) {
        target.__cmgBypassCompress = false;
        return;
      }

      const files = target.files ? Array.from(target.files) : [];
      if (files.length === 0) return;

      const hasOversized = files.some((f) => f.size > limitOpts.maxBytes);
      if (!hasOversized) return;

      event.preventDefault();
      event.stopImmediatePropagation();

      toast.show('检测到超限图片，正在自动压缩...', 'info', 2500);

      const {
        processed,
        compressedCount,
        totalBefore,
        totalAfter,
        skippedGifCount,
      } = await compressFileBatch(files, limitOpts);

      if (skippedGifCount > 0) {
        toast.show('动态 GIF 超过大小限制，为保留动画未执行画布压缩', 'warn', 4000);
      }
      if (compressedCount > 0) {
        toast.show(
          `已自动压缩 ${compressedCount} 张图片：${formatBytes(totalBefore)} → ${formatBytes(totalAfter)}`,
          'success',
          3500
        );
      }

      dispatchFilesToInput(target, processed);
    }

    async function handleEditorPasteCapture(event) {
      if (!config.enableAutoCompress) return;
      const target = event.target;
      if (!target || !target.closest || !target.closest('.ql-editor')) return;

      const uploadInput = doc.querySelector('#upload');
      if (!uploadInput) return;

      const maxBytes = Math.round(config.bodyMaxMB * 1024 * 1024);
      const extraction = extractPastedImages(event.clipboardData, win);
      if (!shouldHandleCommentBoxPaste(uploadInput, extraction, maxBytes)) return;

      // Respect comment-box 3-image cap if present
      const commentEditorImages = doc.querySelectorAll('.post-comment-container .editor-container > .editor-image > .item');
      const isCommentEditor = Boolean(target.closest('.post-comment-container'));
      if (isCommentEditor && commentEditorImages.length >= COMMENT_MAX_IMAGES) {
        event.preventDefault();
        event.stopImmediatePropagation();
        toast.show(`图片和单行表情最多只允许插入 ${COMMENT_MAX_IMAGES} 个`, 'warn');
        return;
      }

      event.preventDefault();
      event.stopImmediatePropagation();

      let filesToProcess = extraction.files;
      if (!uploadInput.multiple && filesToProcess.length > 1) {
        filesToProcess = filesToProcess.slice(0, 1);
      }

      const needCompressCount = filesToProcess.filter((f) => f.size > maxBytes).length;
      if (needCompressCount > 0) {
        toast.show('检测到粘贴图片超限，正在自动压缩并上传...', 'info', 2500);
      }

      const {
        processed,
        compressedCount,
        totalBefore,
        totalAfter,
        skippedGifCount,
      } = await compressFileBatch(filesToProcess, { maxBytes });

      if (skippedGifCount > 0) {
        toast.show('动态 GIF 超过 2MB 限制，无法自动压缩动画', 'warn', 4000);
      }
      if (compressedCount > 0) {
        toast.show(
          `粘贴图片已压缩：${formatBytes(totalBefore)} → ${formatBytes(totalAfter)}`,
          'success',
          3500
        );
      }

      const currentUploadInput = doc.querySelector('#upload');
      if (currentUploadInput && processed.length > 0) {
        dispatchFilesToInput(currentUploadInput, processed);
      }
    }

    function updateToolbarPill(stats) {
      const tabContainer = doc.querySelector('.post-comment-container > .tab-container');
      if (!tabContainer) return;

      let pill = tabContainer.querySelector('.cmg-dup-toolbar-pill');
      if (!pill) {
        pill = doc.createElement('button');
        pill.type = 'button';
        pill.className = 'cmg-dup-toolbar-pill';
        pill.addEventListener('click', () => {
          config = configStore.save({ enableDuplicateFold: !config.enableDuplicateFold });
          applyCommentFolding();
        });
        tabContainer.appendChild(pill);
      }

      const countText = stats && stats.foldedCount > 0 ? `（已折叠 ${stats.foldedCount} 条）` : '';
      pill.classList.toggle('is-active', Boolean(config.enableDuplicateFold));
      pill.textContent = config.enableDuplicateFold
        ? `重复折叠：开${countText}`
        : '重复折叠：关';
    }

    function isSelfFoldNode(node) {
      if (!node || !node.classList) return false;
      return node.classList.contains('cmg-dup-bar') || node.classList.contains('cmg-dup-toggle-btn');
    }

    function isExternalCommentMutation(mutation) {
      if (mutation.type !== 'childList') return false;
      if (isSelfFoldNode(mutation.target)) return false;
      const changedNodes = [
        ...Array.from(mutation.addedNodes || []),
        ...Array.from(mutation.removedNodes || []),
      ];
      return changedNodes.some((node) => !isSelfFoldNode(node));
    }

    function observeCommentList(commentList) {
      if (!commentObserver || !commentList) return;
      commentObserver.observe(commentList, { childList: true, subtree: true });
    }

    function applyCommentFolding() {
      const commentList = doc.querySelector('.post-comment-container > .comment-list');
      if (!commentList) return;

      isMutatingComments = true;
      if (commentObserver) {
        if (typeof commentObserver.takeRecords === 'function') {
          commentObserver.takeRecords();
        }
        commentObserver.disconnect();
      }
      try {
        lastFoldStats = foldAllComments(commentList, {
          enabled: config.enableDuplicateFold,
          foldSubReplies: config.foldSubReplies,
          doc,
          expandedKeys,
        });
        updateToolbarPill(lastFoldStats);
      } finally {
        isMutatingComments = false;
        observeCommentList(commentList);
      }
    }

    function scheduleCommentFolding() {
      if (foldDebounceTimer) clearTimeout(foldDebounceTimer);
      foldDebounceTimer = setTimeout(() => {
        foldDebounceTimer = null;
        applyCommentFolding();
      }, 80);
    }

    function setupCommentObserver() {
      const commentList = doc.querySelector('.post-comment-container > .comment-list');
      if (!commentList) return;

      const MutationObserverCtor = (win && win.MutationObserver) || (typeof MutationObserver !== 'undefined' ? MutationObserver : null);
      if (MutationObserverCtor) {
        if (commentObserver) commentObserver.disconnect();
        commentObserver = new MutationObserverCtor((mutations) => {
          if (isMutatingComments) return;
          if (mutations.some(isExternalCommentMutation)) {
            scheduleCommentFolding();
          }
        });
      }

      applyCommentFolding();
    }

    function setupPostTemplates() {
      if (!config.enablePostTemplates || !doc) return;
      const editorContainer = doc.querySelector('.editor-container.block');
      const titleEl = editorContainer && editorContainer.querySelector('#title');
      const editorHost = editorContainer && editorContainer.querySelector('#editor');
      if (!editorContainer || !titleEl || !editorHost) return;
      if (editorContainer.querySelector('.cmg-tpl-bar')) return;

      const getQlEditor = () => editorContainer.querySelector('.ql-editor') || editorHost;

      const bar = doc.createElement('div');
      bar.className = 'cmg-tpl-bar';

      const label = doc.createElement('span');
      label.className = 'cmg-tpl-label';
      label.textContent = '发帖模板';

      const select = doc.createElement('select');
      select.className = 'cmg-tpl-select';

      function refreshSelect(preferredId = null) {
        const list = templateStore.list();
        const prev = preferredId || select.value;
        select.innerHTML = '';
        const placeholderOpt = doc.createElement('option');
        placeholderOpt.value = '';
        placeholderOpt.textContent = list.length > 0 ? `-- 请选择模板（共 ${list.length} 个）--` : '-- 暂无已保存模板 --';
        select.appendChild(placeholderOpt);
        for (const tpl of list) {
          const opt = doc.createElement('option');
          opt.value = tpl.id;
          opt.textContent = tpl.name;
          select.appendChild(opt);
        }
        if (prev && list.some((t) => t.id === prev)) {
          select.value = prev;
        }
      }

      function readCurrentEditorState() {
        const qlEl = getQlEditor();
        const circleActive = doc.querySelector('.circle-container .item.active[data-id]');
        const activeTags = Array.from(doc.querySelectorAll('.tags-container .tags-list > .item.active[data-id]'))
          .map((el) => el.getAttribute('data-id'))
          .filter(Boolean);
        return {
          title: (titleEl.textContent || '').trim(),
          contentHtml: qlEl ? (qlEl.innerHTML || '') : '',
          circleId: circleActive ? circleActive.getAttribute('data-id') : null,
          tagIds: activeTags,
        };
      }

      function hasEditorContent() {
        const qlEl = getQlEditor();
        const hasTitle = Boolean((titleEl.textContent || '').trim());
        const hasBody = Boolean(qlEl && ((qlEl.textContent || '').trim() || qlEl.querySelector('img, hr, video, iframe')));
        return hasTitle || hasBody;
      }

      function handleApplyById(id) {
        const tpl = templateStore.list().find((t) => t.id === id);
        if (!tpl) {
          toast.show('请先选择一个发帖模板', 'warn');
          return false;
        }
        if (hasEditorContent() && win && typeof win.confirm === 'function') {
          if (!win.confirm(`当前标题或正文已有内容，确定使用模板「${tpl.name}」覆盖吗？`)) {
            return false;
          }
        }
        applyTemplateToEditor({ template: tpl, doc, pageWin });
        toast.show(`已填入模板：${tpl.name}`, 'success');
        return true;
      }

      const applyBtn = doc.createElement('button');
      applyBtn.type = 'button';
      applyBtn.className = 'cmg-tpl-btn cmg-tpl-btn--primary';
      applyBtn.textContent = '一键填入';
      applyBtn.addEventListener('click', () => handleApplyById(select.value));

      const saveNewBtn = doc.createElement('button');
      saveNewBtn.type = 'button';
      saveNewBtn.className = 'cmg-tpl-btn';
      saveNewBtn.textContent = '存为新模板';
      saveNewBtn.addEventListener('click', () => {
        const state = readCurrentEditorState();
        const defaultName = state.title ? state.title.slice(0, 20) : `模板 ${templateStore.list().length + 1}`;
        const name = win && typeof win.prompt === 'function' ? win.prompt('请输入新模板名称：', defaultName) : defaultName;
        if (!name || !name.trim()) return;
        try {
          const created = templateStore.saveNew(Object.assign({ name: name.trim() }, state));
          refreshSelect(created.id);
          toast.show(`已保存新模板：${created.name}`, 'success');
        } catch (err) {
          toast.show(err.message || '保存模板失败', 'error');
        }
      });

      const updateBtn = doc.createElement('button');
      updateBtn.type = 'button';
      updateBtn.className = 'cmg-tpl-btn';
      updateBtn.textContent = '更新选中';
      updateBtn.addEventListener('click', () => {
        const targetId = select.value;
        if (!targetId) {
          toast.show('请先在下拉框选中要覆盖更新的模板', 'warn');
          return;
        }
        const existing = templateStore.list().find((t) => t.id === targetId);
        if (!existing) return;
        if (win && typeof win.confirm === 'function' && !win.confirm(`确定用当前编辑器内容覆盖模板「${existing.name}」吗？`)) {
          return;
        }
        try {
          const updated = templateStore.update(targetId, readCurrentEditorState());
          if (updated) {
            refreshSelect(updated.id);
            toast.show(`已更新模板：${updated.name}`, 'success');
          }
        } catch (err) {
          toast.show(err.message || '更新模板失败', 'error');
        }
      });

      function openManageModal() {
        const oldMask = doc.querySelector('.cmg-tpl-modal-mask');
        if (oldMask) oldMask.remove();

        const mask = doc.createElement('div');
        mask.className = 'cmg-tpl-modal-mask';

        const modal = doc.createElement('div');
        modal.className = 'cmg-tpl-modal';

        const head = doc.createElement('div');
        head.className = 'cmg-tpl-modal-head';
        const headTitle = doc.createElement('span');
        headTitle.textContent = '发帖模板管理';
        const closeBtn = doc.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'cmg-tpl-btn';
        closeBtn.textContent = '关闭';
        closeBtn.addEventListener('click', () => mask.remove());
        head.appendChild(headTitle);
        head.appendChild(closeBtn);

        const body = doc.createElement('div');
        body.className = 'cmg-tpl-modal-body';

        const listWrap = doc.createElement('div');
        listWrap.style.display = 'flex';
        listWrap.style.flexDirection = 'column';
        listWrap.style.gap = '8px';

        const ioLabel = doc.createElement('div');
        ioLabel.style.fontSize = '12px';
        ioLabel.style.color = '#64748b';
        ioLabel.textContent = '导入 / 导出（JSON）：';

        const ioArea = doc.createElement('textarea');
        ioArea.className = 'cmg-tpl-io-area';
        ioArea.placeholder = '点击“导出到文本框”获取备份 JSON，或将 JSON 粘贴到此处后点击“导入 JSON”...';

        const ioActions = doc.createElement('div');
        ioActions.style.display = 'flex';
        ioActions.style.gap = '8px';

        const exportBtn = doc.createElement('button');
        exportBtn.type = 'button';
        exportBtn.className = 'cmg-tpl-btn';
        exportBtn.textContent = '导出到文本框';
        exportBtn.addEventListener('click', () => {
          ioArea.value = templateStore.exportJson();
          if (win && win.navigator && win.navigator.clipboard && typeof win.navigator.clipboard.writeText === 'function') {
            win.navigator.clipboard.writeText(ioArea.value).catch(() => {});
          }
          toast.show('已导出模板 JSON', 'success');
        });

        const importBtn = doc.createElement('button');
        importBtn.type = 'button';
        importBtn.className = 'cmg-tpl-btn cmg-tpl-btn--primary';
        importBtn.textContent = '导入 JSON';
        importBtn.addEventListener('click', () => {
          try {
            const res = templateStore.importJson(ioArea.value);
            refreshSelect();
            renderRows();
            toast.show(`成功导入 ${res.importedCount} 个模板`, 'success');
          } catch (err) {
            toast.show(err.message || '导入失败', 'error');
          }
        });

        ioActions.appendChild(exportBtn);
        ioActions.appendChild(importBtn);

        function renderRows() {
          listWrap.innerHTML = '';
          const items = templateStore.list();
          if (items.length === 0) {
            const empty = doc.createElement('div');
            empty.style.color = '#9ca3af';
            empty.style.fontSize = '13px';
            empty.textContent = '暂无已保存模板，请先在编辑器中填写内容后点击“存为新模板”。';
            listWrap.appendChild(empty);
            return;
          }
          for (const tpl of items) {
            const row = doc.createElement('div');
            row.className = 'cmg-tpl-row';

            const info = doc.createElement('div');
            info.className = 'cmg-tpl-row-info';
            const nameEl = doc.createElement('div');
            nameEl.className = 'cmg-tpl-row-name';
            nameEl.textContent = tpl.name;
            const metaEl = doc.createElement('div');
            metaEl.className = 'cmg-tpl-row-meta';
            metaEl.textContent = `标题：${tpl.title || '（无）'}`;
            info.appendChild(nameEl);
            info.appendChild(metaEl);

            const acts = doc.createElement('div');
            acts.className = 'cmg-tpl-row-actions';

            const useBtn = doc.createElement('button');
            useBtn.type = 'button';
            useBtn.className = 'cmg-tpl-btn cmg-tpl-btn--primary';
            useBtn.textContent = '填入';
            useBtn.addEventListener('click', () => {
              if (handleApplyById(tpl.id)) {
                select.value = tpl.id;
                mask.remove();
              }
            });

            const renameBtn = doc.createElement('button');
            renameBtn.type = 'button';
            renameBtn.className = 'cmg-tpl-btn';
            renameBtn.textContent = '重命名';
            renameBtn.addEventListener('click', () => {
              const nextName = win && typeof win.prompt === 'function' ? win.prompt('请输入新名称：', tpl.name) : null;
              if (!nextName || !nextName.trim()) return;
              try {
                templateStore.update(tpl.id, { name: nextName.trim() });
                refreshSelect(tpl.id);
                renderRows();
              } catch (err) {
                toast.show(err.message || '重命名失败', 'error');
              }
            });

            const delBtn = doc.createElement('button');
            delBtn.type = 'button';
            delBtn.className = 'cmg-tpl-btn cmg-tpl-btn--danger';
            delBtn.textContent = '删除';
            delBtn.addEventListener('click', () => {
              try {
                templateStore.remove(tpl.id);
                refreshSelect();
                renderRows();
                toast.show(`已删除模板：${tpl.name}`, 'info');
              } catch (err) {
                toast.show(err.message || '删除模板失败', 'error');
              }
            });

            acts.appendChild(useBtn);
            acts.appendChild(renameBtn);
            acts.appendChild(delBtn);

            row.appendChild(info);
            row.appendChild(acts);
            listWrap.appendChild(row);
          }
        }

        renderRows();
        body.appendChild(listWrap);
        body.appendChild(ioLabel);
        body.appendChild(ioArea);
        body.appendChild(ioActions);

        modal.appendChild(head);
        modal.appendChild(body);
        mask.appendChild(modal);
        mask.addEventListener('click', (e) => {
          if (e.target === mask) mask.remove();
        });
        doc.body.appendChild(mask);
      }

      const manageBtn = doc.createElement('button');
      manageBtn.type = 'button';
      manageBtn.className = 'cmg-tpl-btn';
      manageBtn.textContent = '管理';
      manageBtn.addEventListener('click', openManageModal);

      refreshSelect();
      bar.appendChild(label);
      bar.appendChild(select);
      bar.appendChild(applyBtn);
      bar.appendChild(saveNewBtn);
      bar.appendChild(updateBtn);
      bar.appendChild(manageBtn);

      const titleWrap = editorContainer.querySelector('.title') || titleEl;
      editorContainer.insertBefore(bar, titleWrap);
    }

    function syncRedDotState() {
      if (!doc) return;
      if (doc.documentElement && doc.documentElement.classList) {
        doc.documentElement.classList.toggle('cmg-mute-social-dots', Boolean(config.enableRedDotFilter));
      }
      if (!config.enableRedDotFilter) return;

      const tabsContainer = doc.querySelector('.header > .info > .notice > .float > .content > .tabs');
      const tabEls = tabsContainer ? Array.from(tabsContainer.querySelectorAll('.tab[data-type]')) : [];
      const jq = pageWin && pageWin.jQuery;

      const tabDescriptors = tabEls.map((tabEl) => {
        const type = tabEl.getAttribute('data-type') || '';
        const dotEl = tabEl.querySelector('.dot');
        const dotVisible = Boolean(dotEl && (!dotEl.style || dotEl.style.display !== 'none'));
        const rawCount = tabEl.getAttribute('data-count');
        const count = rawCount !== null ? parseInt(rawCount, 10) || 0 : 0;
        const hasDot = rawCount !== null ? count > 0 && dotVisible : dotVisible;
        return { el: tabEl, dotEl, type, count, hasDot };
      });

      if (tabDescriptors.length > 0) {
        const { keptTotal, mutedTypesToMarkRead } = computeFilteredNoticeCounts(tabDescriptors);

        for (const item of tabDescriptors) {
          if (MUTED_NOTICE_TYPES.has(item.type)) {
            if (item.dotEl && item.dotEl.style) {
              item.dotEl.style.display = 'none';
            }
            item.el.setAttribute('data-count', '0');
            if (jq) {
              try {
                jq(item.el).data('count', 0);
              } catch (_) {}
            }
          }
        }

        if (tabsContainer) {
          tabsContainer.setAttribute('data-count', String(keptTotal));
          if (jq) {
            try {
              jq(tabsContainer).data('count', keptTotal);
            } catch (_) {}
          }
        }

        const badge = doc.querySelector('.header > .info > .notice > .badge');
        if (badge) {
          if (keptTotal > 0) {
            const label = keptTotal > 99 ? '99+' : String(keptTotal);
            if (badge.textContent !== label) badge.textContent = label;
            if (badge.style && badge.style.display === 'none') {
              badge.style.display = '';
            }
          } else {
            if (badge.textContent !== '') badge.textContent = '';
            if (badge.style) badge.style.display = 'none';
          }
        }

        // Auto-mark muted praise/fans notifications as read on the server once per page load
        if (typeof fetcher === 'function') {
          for (const mutedType of mutedTypesToMarkRead) {
            if (mutedType !== 'praise' && mutedType !== 'fans') continue;
            if (autoReadSentTypes.has(mutedType)) continue;
            autoReadSentTypes.add(mutedType);
            fetcher(`/user/my/list?act=simple_notice&type=${encodeURIComponent(mutedType)}`, {
              credentials: 'same-origin',
              headers: {
                'X-Requested-With': 'XMLHttpRequest',
                Accept: 'application/json, text/javascript, */*; q=0.01',
              },
            }).catch(() => {});
          }
        }
      }

      // Hide social simple-notice-tips popups while preserving comment/system tips
      for (const tipLink of Array.from(doc.querySelectorAll('.header > .info a.simple-notice-tips'))) {
        const href = tipLink.getAttribute('href') || '';
        if (/type=(praise|fans|up)\b/i.test(href)) {
          const floatBox = tipLink.closest('.float-simple') || tipLink.closest('.today-count') || tipLink.parentElement;
          if (floatBox && floatBox.style) {
            floatBox.style.display = 'none';
          }
        }
      }
    }

    function setupRedDotFilter() {
      if (!doc) return;
      syncRedDotState();

      const noticeRoot = doc.querySelector('.header > .info');
      const MutationObserverCtor = (win && win.MutationObserver) || (typeof MutationObserver !== 'undefined' ? MutationObserver : null);
      if (!noticeRoot || !MutationObserverCtor) return;

      if (noticeObserver) noticeObserver.disconnect();
      let syncingNotice = false;
      noticeObserver = new MutationObserverCtor(() => {
        if (syncingNotice || !config.enableRedDotFilter) return;
        syncingNotice = true;
        try {
          syncRedDotState();
        } finally {
          syncingNotice = false;
        }
      });
      noticeObserver.observe(noticeRoot, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['style', 'class'] });
    }

    async function getIncomeStatsForDate(targetDate, { force = false, maxPages = 20 } = {}) {
      if (!force) {
        const cached = incomeCacheStore.get(targetDate);
        if (cached && cached.isFresh) {
          return { summary: cached.summary, fromCache: true, cachedAt: cached.cachedAt };
        }
      }
      if (inFlightIncomePromises.has(targetDate)) {
        return inFlightIncomePromises.get(targetDate);
      }
      const p = (async () => {
        const summary = await fetchWalletIncomeForDate(targetDate, fetcher, maxPages);
        const saved = incomeCacheStore.set(targetDate, summary);
        return {
          summary,
          fromCache: false,
          cachedAt: saved ? saved.cachedAt : Date.now(),
        };
      })();
      inFlightIncomePromises.set(targetDate, p);
      try {
        return await p;
      } finally {
        inFlightIncomePromises.delete(targetDate);
      }
    }

    function setupWalletIncomePanel() {
      if (!config.enableIncomeStats || !doc || typeof fetcher !== 'function') return;
      const leftCol = doc.querySelector('.container > .main > .content > .left');
      const infoContainer = leftCol && leftCol.querySelector('.info-container.block');
      const isWalletPage = Boolean(infoContainer && infoContainer.querySelector('.tabs > .item[data-type="income"]'));
      if (!leftCol || !infoContainer || !isWalletPage) return;
      if (leftCol.querySelector('#cmg-income-panel')) return;

      const todayDate = formatLocalDate(new Date());
      const yesterdayDate = formatLocalDate(new Date(Date.now() - 86_400_000));
      let activeDate = todayDate;
      let detailsExpanded = false;
      let loading = false;

      const panel = doc.createElement('div');
      panel.id = 'cmg-income-panel';
      panel.className = 'cmg-income-card block';

      const head = doc.createElement('div');
      head.className = 'cmg-income-head';

      const titleEl = doc.createElement('div');
      titleEl.className = 'cmg-income-title';
      titleEl.textContent = `收入统计（${activeDate}）`;

      const actions = doc.createElement('div');
      actions.className = 'cmg-income-actions';

      const todayBtn = doc.createElement('button');
      todayBtn.type = 'button';
      todayBtn.className = 'cmg-income-pill is-active';
      todayBtn.textContent = '今天';

      const yesterdayBtn = doc.createElement('button');
      yesterdayBtn.type = 'button';
      yesterdayBtn.className = 'cmg-income-pill';
      yesterdayBtn.textContent = '昨天';

      const refreshBtn = doc.createElement('button');
      refreshBtn.type = 'button';
      refreshBtn.className = 'cmg-income-pill';
      refreshBtn.textContent = '刷新';

      const toggleDetailsBtn = doc.createElement('button');
      toggleDetailsBtn.type = 'button';
      toggleDetailsBtn.className = 'cmg-income-pill';
      toggleDetailsBtn.textContent = '查看明细';

      actions.appendChild(todayBtn);
      actions.appendChild(yesterdayBtn);
      actions.appendChild(refreshBtn);
      actions.appendChild(toggleDetailsBtn);
      head.appendChild(titleEl);
      head.appendChild(actions);

      const grid = doc.createElement('div');
      grid.className = 'cmg-income-grid';

      function makeStatBox(labelText, valClass) {
        const box = doc.createElement('div');
        box.className = 'cmg-income-stat';
        const lbl = doc.createElement('div');
        lbl.className = 'cmg-income-stat-label';
        lbl.textContent = labelText;
        const val = doc.createElement('div');
        val.className = `cmg-income-stat-val ${valClass}`;
        val.textContent = '加载中...';
        const sub = doc.createElement('div');
        sub.className = 'cmg-income-stat-sub';
        sub.textContent = '正在拉取钱包流水记录';
        box.appendChild(lbl);
        box.appendChild(val);
        box.appendChild(sub);
        return { box, val, sub };
      }

      const rewardStat = makeStatBox('打赏 / 金蘑菇收入', 'cmg-income-stat-val--gold');
      const infStat = makeStatBox('影响力收入', 'cmg-income-stat-val--blue');
      grid.appendChild(rewardStat.box);
      grid.appendChild(infStat.box);

      const detailsBox = doc.createElement('div');
      detailsBox.className = 'cmg-income-details';
      detailsBox.style.display = 'none';

      panel.appendChild(head);
      panel.appendChild(grid);
      panel.appendChild(detailsBox);
      leftCol.insertBefore(panel, infoContainer.nextSibling);

      let lastSummary = null;

      function renderDetails(summary) {
        detailsBox.innerHTML = '';
        if (!detailsExpanded) {
          detailsBox.style.display = 'none';
          return;
        }
        detailsBox.style.display = 'flex';
        if (!summary || summary.entries.length === 0) {
          const empty = doc.createElement('div');
          empty.style.fontSize = '12px';
          empty.style.color = '#94a3b8';
          empty.textContent = `${activeDate} 暂无收入入账记录`;
          detailsBox.appendChild(empty);
          return;
        }
        for (const entry of summary.entries) {
          const row = doc.createElement('div');
          row.className = 'cmg-income-detail-row';

          const left = doc.createElement('div');
          left.className = 'cmg-income-detail-left';
          const who = entry.author ? `${entry.author} ` : '';
          const postTitle = entry.title ? `「${entry.title}」` : '';
          left.textContent = `[${entry.time || '--:--'}] ${who}${entry.label}${postTitle}`;

          const amt = doc.createElement('span');
          amt.className = `cmg-income-detail-amt ${
            entry.kind === 'reward' ? 'cmg-income-detail-amt--reward' : 'cmg-income-detail-amt--influence'
          }`;
          if (entry.kind === 'reward') {
            amt.textContent = entry.realIncome > 0
              ? `+${entry.amount} 金蘑菇 (实收 ${entry.realIncome})`
              : `+${entry.amount} 金蘑菇`;
          } else {
            amt.textContent = `+${entry.amount} 影响力`;
          }

          row.appendChild(left);
          row.appendChild(amt);
          detailsBox.appendChild(row);
        }
      }

      async function loadDateStats(targetDate, force = false) {
        if (loading) return;
        loading = true;
        activeDate = targetDate;
        titleEl.textContent = `收入统计（${targetDate}）`;
        todayBtn.classList.toggle('is-active', targetDate === todayDate);
        yesterdayBtn.classList.toggle('is-active', targetDate === yesterdayDate);
        rewardStat.val.textContent = '...';
        infStat.val.textContent = '...';
        rewardStat.sub.textContent = '统计中...';
        infStat.sub.textContent = '统计中...';

        try {
          const { summary, fromCache, cachedAt } = await getIncomeStatsForDate(targetDate, { force, maxPages: 20 });
          lastSummary = summary;
          const truncNote = summary.truncated ? `（仅前${summary.pagesFetched}页）` : '';
          const cacheNote = fromCache && cachedAt ? ` · 本地缓存 ${formatTimeHHMM(cachedAt)}` : '';

          rewardStat.val.textContent = `+${summary.rewardGoldTotal} 金蘑菇`;
          rewardStat.sub.textContent = `共 ${summary.rewardCount} 笔 · 实收收益 ${summary.realIncomeTotal}${truncNote}${cacheNote}`;

          infStat.val.textContent = `+${summary.influenceTotal} 影响力`;
          const dedNote = summary.influenceDeducted > 0 ? ` · 扣减 -${summary.influenceDeducted}` : '';
          infStat.sub.textContent = `共 ${summary.influenceCount} 笔入账${dedNote}${truncNote}`;

          renderDetails(summary);
        } catch (err) {
          rewardStat.val.textContent = '--';
          infStat.val.textContent = '--';
          rewardStat.sub.textContent = `加载失败：${err.message || '网络错误'}`;
          infStat.sub.textContent = '请点击刷新重试';
        } finally {
          loading = false;
        }
      }

      todayBtn.addEventListener('click', () => loadDateStats(todayDate, false));
      yesterdayBtn.addEventListener('click', () => loadDateStats(yesterdayDate, false));
      refreshBtn.addEventListener('click', () => loadDateStats(activeDate, true));
      toggleDetailsBtn.addEventListener('click', () => {
        detailsExpanded = !detailsExpanded;
        toggleDetailsBtn.textContent = detailsExpanded ? '收起明细' : '查看明细';
        renderDetails(lastSummary);
      });

      loadDateStats(todayDate, false);
    }

    function setupHeaderNoticeIncomeBar() {
      if (!config.enableIncomeStats || !doc || typeof fetcher !== 'function') return;
      const noticeTrigger = doc.querySelector('.header > .info > .notice');
      const floatContent = noticeTrigger && noticeTrigger.querySelector('.float > .content');
      if (!noticeTrigger || !floatContent) return;
      if (floatContent.querySelector('.cmg-notice-income-bar')) return;

      const bar = doc.createElement('div');
      bar.className = 'cmg-notice-income-bar';

      const summaryEl = doc.createElement('span');
      summaryEl.className = 'cmg-notice-income-summary';
      summaryEl.textContent = '今日收入：悬停加载';

      const rightWrap = doc.createElement('span');
      rightWrap.className = 'cmg-notice-income-right';

      const refreshBtn = doc.createElement('button');
      refreshBtn.type = 'button';
      refreshBtn.className = 'cmg-notice-income-refresh';
      refreshBtn.textContent = '刷新';

      const walletLink = doc.createElement('a');
      walletLink.className = 'cmg-notice-income-link';
      walletLink.href = '/user/my/wallet.html';
      walletLink.target = '_blank';
      walletLink.textContent = '钱包 ↗';

      rightWrap.appendChild(refreshBtn);
      rightWrap.appendChild(walletLink);
      bar.appendChild(summaryEl);
      bar.appendChild(rightWrap);

      const tabsMore = floatContent.querySelector('.tabs-more');
      if (tabsMore && tabsMore.nextSibling) {
        floatContent.insertBefore(bar, tabsMore.nextSibling);
      } else {
        floatContent.appendChild(bar);
      }

      let loading = false;

      function renderSummaryText(summary) {
        summaryEl.textContent = '';
        summaryEl.appendChild(doc.createTextNode('今日：打赏 '));
        const goldSpan = doc.createElement('span');
        goldSpan.className = 'cmg-notice-income-gold';
        goldSpan.textContent = `+${summary.rewardGoldTotal} 金蘑菇`;
        summaryEl.appendChild(goldSpan);
        summaryEl.appendChild(doc.createTextNode(' · 影响力 '));
        const infSpan = doc.createElement('span');
        infSpan.className = 'cmg-notice-income-inf';
        infSpan.textContent = `+${summary.influenceTotal}`;
        summaryEl.appendChild(infSpan);
      }

      const initialCached = incomeCacheStore.get(formatLocalDate(new Date()));
      if (initialCached && initialCached.isFresh) {
        renderSummaryText(initialCached.summary);
      }

      async function refreshHeaderBar(force = false) {
        if (loading) return;
        const todayDate = formatLocalDate(new Date());
        if (!force) {
          const cached = incomeCacheStore.get(todayDate);
          if (cached && cached.isFresh) {
            renderSummaryText(cached.summary);
            return;
          }
        }
        loading = true;
        summaryEl.textContent = '今日收入：统计中...';
        try {
          const { summary } = await getIncomeStatsForDate(todayDate, { force, maxPages: 10 });
          renderSummaryText(summary);
        } catch (err) {
          summaryEl.textContent = `今日收入读取失败（${err.message || '请重试'}）`;
        } finally {
          loading = false;
        }
      }

      noticeTrigger.addEventListener('mouseenter', () => refreshHeaderBar(false));
      refreshBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        refreshHeaderBar(true);
      });
    }

    function registerMenuCommands() {
      if (typeof gmRegisterMenu !== 'function') return;
      gmRegisterMenu(
        `切换图片自动压缩（当前：${config.enableAutoCompress ? '开' : '关'}）`,
        () => {
          config = configStore.save({ enableAutoCompress: !config.enableAutoCompress });
          toast.show(`图片自动压缩已${config.enableAutoCompress ? '开启' : '关闭'}`, 'info');
        }
      );
      gmRegisterMenu(
        `切换重复回帖折叠（当前：${config.enableDuplicateFold ? '开' : '关'}）`,
        () => {
          config = configStore.save({ enableDuplicateFold: !config.enableDuplicateFold });
          applyCommentFolding();
          toast.show(`重复回帖折叠已${config.enableDuplicateFold ? '开启' : '关闭'}`, 'info');
        }
      );
      gmRegisterMenu(
        `切换红点屏蔽（当前：${config.enableRedDotFilter ? '开' : '关'}）`,
        () => {
          config = configStore.save({ enableRedDotFilter: !config.enableRedDotFilter });
          syncRedDotState();
          toast.show(`点赞/关注红点屏蔽已${config.enableRedDotFilter ? '开启' : '关闭'}`, 'info');
        }
      );
      gmRegisterMenu(
        `切换钱包与通知栏收入统计（当前：${config.enableIncomeStats ? '开' : '关'}）`,
        () => {
          config = configStore.save({ enableIncomeStats: !config.enableIncomeStats });
          toast.show(`收入统计已${config.enableIncomeStats ? '开启' : '关闭'}（刷新页面生效）`, 'info');
        }
      );
    }

    function init() {
      if (!doc) return;
      injectStyles(doc, gmAddStyle);
      doc.addEventListener('change', handleFileChangeCapture, true);
      doc.addEventListener('paste', handleEditorPasteCapture, true);
      setupCommentObserver();
      setupPostTemplates();
      setupRedDotFilter();
      setupWalletIncomePanel();
      setupHeaderNoticeIncomeBar();
      registerMenuCommands();
    }

    function destroy() {
      if (doc) {
        doc.removeEventListener('change', handleFileChangeCapture, true);
        doc.removeEventListener('paste', handleEditorPasteCapture, true);
      }
      if (commentObserver) {
        commentObserver.disconnect();
        commentObserver = null;
      }
      if (noticeObserver) {
        noticeObserver.disconnect();
        noticeObserver = null;
      }
      if (foldDebounceTimer) {
        clearTimeout(foldDebounceTimer);
        foldDebounceTimer = null;
      }
    }

    return {
      init,
      destroy,
      applyCommentFolding,
      handleFileChangeCapture,
      handleEditorPasteCapture,
      syncRedDotState,
      getConfig: () => Object.assign({}, config),
      getLastFoldStats: () => Object.assign({}, lastFoldStats),
    };
  }

  const exportedApi = {
    DEFAULT_CONFIG,
    formatBytes,
    renameToJpeg,
    formatLocalDate,
    normalizeCommentText,
    extractMediaToken,
    computeCommentSignature,
    foldCommentList,
    foldAllComments,
    compressImageFile,
    dataUrlToFile,
    isPureImagePaste,
    extractPastedImages,
    shouldHandleCommentBoxPaste,
    createTemplateStore,
    applyTemplateToEditor,
    computeFilteredNoticeCounts,
    classifyNoticeIncome,
    aggregateIncomeByDate,
    ajaxGetJson,
    fetchNoticesForDate,
    aggregateWalletIncomeByDate,
    fetchWalletLedgerForDate,
    fetchWalletIncomeForDate,
    createIncomeCacheStore,
    createUserscriptApp,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportedApi;
  }

  if (typeof window !== 'undefined' && typeof document !== 'undefined' && !globalThis.__CMG_SKIP_AUTO_INIT__) {
    const app = createUserscriptApp({ win: window, doc: document });
    app.init();
  }
})();
