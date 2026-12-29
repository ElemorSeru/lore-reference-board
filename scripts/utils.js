import { loreRefBoard_Dialog, loreRefBoard_byId, loreRefBoard_filePickerImpl, loreRefBoard_getDragEventData, loreRefBoard_openImagePopout, loreRefBoard_openPicker } from "./compat.js";

const loreRefBoard_escapeHtml = (s) =>
    String(s ?? "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#039;");

const loreRefBoard_isSvgIcon = (icon) => typeof icon === "string" && icon.endsWith(".svg");

const _loreRefBoard_OWN_PIN_ICONS = new Set(["icons/svg/teleport.svg", "icons/svg/whale.svg"]);
const _loreRefBoard_OWN_ICON_DIR = "modules/lore-reference-board/assets/ui-icons/";

function loreRefBoard_pinIconUrl(icon) {
    const core = icon.startsWith(_loreRefBoard_OWN_ICON_DIR) ? `icons/svg/${icon.slice(_loreRefBoard_OWN_ICON_DIR.length)}` : icon;
    return _loreRefBoard_OWN_PIN_ICONS.has(core) ? `${_loreRefBoard_OWN_ICON_DIR}${core.slice("icons/svg/".length)}` : core;
}

function loreRefBoard_decodeName(name) {
    if (!/%[0-9a-f]{2}/i.test(name)) return name;
    try { return decodeURIComponent(name); } catch { return name; }
}

function loreRefBoard_showImageToPlayers(src, title = "") {
    game.socket.emit("shareImage", { image: src, title, uuid: null });
    loreRefBoard_openImagePopout(src, title);
}

const _loreRefBoard_svgIconCache = new Map();
const _loreRefBoard_SVG_SHAPES = new Set(["g", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "defs", "clippath", "mask", "lineargradient",
    "radialgradient", "stop", "symbol", "use", "title", "desc"]);
const _loreRefBoard_SVG_ATTRS = new Set(["d", "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry", "width", "height", "points", "transform", "viewbox",
    "opacity", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-miterlimit", "stroke-dasharray", "stroke-opacity", "fill-rule", "clip-rule",
    "clip-path", "mask", "id", "offset", "stop-color", "stop-opacity", "gradientunits", "gradienttransform", "preserveaspectratio", "style", "href", "xlink:href"]);

// inlined SVG can contain scripts, handlers, and links
function _loreRefBoard_keepSvgShapes(parent) {
    for (const node of [...parent.children]) {
        if (node.namespaceURI !== "http://www.w3.org/2000/svg" || !_loreRefBoard_SVG_SHAPES.has(node.localName.toLowerCase())) {
            node.remove();
            continue;
        }
        for (const attr of [...node.attributes]) {
            const name = attr.name.toLowerCase(), value = attr.value.trim();
            const link = name === "href" || name === "xlink:href";
            if (!_loreRefBoard_SVG_ATTRS.has(name) || (link && !value.startsWith("#")) || (!link && /url\s*\(|\\|expression|@import/i.test(value) && !/^url\(#[\w-]+\)$/.test(value))) {
                node.removeAttribute(attr.name);
            }
        }
        _loreRefBoard_keepSvgShapes(node);
    }
}

async function loreRefBoard_fetchSvgData(url) {
    if (_loreRefBoard_svgIconCache.has(url)) return _loreRefBoard_svgIconCache.get(url);
    try {
        const resp = await fetch(url);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const text = await resp.text();
        const parser = new DOMParser();
        const doc = parser.parseFromString(text, "image/svg+xml");
        const svgEl = doc.querySelector("svg");
        if (!svgEl) throw new Error("No <svg> element found");
        const stated = svgEl.getAttribute("viewBox") ?? "";
        const viewBox = /^[\d\s.,+-]+$/.test(stated) ? stated : "0 0 512 512";
        _loreRefBoard_keepSvgShapes(svgEl);
        svgEl.querySelectorAll("[fill]").forEach(el => {
            el.removeAttribute("fill");
            el.removeAttribute("fill-opacity");
        });
        const result = { viewBox, inner: svgEl.innerHTML };
        _loreRefBoard_svgIconCache.set(url, result);
        return result;
    } catch (err) {
        console.warn(`[lore-reference-board] Could not load SVG icon "${url}":`, err);
        _loreRefBoard_svgIconCache.set(url, null);
        return null;
    }
}

function loreRefBoard_pickImagePath(current = "modules/") {
    return new Promise((resolve) => {
        const FP = loreRefBoard_filePickerImpl();
        loreRefBoard_openPicker(new FP({
            type: "image",
            current: current || "modules/",
            callback: (path) => resolve(path),
        }));
    });
}

const loreRefBoard_IMAGE_EXTS = new Set(["png", "jpg", "jpeg", "webp", "gif", "svg", "bmp", "avif"]);

function loreRefBoard_isVideoPath(src) {
    const ext = /\.([a-z0-9]+)$/i.exec(String(src ?? "").split(/[?#]/)[0])?.[1]?.toLowerCase();
    return !!ext && Object.keys(CONST.VIDEO_FILE_EXTENSIONS ?? {}).includes(ext);
}

function loreRefBoard_stillVideo(src) {
    const video = document.createElement("video");
    video.className = "lr-map-video";
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.src = src;
    return video;
}

function _loreRefBoard_docTypeForExt(ext) {
    const e = (ext ?? "").toLowerCase();
    if (e === "pdf") return "pdf";
    if (e === "txt") return "txt";
    if (e === "md") return "md";
    if (e === "html" || e === "htm") return "html";
    if (e === "docx") return "docx";
    if (loreRefBoard_IMAGE_EXTS.has(e)) return "image";
    return null;
}

function loreRefBoard_pickDocFilePath(current = "modules/") {
    return new Promise((resolve) => {
        const FP = loreRefBoard_filePickerImpl();
        loreRefBoard_openPicker(new FP({
            type: "any",
            current: current || "modules/",
            callback: (path) => resolve(path),
        }));
    });
}

// Open FilePicker for Reference grid file cells,  only PDF, TXT, and Markdown.
function loreRefBoard_pickRefFilePath(current = "modules/") {
    return new Promise((resolve) => {
        const FP = loreRefBoard_filePickerImpl();
        const fp = new FP({
            type: "any",
            extensions: [".pdf", ".txt", ".md"],
            current: current || "modules/",
            callback: (path) => resolve(path),
        });
        fp.extensions = [".pdf", ".txt", ".md"];
        loreRefBoard_openPicker(fp);
    });
}

function _loreRefBoard_isUrl(path) {
    return /^https?:\/\//i.test(path ?? "");
}

function loreRefBoard_normalizePath(raw) {
    const trimmed = (raw ?? "").trim();
    if (_loreRefBoard_isUrl(trimmed)) return trimmed;
    let p = trimmed.replace(/\\/g, "/");
    p = p.replace(/^\/+/, "");
    p = p.replace(/^[Dd]ata\//, "");
    return p;
}

function loreRefBoard_afterDialogRender(setupFn, maxTries = 60) {
    let tries = 0;
    // main window animation frames stop while a detached window covers it
    const tick = () => { if (setupFn()) return; if (++tries < maxTries) setTimeout(tick, 16); };
    setTimeout(tick, 16);
}

function loreRefBoard_attachDialogValidation(anchorId, actionName, requiredIds) {
    loreRefBoard_afterDialogRender(() => {
        const anchor = loreRefBoard_byId(anchorId);
        if (!anchor) return false;

        const dialogEl = anchor.closest(".dialog, .app, [data-appid]");
        const btn = dialogEl?.querySelector(`[data-action="${CSS.escape(actionName)}"]`);
        const form = anchor.closest("form");
        if (!btn || !form) return false;

        const inputs = requiredIds
            .map(id => form.elements[id] ?? loreRefBoard_byId(id))
            .filter(Boolean);

        const update = () => {
            const allFilled = inputs.every(el => el.value.trim() !== "");
            btn.disabled = !allFilled;
            btn.style.opacity = allFilled ? "" : "0.4";
            btn.style.cursor = allFilled ? "" : "not-allowed";
        };

        update();
        inputs.forEach(el => el.addEventListener("input", update));
        return true;
    });
}

// Faction relationship lines
const loreRefBoard_LINE_DASH = { solid: "none", dashed: "8 6", dotted: "2 4", "dash-dot": "10 4 2 4" };

function loreRefBoard_lineDashArray(style) {
    return loreRefBoard_LINE_DASH[style] ?? "none";
}

function loreRefBoard_parseRatingInput(current, raw) {
    const trimmed = String(raw ?? "").trim();
    if (trimmed === "") return current;

    // "=" forces an absolute value. "=-20" sets the rating to -20 instead of subtracting 20 from the current value.
    if (trimmed.startsWith("=")) {
        const abs = Number(trimmed.slice(1));
        return Number.isNaN(abs) ? current : abs;
    }

    if (/^[+-]/.test(trimmed)) {
        const delta = Number(trimmed);
        return Number.isNaN(delta) ? current : current + delta;
    }

    const abs = Number(trimmed);
    return Number.isNaN(abs) ? current : abs;
}

// Entity tokens droppable onto faction circles
const loreRefBoard_FACTION_DOC_TYPES = new Set(["Actor", "Item", "JournalEntry", "RollTable"]);

function loreRefBoard_getFactionDocIcon(doc) {
    if (doc?.img) return doc.img;
    switch (doc?.documentName) {
        case "JournalEntry": return "icons/svg/book.svg";
        case "RollTable": return "icons/svg/d20-grey.svg";
        case "Actor": return "icons/svg/mystery-man.svg";
        case "Item": return "icons/svg/item-bag.svg";
        default: return "icons/svg/mystery-man.svg";
    }
}

async function loreRefBoard_resolveDroppedFactionEntity(event) {
    let data;
    try { data = loreRefBoard_getDragEventData(event); }
    catch { return null; }

    if (!data?.type || !loreRefBoard_FACTION_DOC_TYPES.has(data.type)) return null;

    const uuid = data.uuid ?? (data.id ? `${data.type}.${data.id}` : null);
    if (!uuid) return null;

    const doc = await fromUuid(uuid);
    if (!doc) return null;

    return { uuid: doc.uuid, type: data.type, name: doc.name, img: loreRefBoard_getFactionDocIcon(doc) };
}

function loreRefBoard_computeImageRect(containerW, containerH, imgNW, imgNH) {
    if (!imgNW || !imgNH) return { offsetX: 0, offsetY: 0, displayW: containerW, displayH: containerH };
    const cr = containerW / containerH;
    const ir = imgNW / imgNH;
    if (ir > cr) {
        const dh = containerW / ir;
        return { offsetX: 0, offsetY: (containerH - dh) / 2, displayW: containerW, displayH: dh };
    }
    const dw = containerH * ir;
    return { offsetX: (containerW - dw) / 2, offsetY: 0, displayW: dw, displayH: containerH };
}

const loreRefBoard_LIBS = {
    pdf: { src: "pdf.min.js", get: () => globalThis.pdfjsLib },
    mammoth: { src: "mammoth.browser.min.js", get: () => globalThis.mammoth },
    marked: { src: "marked.min.js", get: () => globalThis.marked },
    panzoom: { src: "panzoom.min.js", get: () => globalThis.Panzoom }
};
const loreRefBoard_libLoads = new Map();

function loreRefBoard_viewOf(el) {
    return el?.ownerDocument?.defaultView ?? window;
}

// Panzoom only accepts elements from its own window
function loreRefBoard_loadPanzoomInto(view) {
    if (!view || view === window || view.Panzoom) return Promise.resolve(view?.Panzoom ?? globalThis.Panzoom);
    return new Promise((resolve, reject) => {
        const el = view.document.createElement("script");
        el.src = "modules/lore-reference-board/scripts/libs/panzoom.min.js";
        el.onload = () => view.Panzoom ? resolve(view.Panzoom) : reject(new Error("panzoom.min.js didn't load"));
        el.onerror = () => {
            el.remove();
            reject(new Error("panzoom.min.js didn't load"));
        };
        view.document.head.appendChild(el);
    });
}

function loreRefBoard_panzoomOf(el) {
    return loreRefBoard_viewOf(el).Panzoom ?? null;
}

function loreRefBoard_loadLib(name) {
    const lib = loreRefBoard_LIBS[name];
    if (lib.get()) return Promise.resolve(lib.get());
    let pending = loreRefBoard_libLoads.get(name);
    if (pending) return pending;
    pending = new Promise((resolve, reject) => {
        const el = document.createElement("script");
        el.src = `modules/lore-reference-board/scripts/libs/${lib.src}`;
        el.onload = () => lib.get() ? resolve(lib.get()) : reject(new Error(`${lib.src} didn't load`));
        el.onerror = () => {
            el.remove();
            reject(new Error(`${lib.src} didn't load`));
        };
        document.head.appendChild(el);
    }).then(value => {
        if (name === "pdf") value.GlobalWorkerOptions.workerSrc = "modules/lore-reference-board/scripts/libs/pdf.worker.min.js";
        if (name === "panzoom") window.PanzoomLoaded = true;
        return value;
    });
    pending.catch(err => {
        loreRefBoard_libLoads.delete(name);
        console.warn("[lore-reference-board]", err.message);
    });
    loreRefBoard_libLoads.set(name, pending);
    return pending;
}

const loreRefBoard_CLEAN_KEEP = new Set(["a", "abbr", "b", "blockquote", "br", "caption", "code", "col", "colgroup", "dd", "del", "details", "div", "dl", "dt",
    "em", "figcaption", "figure", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "i", "img", "input", "ins", "kbd", "li", "mark", "ol", "p", "pre", "q", "s", "small",
    "span", "strong", "sub", "summary", "sup", "table", "tbody", "td", "tfoot", "th", "thead", "tr", "u", "ul"]);
const loreRefBoard_CLEAN_DROP = new Set(["script", "style", "iframe", "frame", "frameset", "object", "embed", "applet", "template", "noscript", "noembed", "noframes",
    "xmp", "plaintext", "svg", "math", "form", "button", "select", "textarea", "link", "meta", "base", "title", "head", "audio", "video", "canvas"]);
const loreRefBoard_CLEAN_ATTRS = {
    a: ["title"], img: ["alt", "title", "width", "height"], td: ["align", "colspan", "rowspan"], th: ["align", "colspan", "rowspan"],
    ol: ["start"], details: ["open"], input: ["checked"], abbr: ["title"]
};
const loreRefBoard_CLEAN_IMAGE = /^data:image\/(png|jpe?g|gif|webp|bmp|avif);base64,/i;

function loreRefBoard_cleanUrl(value, image = false) {
    const raw = String(value ?? "").trim();
    if (image && loreRefBoard_CLEAN_IMAGE.test(raw)) return raw;
    let protocol;
    try { protocol = new URL(raw, "https://lore-reference-board.invalid/").protocol; }
    catch { return null; }
    return ["http:", "https:"].includes(protocol) || (!image && protocol === "mailto:") ? raw : null;
}

function loreRefBoard_cleanNode(parent) {
    for (const node of [...parent.childNodes]) {
        if (node.nodeType === Node.TEXT_NODE) continue;
        const tag = node.nodeType === Node.ELEMENT_NODE && node.namespaceURI === "http://www.w3.org/1999/xhtml" ? node.localName : null;
        if (!tag || loreRefBoard_CLEAN_DROP.has(tag) || (tag === "input" && node.getAttribute("type") !== "checkbox")) {
            node.remove();
            continue;
        }
        if (!loreRefBoard_CLEAN_KEEP.has(tag)) {
            loreRefBoard_cleanNode(node);
            node.replaceWith(...node.childNodes);
            continue;
        }
        const keep = loreRefBoard_CLEAN_ATTRS[tag] ?? [];
        for (const attr of [...node.attributes]) {
            const name = attr.name.toLowerCase();
            if (keep.includes(name)) continue;
            let value = null;
            if (name === "id" && attr.value.trim()) value = `lrb-doc-${attr.value.trim()}`;
            else if (name === "href" && tag === "a") value = attr.value.trim().startsWith("#") ? `#lrb-doc-${attr.value.trim().slice(1)}` : loreRefBoard_cleanUrl(attr.value);
            else if (name === "src" && tag === "img") value = loreRefBoard_cleanUrl(attr.value, true);
            else if (name === "class" && tag === "code" && /^language-[\w-]+$/.test(attr.value)) value = attr.value;
            if (value === null) node.removeAttribute(attr.name);
            else node.setAttribute(attr.name, value);
        }
        if (tag === "input") {
            node.setAttribute("type", "checkbox");
            node.setAttribute("disabled", "");
        }
        loreRefBoard_cleanNode(node);
    }
}

// marked and mammoth allow raw HTML and script links
function loreRefBoard_cleanHtml(html) {
    if (!html) return "";
    const doc = new DOMParser().parseFromString(String(html), "text/html");
    loreRefBoard_cleanNode(doc.body);
    return doc.body.innerHTML;
}

function loreRefBoard_headingFor(content, slug) {
    const seen = new Map();
    for (const heading of content.querySelectorAll("h1, h2, h3, h4, h5, h6")) {
        const base = heading.textContent.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");
        const count = seen.get(base) ?? 0;
        seen.set(base, count + 1);
        if ((count ? `${base}-${count}` : base) === slug) return heading;
    }
    return null;
}

// core opens in file links in new windows too
function loreRefBoard_bindDocLinks(content) {
    if (!content || content.dataset.lrbDocLinks) return;
    content.dataset.lrbDocLinks = "1";
    content.addEventListener("click", ev => {
        const link = ev.target.closest?.('a[href^="#"]');
        if (!link || !content.contains(link)) return;
        ev.preventDefault();
        ev.stopPropagation();
        let id = link.getAttribute("href").slice(1);
        try { id = decodeURIComponent(id); } catch {  }
        const target = content.querySelector(`[id="${CSS.escape(id)}"]`) ?? loreRefBoard_headingFor(content, id.replace(/^lrb-doc-/, ""));
        target?.scrollIntoView({ block: "start" });
    });
}

// innerHTML on a live element loads images and fires their handlers
function loreRefBoard_textBody(html) {
    const doc = new DOMParser().parseFromString(String(html ?? ""), "text/html");
    doc.querySelectorAll("script, style, template, noscript").forEach(el => el.remove());
    // textContent puts nothing between one block and the next
    doc.body.querySelectorAll("p, div, li, br, tr, td, th, h1, h2, h3, h4, h5, h6, blockquote, pre, dt, dd, hr, section, article").forEach(el => el.after(" "));
    return doc.body;
}

function loreRefBoard_htmlToText(html) {
    if (!html) return "";
    return (loreRefBoard_textBody(html).textContent ?? "").trim();
}

// pdf.js 3.4 can execute PDF font code unless eval is off
function loreRefBoard_openPdf(lib, data) {
    // pdf.js resolves worker asset paths against the worker file
    const core = folder => new URL(`scripts/pdfjs/web/${folder}/`, document.baseURI).href;
    return lib.getDocument({
        data,
        isEvalSupported: false,
        cMapUrl: core("cmaps"),
        cMapPacked: true,
        standardFontDataUrl: core("standard_fonts")
    });
}

function loreRefBoard_trackPdfPage(scrollEl, pageEls, input) {
    const seen = new Map();
    const observer = new (loreRefBoard_viewOf(scrollEl).IntersectionObserver)(entries => {
        for (const e of entries) seen.set(e.target, e.isIntersecting ? e.intersectionRatio : 0);
        let best = null, most = 0;
        for (const [el, ratio] of seen) {
            if (ratio > most) { most = ratio; best = el; }
        }
        if (best && input && input.ownerDocument.activeElement !== input) input.value = best.dataset.page;
    }, { root: scrollEl, threshold: [0.1, 0.5] });
    pageEls.forEach(el => observer.observe(el));
    return observer;
}

function loreRefBoard_releaseFarPdfPage(scrollEl, rendered, near, keep, current) {
    if (rendered.size <= 8) return;
    const far = [...rendered].filter(m => m !== keep && !near.has(m))
        .sort((a, b) => Math.abs(b - current) - Math.abs(a - current))[0];
    if (far === undefined) return;
    const el = scrollEl.querySelector(`.lrb-pdf-page-ph[data-page="${far}"]`);
    const wrap = el?.querySelector(".lrb-pdf-page-wrap");
    if (el && wrap) {
        el.style.height = wrap.style.height;
        for (const c of wrap.querySelectorAll("canvas")) c.width = c.height = 0;
        el.replaceChildren();
    }
    rendered.delete(far);
}

async function loreRefBoard_renderPdfTextLayer(container, textContent, viewport) {
    const lib = globalThis.pdfjsLib;
    if (!lib) return;
    try {
        if (typeof lib.TextLayer === "function") {
            // pdf.js v3+ API
            try {
                const tl = new lib.TextLayer({ textContentSource: textContent, container, viewport });
                await tl.render();
            } catch {
                // fallback to v2 API in case TextLayer constructor changed
                if (typeof lib.renderTextLayer === "function") {
                    const task = lib.renderTextLayer({ textContentSource: textContent, container, viewport, textDivs: [] });
                    if (task?.promise) await task.promise;
                }
            }
        } else if (typeof lib.renderTextLayer === "function") {
            const task = lib.renderTextLayer({ textContentSource: textContent, container, viewport, textDivs: [] });
            if (task?.promise) await task.promise;
        }
    } catch (err) {
        console.warn("[lore-reference-board] PDF text layer render failed:", err);
    }
}

const loreRefBoard_PDF_LIG = { 'ﬀ': 'ff', 'ﬁ': 'fi', 'ﬂ': 'fl', 'ﬃ': 'ffi', 'ﬄ': 'ffl', 'ﬅ': 'st', 'ﬆ': 'st' };

function loreRefBoard_highlightPdfTextLayer(textLayer, queryText) {
    if (!textLayer || !queryText?.trim()) return;
    textLayer.querySelectorAll(".lr-hl-span").forEach(s => s.classList.remove("lr-hl-span"));
    const spans = Array.from(textLayer.querySelectorAll("span"));
    if (!spans.length) return;

    const needle = queryText.toLowerCase()
        .replace(/[\uFB00-\uFB06]/g, c => loreRefBoard_PDF_LIG[c] ?? c)
        .replace(/\s+/g, " ").trim();
    if (!needle) return;

    // pdf.js span boundaries are ambiguous, scan both ways
    const build = (boundaryIsSpace) => {
        const hay = [];
        const spanIdx = [];
        let lastWasSpace = true;
        for (let s = 0; s < spans.length; s++) {
            for (const ch of spans[s].textContent) {
                for (const c of (loreRefBoard_PDF_LIG[ch] ?? ch).toLowerCase()) {
                    if (c === " " || c === "\t" || c === "\n" || c === "\r" || c === "\u00a0") {
                        if (lastWasSpace) continue;
                        hay.push(" ");
                        spanIdx.push(s);
                        lastWasSpace = true;
                    } else {
                        hay.push(c);
                        spanIdx.push(s);
                        lastWasSpace = false;
                    }
                }
            }
            if (boundaryIsSpace && !lastWasSpace) { hay.push(" "); spanIdx.push(s); lastWasSpace = true; }
        }
        return { hayStr: hay.join(""), spanIdx };
    };

    const mark = ({ hayStr, spanIdx }) => {
        let from = 0;
        while (true) {
            const idx = hayStr.indexOf(needle, from);
            if (idx === -1) break;
            const first = spanIdx[idx];
            const last = spanIdx[idx + needle.length - 1];
            for (let s = first; s <= last; s++) {
                if (spans[s].textContent) spans[s].classList.add("lr-hl-span");
            }
            from = idx + needle.length;
        }
    };

    mark(build(true));
    mark(build(false));
}

// Keep/Clear/Cancel prompt for a source change.
async function loreRefBoard_pinChangePrompt(title, bodyHtml) {
    const result = await loreRefBoard_Dialog.wait({
        classes: ["lore-rb-dialog"],
        window: { title },
        content: bodyHtml,
        buttons: [
            { action: "keep", label: game.i18n.localize("lore-reference-board.Pin.KeepPins"), default: true, callback: () => "keep" },
            { action: "clear", label: game.i18n.localize("lore-reference-board.Pin.ClearPins"), callback: () => "clear" },
            { action: "cancel", label: game.i18n.localize("lore-reference-board.Common.Cancel") },
        ],
        rejectClose: false,
    });
    return (result === "keep" || result === "clear") ? result : "cancel";
}

// Shared panzoom scale zoom slider + label.
function loreRefBoard_syncZoomBar(html, scale, sliderSel, labelSel) {
    const pct = Math.round((scale ?? 1) * 100);
    const slider = html.find(sliderSel)[0];
    const label = html.find(labelSel)[0];
    if (slider) slider.value = pct;
    if (label) label.textContent = pct + "%";
}

// Lazy getPanzoom
function loreRefBoard_bindZoomControls(html, getPanzoom, ids, sync) {
    html.find(ids.zoomIn).off("click").on("click", () => { const pz = getPanzoom(); if (pz) pz.zoomIn({ step: 0.1 }); });
    html.find(ids.zoomOut).off("click").on("click", () => { const pz = getPanzoom(); if (pz) pz.zoomOut({ step: 0.1 }); });
    html.find(ids.reset).off("click").on("click", () => { const pz = getPanzoom(); if (pz) pz.reset(); });
    html.find(ids.slider).off("input").on("input", (ev) => {
        const pz = getPanzoom();
        if (!pz) return;
        const scale = Number(ev.currentTarget.value) / 100;
        pz.zoom(scale, { animate: false });
        sync(scale);
    });
}

// moving a window in v14 resets scrollTop so record it as it changes
function loreRefBoard_keepScroll(el, place) {
    if (!el) return;
    const top = place.top;
    let waiting = 0;
    if (top) {
        el.scrollTop = top;
        for (const img of el.querySelectorAll("img")) {
            if (img.complete) continue;
            waiting++;
            const done = () => {
                if (waiting <= 0) return;
                waiting--;
                el.scrollTop = top;
            };
            img.addEventListener("load", done, { once: true });
            img.addEventListener("error", done, { once: true });
        }
        for (const type of ["wheel", "pointerdown", "keydown"]) el.addEventListener(type, () => { waiting = 0; }, { once: true, passive: true });
    }
    el.addEventListener("scroll", () => { if (el.isConnected && !waiting) place.top = el.scrollTop; }, { passive: true });
}

function loreRefBoard_keepPdfPlace(scrollEl, pageEls, place) {
    const topOf = el => el.getBoundingClientRect().top - scrollEl.getBoundingClientRect().top - scrollEl.clientTop;
    const align = () => {
        const el = pageEls[place.n - 1];
        if (el) scrollEl.scrollTop += topOf(el) + place.part * el.offsetHeight;
        aligned = scrollEl.scrollTop;
    };
    let aligned = 0;
    let aligning = !!place.n;
    if (aligning) {
        align();
        const stop = () => { aligning = false; };
        const viewer = scrollEl.closest(".lrb-pdf-viewer-wrap") ?? scrollEl;
        for (const type of ["wheel", "pointerdown", "keydown"]) viewer.addEventListener(type, stop, { once: true, passive: true, capture: true });
        setTimeout(stop, 15000);
    }
    const record = () => {
        if (!scrollEl.isConnected) return;
        const el = pageEls.findLast(p => topOf(p) <= 1) ?? pageEls[0];
        place.n = Number(el.dataset.page);
        place.part = -topOf(el) / el.offsetHeight;
    };
    scrollEl.addEventListener("scroll", () => {
        // a jump from the search or the sidebar
        if (aligning && Math.abs(scrollEl.scrollTop - aligned) > scrollEl.clientHeight / 2) aligning = false;
        if (!aligning) record();
    }, { passive: true });
    scrollEl.addEventListener("lrb-pdf-page-rendered", () => aligning ? align() : record());
}

export { loreRefBoard_keepPdfPlace, loreRefBoard_keepScroll, _loreRefBoard_docTypeForExt, _loreRefBoard_isUrl, loreRefBoard_LINE_DASH, loreRefBoard_afterDialogRender, loreRefBoard_attachDialogValidation, loreRefBoard_bindDocLinks, loreRefBoard_cleanHtml, loreRefBoard_computeImageRect, loreRefBoard_decodeName, loreRefBoard_escapeHtml, loreRefBoard_fetchSvgData, loreRefBoard_highlightPdfTextLayer, loreRefBoard_htmlToText, loreRefBoard_isSvgIcon, loreRefBoard_isVideoPath, loreRefBoard_pinIconUrl, loreRefBoard_lineDashArray, loreRefBoard_loadLib, loreRefBoard_loadPanzoomInto, loreRefBoard_normalizePath, loreRefBoard_openPdf, loreRefBoard_parseRatingInput, loreRefBoard_pickDocFilePath, loreRefBoard_panzoomOf, loreRefBoard_pickImagePath, loreRefBoard_pickRefFilePath, loreRefBoard_pinChangePrompt, loreRefBoard_releaseFarPdfPage, loreRefBoard_trackPdfPage, loreRefBoard_renderPdfTextLayer, loreRefBoard_bindZoomControls, loreRefBoard_resolveDroppedFactionEntity, loreRefBoard_showImageToPlayers, loreRefBoard_stillVideo, loreRefBoard_syncZoomBar, loreRefBoard_textBody, loreRefBoard_viewOf };
