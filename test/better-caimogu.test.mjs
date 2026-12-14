import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const USERSCRIPT_PATH = path.resolve(__dirname, '../better-caimogu.user.js');
const require = createRequire(import.meta.url);
const userscript = require(USERSCRIPT_PATH);

/**
 * Minimal DOM implementation sufficient for exercising userscript DOM logic in Node.
 */
function createMiniDom() {
  class MiniClassList {
    constructor(el) {
      this._el = el;
      this._set = new Set();
    }
    _syncFromString(str) {
      this._set = new Set(String(str || '').trim().split(/\s+/).filter(Boolean));
    }
    _syncToEl() {
      this._el._className = Array.from(this._set).join(' ');
    }
    add(...tokens) {
      for (const t of tokens) {
        if (t) this._set.add(t);
      }
      this._syncToEl();
    }
    remove(...tokens) {
      for (const t of tokens) {
        this._set.delete(t);
      }
      this._syncToEl();
    }
    contains(token) {
      return this._set.has(token);
    }
    toggle(token, force) {
      if (force === undefined) {
        if (this._set.has(token)) this._set.delete(token);
        else this._set.add(token);
      } else if (force) {
        this._set.add(token);
      } else {
        this._set.delete(token);
      }
      this._syncToEl();
      return this._set.has(token);
    }
  }

  class MiniTextNode {
    constructor(value) {
      this.nodeType = 3;
      this.nodeValue = String(value ?? '');
      this.parentNode = null;
    }
    get textContent() {
      return this.nodeValue;
    }
    remove() {
      if (this.parentNode) {
        const idx = this.parentNode.childNodes.indexOf(this);
        if (idx >= 0) this.parentNode.childNodes.splice(idx, 1);
        this.parentNode = null;
      }
    }
  }

  function matchSimpleSelector(el, part) {
    let remaining = part.trim();
    if (!remaining) return false;
    const tagMatch = remaining.match(/^[a-zA-Z0-9_-]+/);
    if (tagMatch) {
      if (el.tagName !== tagMatch[0].toUpperCase()) return false;
      remaining = remaining.slice(tagMatch[0].length);
    }
    const idMatches = remaining.match(/#[a-zA-Z0-9_-]+/g) || [];
    for (const idTok of idMatches) {
      if (el.id !== idTok.slice(1)) return false;
    }
    remaining = remaining.replace(/#[a-zA-Z0-9_-]+/g, '');
    const attrMatches = remaining.match(/\[[^\]]+\]/g) || [];
    for (const attrTok of attrMatches) {
      const m = attrTok.match(/^\[([a-zA-Z0-9_-]+)(?:=["']?([^"'\]]*)["']?)?\]$/);
      if (!m) return false;
      const val = el.getAttribute(m[1]);
      if (val === null) return false;
      if (m[2] !== undefined && val !== m[2]) return false;
    }
    remaining = remaining.replace(/\[[^\]]+\]/g, '');
    const classMatches = remaining.match(/\.[a-zA-Z0-9_-]+/g) || [];
    for (const cls of classMatches) {
      if (!el.classList.contains(cls.slice(1))) return false;
    }
    return true;
  }

  function matchSelectorChain(el, selector) {
    const tokens = selector.trim().split(/\s+/);
    let current = el;
    let idx = tokens.length - 1;
    if (!matchSimpleSelector(current, tokens[idx])) return false;
    idx -= 1;
    while (idx >= 0) {
      if (tokens[idx] === '>') {
        idx -= 1;
        current = current.parentNode;
        if (!current || current.nodeType !== 1 || !matchSimpleSelector(current, tokens[idx])) {
          return false;
        }
        idx -= 1;
      } else {
        let ancestor = current.parentNode;
        let matched = false;
        while (ancestor && ancestor.nodeType === 1) {
          if (matchSimpleSelector(ancestor, tokens[idx])) {
            current = ancestor;
            matched = true;
            break;
          }
          ancestor = ancestor.parentNode;
        }
        if (!matched) return false;
        idx -= 1;
      }
    }
    return true;
  }

  class MiniElement {
    constructor(tagName) {
      this.nodeType = 1;
      this.tagName = tagName.toUpperCase();
      this._className = '';
      this.classList = new MiniClassList(this);
      this.childNodes = [];
      this.attributes = new Map();
      this.listeners = new Map();
      this.parentNode = null;
      this.type = '';
      this.id = '';
      this.style = {};
    }
    get className() {
      return this._className;
    }
    set className(val) {
      this._className = String(val || '');
      this.classList._syncFromString(this._className);
    }
    get children() {
      return this.childNodes.filter((n) => n.nodeType === 1);
    }
    get previousSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.childNodes.indexOf(this);
      return idx > 0 ? this.parentNode.childNodes[idx - 1] : null;
    }
    get nextSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.childNodes.indexOf(this);
      return idx >= 0 && idx + 1 < this.parentNode.childNodes.length
        ? this.parentNode.childNodes[idx + 1]
        : null;
    }
    get textContent() {
      return this.childNodes.map((n) => n.textContent).join('');
    }
    set textContent(val) {
      this.childNodes = [];
      if (val !== undefined && val !== null && String(val) !== '') {
        this.appendChild(new MiniTextNode(String(val)));
      }
    }
    get innerHTML() {
      return this._innerHTML !== undefined ? this._innerHTML : this.textContent;
    }
    set innerHTML(val) {
      this._innerHTML = String(val ?? '');
      this.childNodes = [];
    }
    setAttribute(k, v) {
      this.attributes.set(k, String(v));
      if (k === 'class') this.className = v;
      if (k === 'id') this.id = String(v);
    }
    getAttribute(k) {
      if (k === 'class') return this.className;
      return this.attributes.has(k) ? this.attributes.get(k) : null;
    }
    _emitMutation(record) {
      let cur = this;
      while (cur) {
        if (cur._observers) {
          for (const obs of cur._observers) {
            obs._enqueue(record);
          }
        }
        cur = cur.parentNode;
      }
    }
    appendChild(node) {
      if (node.parentNode) node.remove();
      node.parentNode = this;
      this.childNodes.push(node);
      this._emitMutation({ type: 'childList', target: this, addedNodes: [node], removedNodes: [] });
      return node;
    }
    insertBefore(newNode, refNode) {
      if (!refNode) return this.appendChild(newNode);
      if (newNode === refNode) return newNode;
      if (newNode.parentNode) newNode.remove();
      const idx = this.childNodes.indexOf(refNode);
      if (idx < 0) return this.appendChild(newNode);
      newNode.parentNode = this;
      this.childNodes.splice(idx, 0, newNode);
      this._emitMutation({ type: 'childList', target: this, addedNodes: [newNode], removedNodes: [] });
      return newNode;
    }
    remove() {
      if (this.parentNode) {
        const parent = this.parentNode;
        const idx = parent.childNodes.indexOf(this);
        if (idx >= 0) parent.childNodes.splice(idx, 1);
        this.parentNode = null;
        parent._emitMutation({ type: 'childList', target: parent, addedNodes: [], removedNodes: [this] });
      }
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    dispatchEvent(evt) {
      const fns = this.listeners.get(evt.type) || [];
      for (const fn of fns) {
        fn(evt);
      }
      return true;
    }
    querySelectorAll(selector) {
      const results = [];
      const walk = (node) => {
        for (const child of node.children) {
          if (matchSelectorChain(child, selector)) results.push(child);
          walk(child);
        }
      };
      walk(this);
      return results;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
  }

  const doc = {
    createElement(tag) {
      return new MiniElement(tag);
    },
    createTextNode(text) {
      return new MiniTextNode(text);
    },
  };

  function el(tag, attrs = {}, children = []) {
    const node = doc.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      node.setAttribute(k, v);
    }
    for (const c of children) {
      if (typeof c === 'string') node.appendChild(doc.createTextNode(c));
      else if (c) node.appendChild(c);
    }
    return node;
  }

  return { doc, el };
}

function buildTopComment({ doc, el }, { author, textNodes = [], emojis = [], images = [], pinned = false, selected = false, subReplies = [] }) {
  const itemClass = selected ? 'item selected-comment-item' : 'item';
  const commentP = el('p', {}, []);
  for (const part of textNodes) {
    if (typeof part === 'string') {
      commentP.appendChild(doc.createTextNode(part));
    } else {
      commentP.appendChild(part);
    }
  }
  for (const emojiUrl of emojis) {
    commentP.appendChild(
      el('span', { class: 'emoji-inline', contenteditable: 'false' }, [
        el('img', { src: emojiUrl }),
      ])
    );
  }

  const pinEl = pinned
    ? el('div', { class: 'btn-pin-top pin-top active' }, ['已置顶'])
    : el('div', { class: 'btn-pin-top pin-top' }, ['置顶']);

  const infoChildren = [
    el('div', { class: 'nickname-container' }, [
      el('div', { class: 'left' }, [
        el('div', { class: 'nickname' }, [el('a', {}, [author])]),
      ]),
      el('div', { class: 'right' }, [pinEl]),
    ]),
    el('div', { class: 'comment' }, [commentP]),
  ];

  if (images.length > 0) {
    infoChildren.push(
      el(
        'div',
        { class: 'image' },
        images.map((img) =>
          el('img', {
            src: img.src || 'https://resource.caimogu.cc/image/placeholder.gif',
            ...(img.original ? { 'data-original': img.original } : {}),
            ...(img.source ? { 'data-source': img.source } : {}),
            class: img.isEmoji ? 'emoji img-lazy' : 'common img-lazy',
          })
        )
      )
    );
  }

  infoChildren.push(el('div', { class: 'action' }, []));

  if (subReplies.length > 0) {
    infoChildren.push(
      el('div', { class: 'reply' }, [
        el('div', { class: 'list' }, subReplies),
      ])
    );
  }

  return el('div', { class: itemClass }, [el('div', { class: 'info' }, infoChildren)]);
}

function buildSubReply({ doc, el }, { fromAuthor, toAuthor = null, text, emojis = [] }) {
  const commentChildren = [
    el('a', { class: 'reply-from' }, [fromAuthor]),
  ];
  if (toAuthor) {
    commentChildren.push(el('i', { class: 'icon-reply-to' }, ['回复']));
    commentChildren.push(el('a', { class: 'reply-to' }, [toAuthor]));
  }
  const p = el('p', {}, [doc.createTextNode(text)]);
  for (const emojiUrl of emojis) {
    p.appendChild(
      el('span', { class: 'emoji-inline' }, [el('img', { src: emojiUrl })])
    );
  }
  commentChildren.push(el('span', {}, [p]));

  return el('div', { class: 'item' }, [
    el('div', { class: 'info' }, [
      el('div', { class: 'comment' }, commentChildren),
      el('div', { class: 'action' }, []),
    ]),
  ]);
}

test('userscript metadata header and default config include required directives and 1.95MB target', () => {
  const source = fs.readFileSync(USERSCRIPT_PATH, 'utf8');
  assert.match(source, /==UserScript==[\s\S]*==\/UserScript==/);
  assert.match(source, /@name\s+.+/);
  assert.match(source, /@license\s+MIT/);
  assert.match(source, /@updateURL\s+https:\/\/raw\.githubusercontent\.com\/yequ172672\/BetterCaimogu-Userscript\/main\/better-caimogu\.user\.js/);
  assert.match(source, /@downloadURL\s+https:\/\/raw\.githubusercontent\.com\/yequ172672\/BetterCaimogu-Userscript\/main\/better-caimogu\.user\.js/);
  assert.match(source, /@match\s+https:\/\/www\.caimogu\.cc\/\*/);
  assert.match(source, /@run-at\s+document-end/);
  assert.match(source, /@grant\s+GM_addStyle/);
  assert.match(source, /@grant\s+GM_getValue/);
  assert.match(source, /@grant\s+GM_setValue/);
  assert.match(source, /@grant\s+GM_registerMenuCommand/);
  assert.equal(userscript.DEFAULT_CONFIG.bodyMaxMB, 1.95);
});

test('comment normalization handles whitespace, case, zero-width chars, emojis, images, and sub-replies', () => {
  const dom = createMiniDom();

  const a = buildTopComment(dom, {
    author: '玩家A',
    textNodes: ['  感谢\u200B分享\u3000MOD  '],
  });
  const b = buildTopComment(dom, {
    author: '玩家B',
    textNodes: ['感谢分享   mod'],
  });
  assert.equal(userscript.computeCommentSignature(a), userscript.computeCommentSignature(b));

  const emoji1 = buildTopComment(dom, {
    author: '玩家A',
    textNodes: ['顶一个'],
    emojis: ['https://static.caimogu.cc/style/img/editor/emoji/12.png?v=2'],
  });
  const emoji2 = buildTopComment(dom, {
    author: '玩家B',
    textNodes: ['顶一个'],
    emojis: ['https://static.caimogu.cc/style/img/editor/emoji/99.png?v=2'],
  });
  assert.notEqual(userscript.computeCommentSignature(emoji1), userscript.computeCommentSignature(emoji2));

  const img1 = buildTopComment(dom, {
    author: '玩家A',
    images: [{ original: 'https://img.caimogu.cc/a.jpg', source: 'https://img.caimogu.cc/a.jpg' }],
  });
  const img2 = buildTopComment(dom, {
    author: '玩家B',
    images: [{ original: 'https://img.caimogu.cc/b.jpg', source: 'https://img.caimogu.cc/b.jpg' }],
  });
  assert.notEqual(userscript.computeCommentSignature(img1), userscript.computeCommentSignature(img2));

  const sub1 = buildSubReply(dom, { fromAuthor: '路人甲', toAuthor: '楼主', text: '同求链接' });
  const sub2 = buildSubReply(dom, { fromAuthor: '路人乙', toAuthor: '二楼', text: '  同求链接 ' });
  assert.equal(
    userscript.computeCommentSignature(sub1, true),
    userscript.computeCommentSignature(sub2, true)
  );

  const emptyComment = buildTopComment(dom, { author: '空白君', textNodes: ['   \u200B  '] });
  assert.equal(userscript.computeCommentSignature(emptyComment), null);
});

test('foldAllComments keeps pinned/selected representative, hides duplicates, counts hidden sub-replies, and toggles cleanly', () => {
  const dom = createMiniDom();
  const { doc, el } = dom;

  const subDup1 = buildSubReply(dom, { fromAuthor: '小王', text: '+1' });
  const subDup2 = buildSubReply(dom, { fromAuthor: '小张', text: '+1' });

  const item1 = buildTopComment(dom, {
    author: '路人1',
    textNodes: ['感谢大佬'],
    subReplies: [buildSubReply(dom, { fromAuthor: '楼中楼A', text: '确实' })],
  });
  const itemPinned = buildTopComment(dom, {
    author: '置顶作者',
    textNodes: ['感谢大佬'],
    pinned: true,
    subReplies: [subDup1, subDup2],
  });
  const item3 = buildTopComment(dom, {
    author: '路人2',
    textNodes: ['感谢大佬'],
  });
  const itemUnique = buildTopComment(dom, {
    author: '认真评测',
    textNodes: ['实测 2.4 版本帧率提升很明显'],
  });

  const commentList = el('div', { class: 'comment-list' }, [item1, itemPinned, item3, itemUnique]);

  const stats = userscript.foldAllComments(commentList, {
    enabled: true,
    foldSubReplies: true,
    doc,
  });

  assert.equal(stats.topFoldedCount, 2);
  assert.equal(stats.subFoldedCount, 1);
  assert.equal(stats.foldedCount, 3);
  assert.equal(stats.hiddenSubReplyCount, 1);

  assert.equal(itemPinned.classList.contains('cmg-dup-hidden'), false);
  assert.equal(item1.classList.contains('cmg-dup-hidden'), true);
  assert.equal(item3.classList.contains('cmg-dup-hidden'), true);
  assert.equal(itemUnique.classList.contains('cmg-dup-hidden'), false);
  assert.equal(subDup1.classList.contains('cmg-dup-hidden'), false);
  assert.equal(subDup2.classList.contains('cmg-dup-hidden'), true);

  const bar = itemPinned.querySelector('.cmg-dup-bar');
  assert.ok(bar);
  assert.match(bar.textContent, /已折叠 2 条重复回帖（路人1、路人2），含 1 条楼中楼/);

  const toggleBtn = bar.querySelector('.cmg-dup-toggle-btn');
  assert.equal(toggleBtn.textContent, '展开查看');
  toggleBtn.dispatchEvent({ type: 'click', preventDefault() {}, stopPropagation() {} });
  assert.equal(item1.classList.contains('cmg-dup-hidden'), false);
  assert.equal(item3.classList.contains('cmg-dup-hidden'), false);
  assert.equal(toggleBtn.textContent, '收起重复');

  toggleBtn.dispatchEvent({ type: 'click', preventDefault() {}, stopPropagation() {} });
  assert.equal(item1.classList.contains('cmg-dup-hidden'), true);
  assert.equal(toggleBtn.textContent, '展开查看');

  // Re-running folding is idempotent
  const stats2 = userscript.foldAllComments(commentList, { enabled: true, foldSubReplies: true, doc });
  assert.equal(stats2.foldedCount, 3);
  assert.equal(itemPinned.querySelectorAll('.cmg-dup-bar').length, 2); // 1 top bar + 1 sub-reply bar

  // Disabling restores all comments and removes bars
  const statsOff = userscript.foldAllComments(commentList, { enabled: false, doc });
  assert.equal(statsOff.foldedCount, 0);
  assert.equal(commentList.querySelectorAll('.cmg-dup-bar').length, 0);
  assert.equal(commentList.querySelectorAll('.cmg-dup-hidden').length, 0);
});

test('compressImageFile skips small files/GIFs, fast-paths 1 encode, binary-searches <= 5 encodes, and scales proportionally', async () => {
  const BODY_MAX_BYTES = Math.round(1.95 * 1024 * 1024);

  const smallFile = new File([new Uint8Array(100_000)], 'small.png', { type: 'image/png' });
  const resSmall = await userscript.compressImageFile(smallFile, { maxBytes: BODY_MAX_BYTES });
  assert.equal(resSmall.compressed, false);
  assert.equal(resSmall.file, smallFile);
  assert.equal(resSmall.encodeCount, 0);

  const bigGif = new File([new Uint8Array(3_000_000)], 'anim.gif', { type: 'image/gif' });
  const resGif = await userscript.compressImageFile(bigGif, { maxBytes: BODY_MAX_BYTES });
  assert.equal(resGif.compressed, false);
  assert.equal(resGif.skippedGif, true);
  assert.equal(resGif.withinLimit, false);
  assert.equal(resGif.encodeCount, 0);

  // Case 1: Fast-path single encode when initialQuality (0.92) already fits <= 1.95MB
  const fastDeps = {
    async decodeImage() {
      return { width: 1600, height: 900, source: {}, close() {} };
    },
    createCanvas(width, height) {
      return {
        width,
        height,
        getContext: () => ({ fillStyle: '', fillRect() {}, drawImage() {} }),
      };
    },
    async canvasToBlob() {
      return new Blob([new Uint8Array(1_600_000)], { type: 'image/jpeg' });
    },
    createFile(parts, name, opts) {
      return new File(parts, name, opts);
    },
  };
  const oversizedButEasyPng = new File([new Uint8Array(3_200_000)], 'easy.png', { type: 'image/png' });
  const resFast = await userscript.compressImageFile(oversizedButEasyPng, {
    maxBytes: BODY_MAX_BYTES,
    deps: fastDeps,
  });
  assert.equal(resFast.compressed, true);
  assert.equal(resFast.withinLimit, true);
  assert.equal(resFast.encodeCount, 1);

  // Case 2: Binary search hits high quality <= 1.95MB in <= 5 encodes
  const canvasDrawRecords = [];
  const binaryQualities = [];
  const mockDeps = {
    async decodeImage() {
      return { width: 2000, height: 1000, source: {}, close() {} };
    },
    createCanvas(width, height) {
      const record = {
        width,
        height,
        fillStyle: null,
        filledRect: null,
        drawn: false,
        imageSmoothingEnabled: null,
        imageSmoothingQuality: null,
      };
      canvasDrawRecords.push(record);
      return {
        width,
        height,
        getContext() {
          return {
            set imageSmoothingEnabled(val) {
              record.imageSmoothingEnabled = val;
            },
            set imageSmoothingQuality(val) {
              record.imageSmoothingQuality = val;
            },
            set fillStyle(val) {
              record.fillStyle = val;
            },
            fillRect(x, y, w, h) {
              record.filledRect = [x, y, w, h];
            },
            drawImage() {
              record.drawn = true;
            },
          };
        },
      };
    },
    async canvasToBlob(canvas, mime, quality) {
      assert.equal(mime, 'image/jpeg');
      binaryQualities.push(quality);
      // Simulated byte size: q=0.92 -> 2.57MB (> 1.95MB), q=0.5 -> 1.4MB (<= 1.95MB)
      const simulatedSize = Math.round(canvas.width * canvas.height * 1.4 * quality);
      return new Blob([new Uint8Array(simulatedSize)], { type: mime });
    },
    createFile(parts, name, opts) {
      return new File(parts, name, opts);
    },
  };

  const oversizedPng = new File([new Uint8Array(4_500_000)], 'screenshot.png', { type: 'image/png' });
  const resCompressed = await userscript.compressImageFile(oversizedPng, {
    maxBytes: BODY_MAX_BYTES,
    deps: mockDeps,
  });

  assert.equal(resCompressed.compressed, true);
  assert.equal(resCompressed.withinLimit, true);
  assert.ok(resCompressed.finalSize <= BODY_MAX_BYTES);
  assert.ok(resCompressed.encodeCount <= 6, `expected <= 6 encodes, got ${resCompressed.encodeCount}`);
  assert.ok(resCompressed.finalSize >= BODY_MAX_BYTES * 0.85, `expected result close to 1.95MB, got ${resCompressed.finalSize}`);
  assert.equal(resCompressed.file.name, 'screenshot.jpg');
  assert.equal(resCompressed.file.type, 'image/jpeg');
  assert.equal(canvasDrawRecords[0].fillStyle, '#ffffff');
  assert.equal(canvasDrawRecords[0].drawn, true);
  assert.equal(canvasDrawRecords[0].imageSmoothingEnabled, true);
  assert.equal(canvasDrawRecords[0].imageSmoothingQuality, 'high');

  // Case 3: When minQuality (0.72) still exceeds maxBytes, skip intermediate qualities and scale gently (0.65-0.90)
  const scaleRoundQualities = [];
  const scaleDims = [];
  const scaleDeps = {
    async decodeImage() {
      return { width: 2400, height: 1800, source: {}, close() {} };
    },
    createCanvas(width, height) {
      scaleDims.push({ width, height });
      scaleRoundQualities.push([]);
      return mockDeps.createCanvas(width, height);
    },
    async canvasToBlob(canvas, mime, quality) {
      scaleRoundQualities[scaleRoundQualities.length - 1].push(quality);
      const simulatedSize = Math.round(canvas.width * canvas.height * 1.5 * quality);
      return new Blob([new Uint8Array(simulatedSize)], { type: mime });
    },
    createFile(parts, name, opts) {
      return new File(parts, name, opts);
    },
  };
  const hugePhoto = new File([new Uint8Array(8_000_000)], 'huge-photo.png', { type: 'image/png' });
  const resScaled = await userscript.compressImageFile(hugePhoto, {
    maxBytes: BODY_MAX_BYTES,
    deps: scaleDeps,
  });
  assert.equal(resScaled.compressed, true);
  assert.equal(resScaled.withinLimit, true);
  assert.deepEqual(scaleRoundQualities[0], [0.99, 0.72]);
  assert.ok(scaleDims.length >= 2);
  assert.ok(scaleDims[1].width < Math.round(2400 * 0.9), 'expected proportional jump smaller than 0.90x');
  assert.ok(scaleDims[1].width >= Math.round(2400 * 0.65), 'expected proportional scale >= 0.65x');

  // Case 4: Tall text screenshot (1200x8000, 6MB PNG) preserves native resolution without upfront 2560px crush
  const tallCanvasRecords = [];
  const tallDeps = {
    async decodeImage() {
      return { width: 1200, height: 8000, source: {}, close() {} };
    },
    createCanvas(width, height) {
      const rec = { width, height, imageSmoothingQuality: null };
      tallCanvasRecords.push(rec);
      return {
        width,
        height,
        getContext: () => ({
          set imageSmoothingQuality(val) {
            rec.imageSmoothingQuality = val;
          },
          fillStyle: '',
          fillRect() {},
          drawImage() {},
        }),
      };
    },
    async canvasToBlob(canvas, mime, quality) {
      // Simulate realistic tall PNG->JPEG sizes at 1200x8000: q=0.92 -> 2.2MB, q=0.82 -> 1.90MB, q=0.72 -> 1.68MB
      const simulatedSize = Math.round(canvas.width * canvas.height * 0.24 * quality);
      return new Blob([new Uint8Array(simulatedSize)], { type: mime });
    },
    createFile(parts, name, opts) {
      return new File(parts, name, opts);
    },
  };
  const tallPng = new File([new Uint8Array(6_000_000)], 'tall-text.png', { type: 'image/png' });
  const resTall = await userscript.compressImageFile(tallPng, {
    maxBytes: BODY_MAX_BYTES,
    deps: tallDeps,
  });
  assert.equal(resTall.compressed, true);
  assert.equal(resTall.withinLimit, true);
  assert.equal(resTall.width, 1200);
  assert.equal(resTall.height, 8000);
  assert.equal(tallCanvasRecords.length, 1);
  assert.equal(tallCanvasRecords[0].imageSmoothingQuality, 'high');
  assert.ok(resTall.finalSize >= BODY_MAX_BYTES * 0.9, `expected close to 1.95MB, got ${resTall.finalSize}`);

  // Case 5: 2560x1440 6.16MB desktop screenshot starts at q=0.99 and utilizes ~1.92MB in 1 encode
  const desktopQualities = [];
  const desktopDeps = {
    async decodeImage() {
      return { width: 2560, height: 1440, source: {}, close() {} };
    },
    createCanvas(width, height) {
      return {
        width,
        height,
        getContext: () => ({ fillStyle: '', fillRect() {}, drawImage() {} }),
      };
    },
    async canvasToBlob(canvas, mime, quality) {
      desktopQualities.push(quality);
      const size = quality >= 0.99 ? 2_018_176 : 1_018_929;
      return new Blob([new Uint8Array(size)], { type: mime });
    },
    createFile(parts, name, opts) {
      return new File(parts, name, opts);
    },
  };
  const desktopSample = new File([new Uint8Array(6_460_000)], 'desktop-shot.png', { type: 'image/png' });
  const resDesktop = await userscript.compressImageFile(desktopSample, {
    maxBytes: BODY_MAX_BYTES,
    deps: desktopDeps,
  });
  assert.deepEqual(desktopQualities, [0.99]);
  assert.equal(resDesktop.encodeCount, 1);
  assert.equal(resDesktop.width, 2560);
  assert.equal(resDesktop.height, 1440);
  assert.equal(resDesktop.finalSize, 2_018_176);
  assert.ok(resDesktop.finalSize <= BODY_MAX_BYTES);

  // Case 6: Header image minimum dimension guard (478x160)
  const smallHeaderCanvasLog = [];
  const headerMockDeps = {
    ...mockDeps,
    async decodeImage() {
      return { width: 500, height: 180, source: {}, close() {} };
    },
    createCanvas(width, height) {
      smallHeaderCanvasLog.push({ width, height });
      return mockDeps.createCanvas(width, height);
    },
    async canvasToBlob(canvas, mime, quality) {
      // Force scale down rounds to verify minimum floor holds
      const simulatedSize = Math.round(canvas.width * canvas.height * 80 * quality);
      return new Blob([new Uint8Array(simulatedSize)], { type: mime });
    },
  };

  const hugeHeader = new File([new Uint8Array(7_000_000)], 'banner.png', { type: 'image/png' });
  await userscript.compressImageFile(hugeHeader, {
    maxBytes: 4_500_000,
    minWidth: 478,
    minHeight: 160,
    deps: headerMockDeps,
  });
  for (const dim of smallHeaderCanvasLog) {
    assert.ok(dim.width >= 478, `width ${dim.width} dropped below 478`);
    assert.ok(dim.height >= 160, `height ${dim.height} dropped below 160`);
  }
});

test('paste helper detects raw screenshots and oversized data:image HTML while ignoring text+image paste', () => {
  const BODY_MAX_BYTES = Math.round(1.95 * 1024 * 1024);
  const uploadInput = { id: 'upload', multiple: true };

  // Raw OS screenshot (no text/plain, no text/html, 1 file <= 2MB) -> should intercept
  const rawScreenshotClipboard = {
    getData: () => '',
    items: [
      {
        kind: 'file',
        type: 'image/png',
        getAsFile: () => new File([new Uint8Array(500_000)], 'shot.png', { type: 'image/png' }),
      },
    ],
  };
  const ex1 = userscript.extractPastedImages(rawScreenshotClipboard);
  assert.equal(userscript.shouldHandleCommentBoxPaste(uploadInput, ex1, BODY_MAX_BYTES), true);

  // Text + image paste -> must NOT intercept
  const mixedClipboard = {
    getData: (type) => (type === 'text/plain' ? '看这张图' : '<p>看这张图</p><img src="data:image/png;base64,AAAA">'),
    items: [
      {
        kind: 'file',
        type: 'image/png',
        getAsFile: () => new File([new Uint8Array(3_000_000)], 'big.png', { type: 'image/png' }),
      },
    ],
  };
  const ex2 = userscript.extractPastedImages(mixedClipboard);
  assert.equal(userscript.shouldHandleCommentBoxPaste(uploadInput, ex2, BODY_MAX_BYTES), false);

  // Oversized HTML data:image paste -> should intercept
  const base64Payload = Buffer.alloc(2_200_000).toString('base64');
  const htmlOnlyClipboard = {
    getData: (type) => (type === 'text/html' ? `<!--StartFragment--><img src="data:image/png;base64,${base64Payload}"><!--EndFragment-->` : ''),
    items: [],
  };
  const ex3 = userscript.extractPastedImages(htmlOnlyClipboard);
  assert.equal(ex3.files.length, 1);
  assert.equal(ex3.pureImage, true);
  assert.equal(userscript.shouldHandleCommentBoxPaste(uploadInput, ex3, BODY_MAX_BYTES), true);
});

test('createUserscriptApp intercepts oversized #upload change events and toggles comment folding via toolbar pill', async () => {
  const dom = createMiniDom();
  const { doc, el } = dom;
  doc.head = el('head');
  doc.body = el('body');

  const uploadEl = el('input', { id: 'upload', type: 'file' });
  uploadEl.type = 'file';
  uploadEl.multiple = true;
  uploadEl.files = [new File([new Uint8Array(3_000_000)], 'huge.png', { type: 'image/png' })];

  const docListeners = new Map();
  const origDispatch = uploadEl.dispatchEvent.bind(uploadEl);
  uploadEl.dispatchEvent = (evt) => {
    const cap = docListeners.get(`${evt.type}:true`);
    if (cap) {
      evt.target = evt.target || uploadEl;
      evt.preventDefault = evt.preventDefault || (() => {});
      evt.stopImmediatePropagation = evt.stopImmediatePropagation || (() => {});
      cap(evt);
    }
    return origDispatch(evt);
  };

  let reDispatchedCount = 0;
  uploadEl.addEventListener('change', (evt) => {
    reDispatchedCount += 1;
    // Bypass flag should have been cleared in capture listener before reaching target/bubble listener
    assert.equal(uploadEl.__cmgBypassCompress, false);
    assert.equal(evt.type, 'change');
  });

  const tabContainer = el('div', { class: 'tab-container' });
  const itemA = buildTopComment(dom, { author: '甲', textNodes: ['好顶赞'] });
  const itemB = buildTopComment(dom, { author: '乙', textNodes: ['好顶赞'] });
  const commentList = el('div', { class: 'comment-list' }, [itemA, itemB]);
  const commentRoot = el('div', { class: 'post-comment-container' }, [tabContainer, commentList]);
  doc.body.appendChild(commentRoot);
  doc.body.appendChild(uploadEl);

  doc.addEventListener = (type, fn, capture) => {
    docListeners.set(`${type}:${Boolean(capture)}`, fn);
  };
  doc.removeEventListener = (type, fn, capture) => {
    docListeners.delete(`${type}:${Boolean(capture)}`);
  };
  doc.getElementById = (id) => (id === 'upload' ? uploadEl : null);
  doc.querySelector = (sel) => {
    if (sel === '#upload') return uploadEl;
    if (sel === '.post-comment-container > .comment-list') return commentList;
    if (sel === '.post-comment-container > .tab-container') return tabContainer;
    return doc.body.querySelector(sel);
  };
  doc.querySelectorAll = (sel) => doc.body.querySelectorAll(sel);

  class MockDataTransfer {
    constructor() {
      this._files = [];
      this.items = { add: (f) => this._files.push(f) };
    }
    get files() {
      return this._files;
    }
  }
  class MockEvent {
    constructor(type, opts = {}) {
      this.type = type;
      this.bubbles = Boolean(opts.bubbles);
    }
  }

  const stored = {};
  const app = userscript.createUserscriptApp({
    win: { DataTransfer: MockDataTransfer, Event: MockEvent },
    doc,
    gmGet: (k, def) => (k in stored ? stored[k] : def),
    gmSet: (k, v) => {
      stored[k] = v;
    },
    gmAddStyle: () => {},
    gmRegisterMenu: () => {},
    imageDeps: {
      async decodeImage() {
        return { width: 1600, height: 900, source: {}, close() {} };
      },
      createCanvas(w, h) {
        return {
          width: w,
          height: h,
          getContext: () => ({ fillStyle: '', fillRect() {}, drawImage() {} }),
        };
      },
      async canvasToBlob() {
        return new Blob([new Uint8Array(600_000)], { type: 'image/jpeg' });
      },
      createFile(parts, name, opts) {
        return new File(parts, name, opts);
      },
    },
  });

  app.init();

  // Verify initial comment folding + toolbar pill
  assert.equal(itemB.classList.contains('cmg-dup-hidden'), true);
  const pill = tabContainer.querySelector('.cmg-dup-toolbar-pill');
  assert.ok(pill);
  assert.equal(pill.textContent, '重复折叠：开（已折叠 1 条）');

  pill.dispatchEvent({ type: 'click' });
  assert.equal(itemB.classList.contains('cmg-dup-hidden'), false);
  assert.equal(pill.textContent, '重复折叠：关');

  // Verify capture change event interception compresses and re-dispatches cleanly
  let prevented = false;
  let stopped = false;
  const captureHandler = docListeners.get('change:true');
  assert.ok(captureHandler);
  await captureHandler({
    target: uploadEl,
    preventDefault() {
      prevented = true;
    },
    stopImmediatePropagation() {
      stopped = true;
    },
  });

  assert.equal(prevented, true);
  assert.equal(stopped, true);
  assert.equal(reDispatchedCount, 1);
  assert.equal(uploadEl.files[0].name, 'huge.jpg');
  assert.equal(uploadEl.files[0].size, 600_000);

  app.destroy();
});

test('async MutationObserver does not self-loop and folded duplicates expand inline cleanly', async () => {
  const dom = createMiniDom();
  const { doc, el } = dom;
  doc.head = el('head');
  doc.body = el('body');

  const itemDupBefore = buildTopComment(dom, { author: '路人甲', textNodes: ['666'] });
  const itemUnique = buildTopComment(dom, { author: '普通用户', textNodes: ['认真评论'] });
  const itemPinned = buildTopComment(dom, { author: '置顶', textNodes: ['666'], pinned: true });

  const tabContainer = el('div', { class: 'tab-container' });
  const commentList = el('div', { class: 'comment-list' }, [itemDupBefore, itemUnique, itemPinned]);
  const commentRoot = el('div', { class: 'post-comment-container' }, [tabContainer, commentList]);
  doc.body.appendChild(commentRoot);

  let foldRunCount = 0;
  doc.addEventListener = () => {};
  doc.removeEventListener = () => {};
  doc.getElementById = () => null;
  doc.querySelector = (sel) => {
    if (sel === '.post-comment-container > .comment-list') {
      foldRunCount += 1;
      return commentList;
    }
    if (sel === '.post-comment-container > .tab-container') return tabContainer;
    return doc.body.querySelector(sel);
  };
  doc.querySelectorAll = (sel) => doc.body.querySelectorAll(sel);

  let observerInvocationCount = 0;
  class AsyncMockMutationObserver {
    constructor(cb) {
      this._cb = cb;
      this._queue = [];
      this._scheduled = false;
      this._target = null;
    }
    observe(target) {
      this._target = target;
      if (!target._observers) target._observers = new Set();
      target._observers.add(this);
    }
    disconnect() {
      if (this._target && this._target._observers) {
        this._target._observers.delete(this);
      }
      this._queue = [];
    }
    takeRecords() {
      const copy = this._queue.slice();
      this._queue = [];
      return copy;
    }
    _enqueue(record) {
      this._queue.push(record);
      if (!this._scheduled) {
        this._scheduled = true;
        queueMicrotask(() => {
          this._scheduled = false;
          if (this._queue.length === 0) return;
          const batch = this.takeRecords();
          observerInvocationCount += 1;
          this._cb(batch);
        });
      }
    }
  }

  const stored = {};
  const app = userscript.createUserscriptApp({
    win: { MutationObserver: AsyncMockMutationObserver },
    doc,
    gmGet: (k, def) => (k in stored ? stored[k] : def),
    gmSet: (k, v) => {
      stored[k] = v;
    },
    gmAddStyle: () => {},
    gmRegisterMenu: () => {},
  });

  app.init();

  // setupCommentObserver + applyCommentFolding ran once each (initial + apply)
  const initialFoldCalls = foldRunCount;

  // Wait beyond microtasks & 80ms debounce to prove no infinite loop occurs
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(observerInvocationCount, 0);
  assert.equal(foldRunCount, initialFoldCalls);

  // Duplicate moved directly after pinned representative while remaining direct child of commentList
  assert.deepEqual(commentList.children, [itemUnique, itemPinned, itemDupBefore]);
  assert.equal(itemDupBefore.classList.contains('cmg-dup-hidden'), true);
  assert.equal(itemDupBefore.classList.contains('cmg-dup-expanded-item'), false);

  const btn = itemPinned.querySelector('.cmg-dup-toggle-btn');
  assert.ok(btn);
  assert.equal(btn.textContent, '展开查看');

  // Click expand -> stays expanded even after microtasks & debounce window (btn text mutation ignored)
  btn.dispatchEvent({ type: 'click', preventDefault() {}, stopPropagation() {} });
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(itemDupBefore.classList.contains('cmg-dup-hidden'), false);
  assert.equal(itemDupBefore.classList.contains('cmg-dup-expanded-item'), true);
  assert.equal(btn.textContent, '收起重复');
  assert.equal(itemPinned.querySelector('.cmg-dup-toggle-btn'), btn);
  assert.equal(foldRunCount, initialFoldCalls);

  // Click collapse -> hides again and removes highlight class
  btn.dispatchEvent({ type: 'click', preventDefault() {}, stopPropagation() {} });
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(itemDupBefore.classList.contains('cmg-dup-hidden'), true);
  assert.equal(itemDupBefore.classList.contains('cmg-dup-expanded-item'), false);
  assert.equal(btn.textContent, '展开查看');
  assert.equal(foldRunCount, initialFoldCalls);

  // External pagination/XHR insertion should still trigger observer & fold new duplicates
  const itemExternalDup = buildTopComment(dom, { author: '新用户', textNodes: ['666'] });
  commentList.appendChild(itemExternalDup);
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(foldRunCount, initialFoldCalls + 1);
  assert.equal(itemExternalDup.classList.contains('cmg-dup-hidden'), true);

  app.destroy();
});

test('template store supports CRUD, JSON import/export, and editor auto-fill with Quill and fallback', () => {
  const mem = new Map();
  const store = userscript.createTemplateStore(
    (k, def) => (mem.has(k) ? mem.get(k) : def),
    (k, v) => mem.set(k, v)
  );

  assert.deepEqual(store.list(), []);
  assert.throws(() => store.saveNew({ name: '   ' }), /模板名称不能为空/);

  const t1 = store.saveNew({
    name: 'MOD发布模板',
    title: '【影之刃零MOD】模板标题',
    contentHtml: '<p>前置需求：UE4SS</p><p>安装方法：解压至 ~mods</p>',
    circleId: '507',
    tagIds: ['5'],
  });
  assert.ok(t1.id);
  assert.equal(store.list().length, 1);

  const updated = store.update(t1.id, { title: '【影之刃零MOD】新标题' });
  assert.equal(updated.title, '【影之刃零MOD】新标题');

  const json = store.exportJson();
  const store2 = userscript.createTemplateStore(
    () => null,
    () => {}
  );
  assert.throws(() => store2.importJson('not json'), /JSON 格式无效/);

  const mem2 = new Map();
  const store3 = userscript.createTemplateStore(
    (k, def) => (mem2.has(k) ? mem2.get(k) : def),
    (k, v) => mem2.set(k, v)
  );
  const imported = store3.importJson(json);
  assert.equal(imported.importedCount, 1);
  assert.equal(store3.list()[0].name, 'MOD发布模板');
  assert.equal(store3.remove(t1.id), true);
  assert.equal(store3.list().length, 0);

  // Test applyTemplateToEditor (Quill path + fallback path)
  const dom = createMiniDom();
  const { doc, el } = dom;
  const titleEl = el('div', { id: 'title' });
  const qlEditor = el('div', { class: 'ql-editor' });
  const circleItem = el('div', { class: 'item', 'data-id': '507' });
  const tagItem = el('div', { class: 'item', 'data-id': '5' });
  let circleClicked = false;
  let tagClicked = false;
  circleItem.click = () => {
    circleClicked = true;
    circleItem.classList.add('active');
  };
  tagItem.click = () => {
    tagClicked = true;
    tagItem.classList.add('active');
  };

  let titleEvents = [];
  titleEl.addEventListener('input', () => titleEvents.push('input'));
  titleEl.addEventListener('keyup', () => titleEvents.push('keyup'));

  const root = el('div', { class: 'editor-container block' }, [
    titleEl,
    el('div', { class: 'editor' }, [qlEditor]),
    el('div', { class: 'circle-container' }, [el('div', { class: 'circle-often' }, [circleItem])]),
    el('div', { class: 'tags-container' }, [el('div', { class: 'tags-list' }, [tagItem])]),
  ]);
  doc.querySelector = (sel) => root.querySelector(sel) || (sel === '#title' ? titleEl : null);

  let pastedArgs = null;
  let setTextCalled = false;
  class MockEvent {
    constructor(type) {
      this.type = type;
    }
  }
  userscript.applyTemplateToEditor({
    template: updated,
    doc,
    pageWin: {
      Event: MockEvent,
      FY: {
        editor: {
          setText() {
            setTextCalled = true;
          },
          clipboard: {
            dangerouslyPasteHTML(idx, html) {
              pastedArgs = { idx, html };
            },
          },
        },
      },
    },
    scheduleFn: (fn) => fn(),
  });

  assert.equal(titleEl.textContent, '【影之刃零MOD】新标题');
  assert.deepEqual(titleEvents, ['input', 'keyup']);
  assert.equal(setTextCalled, true);
  assert.deepEqual(pastedArgs, { idx: 0, html: '<p>前置需求：UE4SS</p><p>安装方法：解压至 ~mods</p>' });
  assert.equal(circleClicked, true);
  assert.equal(tagClicked, true);

  // Fallback path without FY.editor
  let editorInputFired = false;
  qlEditor.addEventListener('input', () => {
    editorInputFired = true;
  });
  userscript.applyTemplateToEditor({
    template: { title: '回退标题', contentHtml: '<p>回退正文</p>' },
    doc,
    pageWin: { Event: MockEvent },
  });
  assert.equal(qlEditor.innerHTML, '<p>回退正文</p>');
  assert.equal(editorInputFired, true);
});

test('red-dot filter keeps comment & system counts, mutes praise/fans/up, and auto-marks read', async () => {
  const summary = userscript.computeFilteredNoticeCounts([
    { type: 'comment', count: 8, hasDot: true },
    { type: 'system', count: 4, hasDot: true },
    { type: 'praise', count: 5, hasDot: true },
    { type: 'fans', count: 2, hasDot: true },
    { type: 'up', count: 1, hasDot: true },
  ]);
  assert.equal(summary.keptTotal, 12);
  assert.deepEqual(summary.mutedTypesToMarkRead, ['praise', 'fans', 'up']);

  const dom = createMiniDom();
  const { doc, el } = dom;
  doc.documentElement = el('html');
  doc.head = el('head');
  doc.body = el('body');

  function makeTab(type, count, showDot = true) {
    const dot = el('i', { class: 'dot' });
    if (!showDot) dot.style.display = 'none';
    return el('div', { class: 'tab', 'data-type': type, 'data-count': String(count) }, [dot]);
  }

  const badge = el('div', { class: 'badge' }, ['19']);
  const tabsEl = el('div', { class: 'tabs', 'data-count': '19' }, [
    makeTab('comment', 8, true),
    makeTab('system', 4, true),
    makeTab('praise', 5, true),
    makeTab('fans', 2, true),
  ]);
  const floatSimple = el('div', { class: 'float-simple' }, [
    el('div', { class: 'content' }, [
      el('a', { class: 'simple-notice-tips', href: 'https://www.caimogu.cc/user/my/notice.html?type=praise' }, ['5']),
    ]),
  ]);
  const headerInfo = el('div', { class: 'info' }, [
    el('div', { class: 'notice' }, [
      badge,
      el('div', { class: 'float' }, [el('div', { class: 'content' }, [tabsEl])]),
    ]),
    el('div', { class: 'pm' }, [floatSimple]),
  ]);
  const header = el('div', { class: 'header' }, [headerInfo]);
  doc.body.appendChild(header);
  doc.addEventListener = () => {};
  doc.removeEventListener = () => {};
  doc.querySelector = (sel) => doc.body.querySelector(sel);
  doc.querySelectorAll = (sel) => doc.body.querySelectorAll(sel);

  // Add simple closest() support on MiniElement for floatSimple lookup
  for (const link of doc.querySelectorAll('a')) {
    link.closest = (sel) => (sel === '.float-simple' ? floatSimple : null);
  }

  const fetchedUrls = [];
  const app = userscript.createUserscriptApp({
    win: {},
    doc,
    fetcher: async (url) => {
      fetchedUrls.push(url);
      return { ok: true, json: async () => ({ status: 1 }) };
    },
    gmGet: (k, def) => def,
    gmSet: () => {},
    gmAddStyle: () => {},
    gmRegisterMenu: () => {},
  });

  app.init();
  await Promise.resolve();

  assert.equal(doc.documentElement.classList.contains('cmg-mute-social-dots'), true);
  assert.equal(badge.textContent, '12');
  assert.equal(tabsEl.getAttribute('data-count'), '12');
  assert.equal(doc.querySelector('.tab[data-type="praise"]').getAttribute('data-count'), '0');
  assert.equal(doc.querySelector('.tab[data-type="praise"] .dot').style.display, 'none');
  assert.equal(floatSimple.style.display, 'none');
  assert.deepEqual(fetchedUrls, [
    '/user/my/list?act=simple_notice&type=praise',
    '/user/my/list?act=simple_notice&type=fans',
  ]);

  // If comment & system are both 0, badge hides completely
  doc.querySelector('.tab[data-type="comment"]').setAttribute('data-count', '0');
  doc.querySelector('.tab[data-type="system"]').setAttribute('data-count', '0');
  app.syncRedDotState();
  assert.equal(badge.style.display, 'none');

  app.destroy();
});

test('income stats classifier and fetcher accurately sum influence & reward while excluding withdrawals', async () => {
  const today = '2026-12-09';
  const mockPages = {
    1: [
      { id: 101, type: 23, value: 10, time_dot: today, time: '12:03', author_name: 'No.2 Type B', name: 'MOD帖子A' },
      { id: 102, type: 46, sub_type: 3, value: 15, time_dot: today, time: '11:40', author_name: '三万英尺', name: 'MOD帖子B' },
      { id: 103, type: 49, value: 5, time_dot: today, time: '10:15', author_name: '路人', name: '分享主题' },
      // Withdrawal must be excluded
      { id: 104, type: 26, value: 5700, time_dot: today, time: '09:30', name: 'TX20261209' },
      { id: 105, type: 27, value: 200, time_dot: today, time: '09:20', name: 'TX20261209B' },
    ],
    2: [
      // Duplicate id 101 across page boundary should be deduplicated
      { id: 101, type: 23, value: 10, time_dot: today, time: '12:03', author_name: 'No.2 Type B', name: 'MOD帖子A' },
      { id: 106, type: 6, value: 3, time_dot: today, time: '08:10', name: '精华帖' },
      { id: 107, type: 11, value: 2, time_dot: today, time: '08:05', name: '评论评分帖' },
      // Negative influence & deleted comment must be excluded
      { id: 108, type: 24, value: -5, time_dot: today, time: '07:50' },
      { id: 109, type: 5, value: 0, time_dot: today, time: '07:30', name: '删评' },
      // Yesterday item triggers early stop
      { id: 110, type: 23, value: 20, time_dot: '2026-12-08', time: '22:19', author_name: '昨日用户', name: '昨日帖' },
    ],
    3: [
      { id: 111, type: 23, value: 99, time_dot: '2026-12-08', time: '10:00' },
    ],
  };

  const fetchedPages = [];
  const { items, pagesFetched, truncated } = await userscript.fetchNoticesForDate(today, async (url) => {
    const m = url.match(/page=(\d+)/);
    const page = Number(m[1]);
    fetchedPages.push(page);
    return {
      ok: true,
      json: async () => ({ status: 1, data: { list: mockPages[page] || [] } }),
    };
  });

  assert.deepEqual(fetchedPages, [1, 2]);
  assert.equal(pagesFetched, 2);
  assert.equal(truncated, false);

  const summary = userscript.aggregateIncomeByDate(items, today);
  assert.equal(summary.rewardTotal, 30); // 10 + 15 + 5
  assert.equal(summary.rewardCount, 3);
  assert.equal(summary.tipTotal, 15); // 10 + 5
  assert.equal(summary.tipCount, 2);
  assert.equal(summary.lightSubTotal, 15); // 15
  assert.equal(summary.lightSubCount, 1);
  assert.equal(summary.influenceTotal, 5); // 3 + 2
  assert.equal(summary.influenceCount, 2);
  assert.equal(summary.entries.length, 5);
});

test('ajaxGetJson sends X-Requested-With header and rejects empty response cleanly', async () => {
  let capturedInit = null;
  const res = await userscript.ajaxGetJson('/user/my/wallet/list?act=income&page=1', async (_url, init) => {
    capturedInit = init;
    return {
      ok: true,
      text: async () => '{"status":1,"data":{"list":[]}}',
    };
  });
  assert.equal(capturedInit.credentials, 'same-origin');
  assert.equal(capturedInit.headers['X-Requested-With'], 'XMLHttpRequest');
  assert.equal(res.status, 1);

  await assert.rejects(
    () =>
      userscript.ajaxGetJson('/user/my/wallet/list?act=income&page=1', async () => ({
        ok: true,
        text: async () => '   ',
      })),
    /接口返回空内容/
  );
});

test('setupPostTemplates mounts toolbar when only #title and #editor exist before Quill initializes', () => {
  const dom = createMiniDom();
  const { doc, el } = dom;
  doc.head = el('head');
  doc.body = el('body');

  const titleWrap = el('div', { class: 'title' }, [el('div', { id: 'title' })]);
  const editorHost = el('div', { id: 'editor' });
  const editorContainer = el('div', { class: 'editor-container block' }, [
    titleWrap,
    el('div', { class: 'editor' }, [editorHost]),
  ]);
  doc.body.appendChild(editorContainer);
  doc.addEventListener = () => {};
  doc.removeEventListener = () => {};
  doc.querySelector = (sel) => doc.body.querySelector(sel);
  doc.querySelectorAll = (sel) => doc.body.querySelectorAll(sel);

  const app = userscript.createUserscriptApp({
    win: {},
    doc,
    gmGet: (k, def) => def,
    gmSet: () => {},
    gmAddStyle: () => {},
    gmRegisterMenu: () => {},
  });

  app.init();

  const bar = editorContainer.querySelector('.cmg-tpl-bar');
  assert.ok(bar, 'expected .cmg-tpl-bar to mount before .ql-editor exists');
  assert.equal(bar.nextSibling, titleWrap);

  app.destroy();
});

test('wallet ledger aggregator, wallet panel, and header notice mini bar compute and render today income', async () => {
  const today = userscript.formatLocalDate(new Date());
  const yesterday = userscript.formatLocalDate(new Date(Date.now() - 86_400_000));

  const mockIncomePages = {
    1: [
      { from_user_id: 1, relation_id: 10, gold_num: 15, real_income: '13.50', create_time: `${today} 12:06:02`, from_user_name: '.cry', post_title: '帖子A' },
      // Duplicate row on same page/next page
      { from_user_id: 1, relation_id: 10, gold_num: 15, real_income: '13.50', create_time: `${today} 12:06:02`, from_user_name: '.cry', post_title: '帖子A' },
      { from_user_id: 2, relation_id: 11, gold_num: 10, real_income: '9.00', create_time: `${today} 10:00:00`, from_user_name: '路人', post_title: '帖子B' },
      { from_user_id: 3, relation_id: 12, gold_num: 20, real_income: '18.00', create_time: `${yesterday} 23:50:00`, from_user_name: '昨日', post_title: '昨日帖' },
    ],
    2: [
      { from_user_id: 4, relation_id: 13, gold_num: 99, real_income: '89.10', create_time: `${yesterday} 10:00:00` },
    ],
  };

  const mockPointPages = {
    1: [
      { id: 1, value: 10, datetime: `${today} 10:55:30`, author_name: '樱', name: '附件购买' },
      { id: 2, value: 1, datetime: `${today} 09:00:00`, author_name: '系统', name: '主题加精' },
      { id: 3, value: -2, datetime: `${today} 08:30:00`, author_name: '系统', name: '回复被删除' },
      { id: 4, value: 5, datetime: `${yesterday} 20:00:00`, author_name: '昨日', name: '昨日加分' },
    ],
    2: [{ id: 5, value: 50, datetime: `${yesterday} 10:00:00` }],
  };

  const requestedUrls = [];
  const mockFetcher = async (url, init) => {
    assert.equal(init.headers['X-Requested-With'], 'XMLHttpRequest');
    requestedUrls.push(url);
    const page = Number((url.match(/page=(\d+)/) || [])[1] || 1);
    const list = url.includes('act=income') ? (mockIncomePages[page] || []) : (mockPointPages[page] || []);
    return {
      ok: true,
      text: async () => JSON.stringify({ status: 1, data: { list } }),
    };
  };

  const walletSummary = await userscript.fetchWalletIncomeForDate(today, mockFetcher);
  assert.equal(walletSummary.rewardGoldTotal, 25);
  assert.equal(walletSummary.realIncomeTotal, 22.5);
  assert.equal(walletSummary.rewardCount, 2);
  assert.equal(walletSummary.influenceTotal, 11);
  assert.equal(walletSummary.influenceCount, 2);
  assert.equal(walletSummary.influenceDeducted, 2);
  assert.equal(walletSummary.pagesFetched, 1);
  assert.equal(walletSummary.truncated, false);
  // Entries sorted newest-first
  assert.equal(walletSummary.entries[0].time, '12:06');
  assert.equal(walletSummary.entries[3].time, '09:00');

  // Verify DOM mounting on wallet.html + header notice dropdown
  const dom = createMiniDom();
  const { doc, el } = dom;
  doc.documentElement = el('html');
  doc.head = el('head');
  doc.body = el('body');

  const tabsMore = el('div', { class: 'tabs-more' });
  const floatContent = el('div', { class: 'content' }, [
    el('div', { class: 'tabs' }),
    el('div', { class: 'tabs-item' }),
    tabsMore,
  ]);
  const noticeTrigger = el('div', { class: 'notice' }, [
    el('div', { class: 'float' }, [floatContent]),
  ]);
  doc.body.appendChild(el('div', { class: 'header' }, [el('div', { class: 'info' }, [noticeTrigger])]));

  const infoContainer = el('div', { class: 'info-container block' }, [
    el('div', { class: 'tabs' }, [
      el('div', { class: 'item', 'data-type': 'center' }),
      el('div', { class: 'item', 'data-type': 'income' }),
    ]),
  ]);
  const listContainer = el('div', { class: 'list-container block' });
  const leftCol = el('div', { class: 'left' }, [infoContainer, listContainer]);
  doc.body.appendChild(
    el('div', { class: 'container' }, [
      el('div', { class: 'main' }, [el('div', { class: 'content' }, [leftCol])]),
    ])
  );

  doc.addEventListener = () => {};
  doc.removeEventListener = () => {};
  doc.querySelector = (sel) => doc.body.querySelector(sel);
  doc.querySelectorAll = (sel) => doc.body.querySelectorAll(sel);

  const app = userscript.createUserscriptApp({
    win: {},
    doc,
    fetcher: mockFetcher,
    gmGet: (k, def) => def,
    gmSet: () => {},
    gmAddStyle: () => {},
    gmRegisterMenu: () => {},
  });

  app.init();
  await new Promise((r) => setTimeout(r, 20));

  const walletPanel = leftCol.querySelector('#cmg-income-panel');
  assert.ok(walletPanel, 'expected wallet income panel to mount');
  assert.equal(walletPanel.previousSibling, infoContainer);
  assert.match(walletPanel.textContent, /\+25 金蘑菇/);
  assert.match(walletPanel.textContent, /实收收益 22\.5/);
  assert.match(walletPanel.textContent, /\+11 影响力/);

  const miniBar = floatContent.querySelector('.cmg-notice-income-bar');
  assert.ok(miniBar, 'expected header notice mini income bar');
  assert.equal(miniBar.previousSibling, tabsMore);
  noticeTrigger.dispatchEvent({ type: 'mouseenter' });
  await new Promise((r) => setTimeout(r, 20));
  assert.match(miniBar.textContent, /今日：打赏 \+25 金蘑菇 · 影响力 \+11/);

  app.destroy();
});

test('income cache store enforces today/past TTLs, prunes old dates, and avoids redundant fetches across page loads', async () => {
  const mem = new Map();
  const store = userscript.createIncomeCacheStore(
    (k, def) => (mem.has(k) ? mem.get(k) : def),
    (k, v) => mem.set(k, v)
  );

  const t0 = new Date('2026-12-09T10:00:00').getTime();
  for (let d = 1; d <= 9; d++) {
    const dateStr = `2026-12-0${d}`;
    store.set(dateStr, { date: dateStr, rewardGoldTotal: d, influenceTotal: d * 2 }, t0);
  }

  // Pruned to 7 most recent dates (2026-12-03 .. 2026-12-09)
  assert.equal(store.get('2026-12-01', t0, '2026-12-09'), null);
  assert.equal(store.get('2026-12-02', t0, '2026-12-09'), null);
  assert.ok(store.get('2026-12-03', t0, '2026-12-09'));

  // Today (2026-12-09) is fresh within 10 min, stale after 10 min
  assert.equal(store.get('2026-12-09', t0 + 5 * 60_000, '2026-12-09').isFresh, true);
  assert.equal(store.get('2026-12-09', t0 + 11 * 60_000, '2026-12-09').isFresh, false);

  // Past date (2026-12-08) stays fresh for 24 hours
  assert.equal(store.get('2026-12-08', t0 + 6 * 60 * 60_000, '2026-12-09').isFresh, true);
  assert.equal(store.get('2026-12-08', t0 + 25 * 60 * 60_000, '2026-12-09').isFresh, false);

  // Verify createUserscriptApp reuses cached summary with zero network requests until 刷新 is clicked
  const today = userscript.formatLocalDate(new Date());
  const sharedStorage = new Map();
  const gmGet = (k, def) => (sharedStorage.has(k) ? sharedStorage.get(k) : def);
  const gmSet = (k, v) => sharedStorage.set(k, v);

  let fetchCalls = 0;
  const mockFetcher = async (url) => {
    fetchCalls += 1;
    const isPage1 = url.includes('page=1');
    const list = !isPage1
      ? []
      : url.includes('act=income')
        ? [{ from_user_id: 1, relation_id: 1, gold_num: 10, real_income: '9.00', create_time: `${today} 12:00:00` }]
        : [{ id: 1, value: 3, datetime: `${today} 11:00:00` }];
    return { ok: true, text: async () => JSON.stringify({ status: 1, data: { list } }) };
  };

  function makeHeaderDom() {
    const dom = createMiniDom();
    const { doc, el } = dom;
    doc.documentElement = el('html');
    doc.head = el('head');
    doc.body = el('body');
    const tabsMore = el('div', { class: 'tabs-more' });
    const floatContent = el('div', { class: 'content' }, [el('div', { class: 'tabs' }), tabsMore]);
    const noticeTrigger = el('div', { class: 'notice' }, [el('div', { class: 'float' }, [floatContent])]);
    doc.body.appendChild(el('div', { class: 'header' }, [el('div', { class: 'info' }, [noticeTrigger])]));
    doc.addEventListener = () => {};
    doc.removeEventListener = () => {};
    doc.querySelector = (sel) => doc.body.querySelector(sel);
    doc.querySelectorAll = (sel) => doc.body.querySelectorAll(sel);
    return { doc, noticeTrigger, floatContent };
  }

  // First page load: hover fetches once (income p1+p2 and point p1+p2 = 4 calls)
  const page1 = makeHeaderDom();
  const app1 = userscript.createUserscriptApp({
    win: {},
    doc: page1.doc,
    fetcher: mockFetcher,
    gmGet,
    gmSet,
    gmAddStyle: () => {},
    gmRegisterMenu: () => {},
  });
  app1.init();
  assert.equal(fetchCalls, 0);
  page1.noticeTrigger.dispatchEvent({ type: 'mouseenter' });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(fetchCalls, 4);
  assert.match(page1.floatContent.querySelector('.cmg-notice-income-bar').textContent, /\+10 金蘑菇/);
  app1.destroy();

  // Second page load: immediately renders cached data with ZERO fetches even on hover!
  const page2 = makeHeaderDom();
  const app2 = userscript.createUserscriptApp({
    win: {},
    doc: page2.doc,
    fetcher: mockFetcher,
    gmGet,
    gmSet,
    gmAddStyle: () => {},
    gmRegisterMenu: () => {},
  });
  app2.init();
  const bar2 = page2.floatContent.querySelector('.cmg-notice-income-bar');
  assert.match(bar2.textContent, /今日：打赏 \+10 金蘑菇 · 影响力 \+3/);
  page2.noticeTrigger.dispatchEvent({ type: 'mouseenter' });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(fetchCalls, 4, 'expected zero fetches when fresh local cache exists');

  // Clicking 刷新 forces fresh fetch
  const refreshBtn = bar2.querySelector('.cmg-notice-income-refresh');
  refreshBtn.dispatchEvent({ type: 'click', preventDefault() {}, stopPropagation() {} });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(fetchCalls, 8);
  app2.destroy();
});

test('template store dual-writes to GM storage and localStorage with cross-store recovery and monotonic deletes', () => {
  const KEY = 'better_caimogu_post_templates_v1';

  function makeLocalStorage() {
    const map = new Map();
    return {
      map,
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => {
        map.set(k, String(v));
      },
      clear: () => map.clear(),
    };
  }

  // 1. Dual-write envelope { v: 2, updatedAt, items } to both GM and localStorage
  const gmMap = new Map();
  const ls = makeLocalStorage();
  const store1 = userscript.createTemplateStore(
    (k, def) => (gmMap.has(k) ? gmMap.get(k) : def),
    (k, v) => gmMap.set(k, v),
    ls
  );
  const saved = store1.saveNew({ name: '持久模板A', title: '标题A', contentHtml: '<p>正文A</p>' });
  assert.equal(store1.list().length, 1);

  const gmEnv = gmMap.get(KEY);
  const lsEnv = JSON.parse(ls.getItem(KEY));
  assert.equal(gmEnv.v, 2);
  assert.equal(lsEnv.v, 2);
  assert.ok(Number.isFinite(gmEnv.updatedAt) && gmEnv.updatedAt > 0);
  assert.equal(gmEnv.updatedAt, lsEnv.updatedAt);
  assert.equal(gmEnv.items.length, 1);
  assert.equal(lsEnv.items[0].name, '持久模板A');

  // 2. Recovery from localStorage when GM_getValue returns null (browser restart / namespace migration)
  gmMap.clear();
  const storeAfterGmLoss = userscript.createTemplateStore(
    (k, def) => (gmMap.has(k) ? gmMap.get(k) : def),
    (k, v) => gmMap.set(k, v),
    ls
  );
  const recoveredFromLs = storeAfterGmLoss.list();
  assert.equal(recoveredFromLs.length, 1);
  assert.equal(recoveredFromLs[0].id, saved.id);
  assert.equal(gmMap.get(KEY).items.length, 1, 'should auto-heal GM storage from localStorage');

  // 3. Recovery from GM storage when localStorage is wiped
  ls.clear();
  const storeAfterLsLoss = userscript.createTemplateStore(
    (k, def) => (gmMap.has(k) ? gmMap.get(k) : def),
    (k, v) => gmMap.set(k, v),
    ls
  );
  const recoveredFromGm = storeAfterLsLoss.list();
  assert.equal(recoveredFromGm.length, 1);
  assert.equal(recoveredFromGm[0].id, saved.id);
  assert.equal(JSON.parse(ls.getItem(KEY)).items.length, 1, 'should auto-heal localStorage from GM storage');

  // 4. Monotonic updatedAt prevents deleted templates from resurrecting when one store is stale
  const staleLsSnapshot = ls.getItem(KEY);
  assert.equal(storeAfterLsLoss.remove(saved.id), true);
  assert.equal(storeAfterLsLoss.list().length, 0);
  ls.setItem(KEY, staleLsSnapshot); // Simulate stale localStorage carrying old pre-delete item
  const storeAfterDeleteSync = userscript.createTemplateStore(
    (k, def) => (gmMap.has(k) ? gmMap.get(k) : def),
    (k, v) => gmMap.set(k, v),
    ls
  );
  assert.equal(storeAfterDeleteSync.list().length, 0, 'deleted template must not resurrect from stale localStorage');
  assert.equal(JSON.parse(ls.getItem(KEY)).items.length, 0, 'stale localStorage should be healed to empty');

  // 5. Legacy v1.2.1 plain Array compatibility and migration
  const legacyGm = new Map([[KEY, [{ id: 'tpl_legacy', name: '旧版数组模板', title: '旧标题', contentHtml: '<p>old</p>', updatedAt: 1700000000000 }]]]);
  const legacyLs = makeLocalStorage();
  const legacyStore = userscript.createTemplateStore(
    (k, def) => (legacyGm.has(k) ? legacyGm.get(k) : def),
    (k, v) => legacyGm.set(k, v),
    legacyLs
  );
  const legacyList = legacyStore.list();
  assert.equal(legacyList.length, 1);
  assert.equal(legacyList[0].name, '旧版数组模板');
  assert.equal(JSON.parse(legacyLs.getItem(KEY)).v, 2, 'legacy array should auto-heal companion store as v2 envelope');

  // 6. Explicit error when all configured stores fail; resilience when only one store fails
  const brokenBothStore = userscript.createTemplateStore(
    () => null,
    () => {
      throw new Error('GM write failed');
    },
    {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    }
  );
  assert.throws(() => brokenBothStore.saveNew({ name: '失败测试' }), /模板保存失败/);

  const noBackendStore = userscript.createTemplateStore(null, null, null);
  assert.throws(() => noBackendStore.saveNew({ name: '无存储测试' }), /没有可用的本地存储/);

  const partialGmOnlyMem = new Map();
  const partialStore = userscript.createTemplateStore(
    (k, def) => (partialGmOnlyMem.has(k) ? partialGmOnlyMem.get(k) : def),
    (k, v) => partialGmOnlyMem.set(k, v),
    {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    }
  );
  const savedPartial = partialStore.saveNew({ name: '降级可用模板', title: '仅GM成功' });
  assert.equal(savedPartial.name, '降级可用模板');
  assert.equal(partialStore.list().length, 1);
});

test('createUserscriptApp falls back to pageWin.localStorage (unsafeWindow) for template persistence', () => {
  const KEY = 'better_caimogu_post_templates_v1';
  const pageStorageMap = new Map();
  const pageLs = {
    getItem: (k) => (pageStorageMap.has(k) ? pageStorageMap.get(k) : null),
    setItem: (k, v) => {
      pageStorageMap.set(k, String(v));
    },
  };

  function makePublishDom() {
    const dom = createMiniDom();
    const { doc, el } = dom;
    doc.documentElement = el('html');
    doc.head = el('head');
    doc.body = el('body');
    const titleEl = el('div', { id: 'title' }, ['测试标题']);
    const qlEditor = el('div', { class: 'ql-editor' });
    qlEditor.innerHTML = '<p>测试正文</p>';
    const editorHost = el('div', { class: 'editor', id: 'editor' }, [qlEditor]);
    const editorContainer = el('div', { class: 'editor-container block' }, [
      el('div', { class: 'title' }, [titleEl]),
      editorHost,
    ]);
    doc.body.appendChild(editorContainer);
    doc.addEventListener = () => {};
    doc.removeEventListener = () => {};
    doc.querySelector = (sel) => doc.body.querySelector(sel);
    doc.querySelectorAll = (sel) => doc.body.querySelectorAll(sel);
    return { doc };
  }

  // Simulated session 1: win has no localStorage (sandboxed), prompt returns template name, GM loses data after restart
  const gmMem1 = new Map();
  const dom1 = makePublishDom();
  const app1 = userscript.createUserscriptApp({
    win: {
      location: { pathname: '/post/publish', href: 'https://www.caimogu.cc/post/publish' },
      prompt: () => '跨重启模板',
      alert: () => {},
    },
    pageWin: {
      location: { pathname: '/post/publish', href: 'https://www.caimogu.cc/post/publish' },
      localStorage: pageLs,
    },
    doc: dom1.doc,
    gmGet: (k, def) => (gmMem1.has(k) ? gmMem1.get(k) : def),
    gmSet: (k, v) => gmMem1.set(k, v),
    gmAddStyle: () => {},
    gmRegisterMenu: () => {},
  });
  app1.init();
  const saveBtn = dom1.doc.querySelectorAll('.cmg-tpl-btn').find((b) => b.textContent === '存为新模板');
  assert.ok(saveBtn, 'expected 存为新模板 button');
  saveBtn.dispatchEvent({ type: 'click', preventDefault() {}, stopPropagation() {} });
  app1.destroy();

  assert.ok(pageStorageMap.has(KEY), 'template must be written to pageWin.localStorage');

  // Simulated session 2 after browser restart: GM storage is empty, only pageWin.localStorage survives
  const gmMem2 = new Map();
  const dom2 = makePublishDom();
  const app2 = userscript.createUserscriptApp({
    win: {
      location: { pathname: '/post/publish', href: 'https://www.caimogu.cc/post/publish' },
    },
    pageWin: {
      location: { pathname: '/post/publish', href: 'https://www.caimogu.cc/post/publish' },
      localStorage: pageLs,
    },
    doc: dom2.doc,
    gmGet: (k, def) => (gmMem2.has(k) ? gmMem2.get(k) : def),
    gmSet: (k, v) => gmMem2.set(k, v),
    gmAddStyle: () => {},
    gmRegisterMenu: () => {},
  });
  app2.init();
  const options = dom2.doc.querySelectorAll('.cmg-tpl-select option');
  assert.equal(options.some((o) => o.textContent === '跨重启模板'), true, 'should recover template dropdown item from pageWin.localStorage');
  app2.destroy();
});
