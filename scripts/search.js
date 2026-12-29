import { loreRefBoard_byId, loreRefBoard_find } from "./compat.js";
import { loreRefBoard_resolveJournalRef } from "./journal-helpers.js";
import { loreRefBoard_loadTabs } from "./storage.js";
import { loreRefBoard_decodeName, loreRefBoard_escapeHtml, loreRefBoard_highlightPdfTextLayer, loreRefBoard_htmlToText, loreRefBoard_loadLib, loreRefBoard_openPdf, loreRefBoard_viewOf } from "./utils.js";

const loreRefBoard_SEARCH_CACHE_PFX = "lrb-sc2";
const loreRefBoard_SEARCH_STATE_PFX = "lrb-ss";
const loreRefBoard_SEARCH_MAX_PCT = 0.35;
const loreRefBoard_SEARCH_MIN_W = 220;
const loreRefBoard_SEARCH_DEBOUNCE_MS = 280;

const loreRefBoard_memIndex = new Map();
let loreRefBoard_searchCellObs = null;
let loreRefBoard_searchIsDragging = false;
let loreRefBoard_searchDebounceTimer = null;
const loreRefBoard_searchCollapsedIds = new Set();
const loreRefBoard_SEARCH_PAGE = 50;
const loreRefBoard_searchShown = new Map();
const loreRefBoard_searchLower = new WeakMap();
const loreRefBoard_indexProgress = new Map();
const loreRefBoard_indexCanceled = new Set();
const loreRefBoard_indexWork = new Set();

function loreRefBoard_indexBadgeAnchor(id) {
    if (id.startsWith("doc::")) {
        const app = game.loreReferenceBoardAppInstance;
        if (!app?.rendered || app.activeTab !== id.slice(5)) return null;
        const pane = loreRefBoard_byId("lr-doc-pane");
        return pane?.querySelector(":scope > .lrt-doc-file-bar, :scope > .lrt-doc-linked-bar") ?? pane;
    }
    if (id.startsWith("ref::")) {
        return loreRefBoard_find(`.lrt-ref-cell[data-cell-id="${id.slice(5)}"] .lrt-ref-cell-header`);
    }
    return null;
}

function loreRefBoard_updateIndexBadge(id) {
    const prog = loreRefBoard_indexProgress.get(id);
    let badge = loreRefBoard_find(`.lrb-index-badge[data-index-id="${id}"]`);
    if (!prog) { badge?.remove(); return; }
    const anchor = loreRefBoard_indexBadgeAnchor(id);
    if (!anchor) { badge?.remove(); return; }
    if (!badge || !anchor.contains(badge)) {
        badge?.remove();
        badge = document.createElement("span");
        badge.className = "lrb-index-badge";
        badge.dataset.indexId = id;
        badge.innerHTML =
            `<i class="fas fa-spinner fa-spin"></i><span class="lrb-index-badge-text"></span>` +
            `<a class="lrb-index-badge-cancel" title="${loreRefBoard_escapeHtml(game.i18n.localize("lore-reference-board.Search.CancelIndexing"))}"><i class="fas fa-times"></i></a>`;
        badge.querySelector(".lrb-index-badge-cancel").addEventListener("click", (ev) => {
            ev.preventDefault();
            loreRefBoard_indexCanceled.add(id);
            loreRefBoard_indexProgress.delete(id);
            loreRefBoard_updateIndexBadge(id);
        });
        anchor.insertBefore(badge, anchor.querySelector(".lrt-doc-btn"));
    }
    badge.querySelector(".lrb-index-badge-text").textContent =
        game.i18n.format("lore-reference-board.Search.IndexingPages", { done: prog.done, total: prog.total });
}

function loreRefBoard_indexProgressStart(id, total) {
    loreRefBoard_indexCanceled.delete(id);
    loreRefBoard_indexProgress.set(id, { done: 0, total });
    loreRefBoard_updateIndexBadge(id);
}

function loreRefBoard_indexProgressStep(id, done, total) {
    if (!loreRefBoard_indexProgress.has(id)) return;
    loreRefBoard_indexProgress.set(id, { done, total });
    loreRefBoard_updateIndexBadge(id);
}

function loreRefBoard_indexProgressEnd(id) {
    loreRefBoard_indexProgress.delete(id);
    loreRefBoard_updateIndexBadge(id);
}


async function loreRefBoard_clearSearchCache() {
    await loreRefBoard_searchCacheReady();
    loreRefBoard_storedIndex.clear();
    loreRefBoard_memIndex.clear();
    await loreRefBoard_searchDbWrite(store => store.delete(loreRefBoard_searchDbRange()));
}

async function loreRefBoard_forceIndexAll(onProgress, shouldCancel) {
    await loreRefBoard_clearSearchCache();
    const tabs = await loreRefBoard_loadTabs();
    const items = [];
    for (const tab of tabs) {
        if (tab.type === "document") items.push({ kind: "doc", tab });
        else if (tab.type === "reference") {
            for (const c of (tab.cells ?? [])) items.push({ kind: "ref", tab, cell: c });
        }
    }
    let done = 0;
    for (const item of items) {
        if (shouldCancel?.()) { loreRefBoard_maybeRefreshSearch(); return false; }
        if (item.kind === "doc") {
            await loreRefBoard_indexDocTab(item.tab, true).catch(() => {});
        } else {
            const cellName = item.cell.name || (item.cell.filePath ?? "").split("/").pop() || "Cell";
            await loreRefBoard_indexRefCell(item.cell, cellName, item.tab.id, true).catch(() => {});
        }
        onProgress?.(++done, items.length);
    }
    await Promise.allSettled([...loreRefBoard_indexWork]);
    loreRefBoard_maybeRefreshSearch();
    // canceled while the last source was indexing
    return !shouldCancel?.();
}

function loreRefBoard_searchWorldKey(pfx) {
    return `${pfx}::${game.world?.id ?? "x"}`;
}

function loreRefBoard_searchHash(s) {
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
    return `${s.length.toString(36)}-${h.toString(36)}`;
}

// page edits don't touch the journal's modified time
function loreRefBoard_journalStamp(entry) {
    const pages = (entry?.pages?.contents ?? []).map(p => `${p.id}:${p._stats?.modifiedTime ?? 0}`).join(",");
    return `${entry?._stats?.modifiedTime ?? 0}|${loreRefBoard_searchHash(pages)}`;
}

async function loreRefBoard_fileStamp(path) {
    try {
        const r = await fetch(path, { method: "HEAD" });
        if (!r.ok) return null;
        const stamp = `${r.headers.get("last-modified") ?? ""}|${r.headers.get("content-length") ?? ""}`;
        return stamp === "|" ? null : stamp;
    } catch { return null; }
}

function loreRefBoard_recheckFile(id, path, cached, reindex) {
    loreRefBoard_fileStamp(path).then(stamp => {
        if (loreRefBoard_memIndex.get(id) !== cached) return;
        if ("stamp" in cached && (!stamp || stamp === cached.stamp)) return;
        loreRefBoard_dropCachedIndex(id);
        reindex().catch(() => {});
    });
}

const loreRefBoard_fileChecks = new Set();

function loreRefBoard_rewarm(id, path, reindex) {
    if (loreRefBoard_fileChecks.has(id)) return;
    loreRefBoard_fileChecks.add(id);
    const rec = loreRefBoard_memIndex.get(id);
    if (!rec) return;
    if ("stamp" in rec) {
        loreRefBoard_recheckFile(id, path, rec, reindex);
        return;
    }
    if (!("hash" in rec)) return;
    fetch(path).then(r => (r.ok ? r.text() : null)).then(raw => {
        if (raw === null || loreRefBoard_memIndex.get(id) !== rec || loreRefBoard_searchHash(raw) === rec.hash) return;
        loreRefBoard_memIndex.delete(id);
        return reindex();
    }).catch(() => {});
}

async function loreRefBoard_reindexJournal(journal, deleted = false) {
    const mentions = ref => !!ref && String(ref).includes(journal.id);
    let touched = false;
    for (const tab of await loreRefBoard_loadTabs()) {
        if (tab.type === "document" && tab.docType === "journal" && mentions(tab.docRef)) {
            loreRefBoard_dropCachedIndex(`doc::${tab.id}`);
            if (!deleted) await loreRefBoard_indexDocTab(tab);
            touched = true;
        }
        if (tab.type !== "reference") continue;
        for (const c of (tab.cells ?? [])) {
            if (c.docType !== "JournalEntry" || !mentions(c.docUuid)) continue;
            loreRefBoard_dropCachedIndex(`ref::${c.id}`);
            if (!deleted) await loreRefBoard_indexRefCell(c, c.name || (c.filePath ?? "").split("/").pop() || "Cell", tab.id);
            touched = true;
        }
    }
    if (touched) loreRefBoard_maybeRefreshSearch();
}

function loreRefBoard_journalChanged(journal, deleted = false) {
    if (!journal?.id || !loreRefBoard_memIndex.size) return;
    loreRefBoard_reindexJournal(journal, deleted).catch(err => console.warn("[lore-reference-board] reindex after a journal edit failed:", err));
}

Hooks.on("createJournalEntryPage", page => loreRefBoard_journalChanged(page.parent));
Hooks.on("updateJournalEntryPage", page => loreRefBoard_journalChanged(page.parent));
Hooks.on("deleteJournalEntryPage", page => loreRefBoard_journalChanged(page.parent));
Hooks.on("updateJournalEntry", journal => loreRefBoard_journalChanged(journal));
Hooks.on("deleteJournalEntry", journal => loreRefBoard_journalChanged(journal, true));

const loreRefBoard_SEARCH_DB = "lore-reference-board-search";
const loreRefBoard_storedIndex = new Map();
let loreRefBoard_searchDbOpening = null;
let loreRefBoard_searchCacheLoading = null;

// large PDFs can exhaust localStorage shared with client settings
function loreRefBoard_openSearchDb() {
    loreRefBoard_searchDbOpening ??= new Promise(resolve => {
        let request;
        try { request = indexedDB.open(loreRefBoard_SEARCH_DB, 1); }
        catch { resolve(null); return; }
        request.onupgradeneeded = () => request.result.createObjectStore("index");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => resolve(null);
        request.onblocked = () => resolve(null);
    });
    return loreRefBoard_searchDbOpening;
}

function loreRefBoard_searchDbKey(id) {
    return `${game.world?.id ?? "x"}::${id}`;
}

function loreRefBoard_searchDbRange() {
    const pfx = loreRefBoard_searchDbKey("");
    return IDBKeyRange.bound(pfx, pfx + "\uffff");
}

function loreRefBoard_searchDbWrite(change) {
    return loreRefBoard_openSearchDb().then(db => {
        if (!db) return;
        return new Promise(resolve => {
            const tx = db.transaction("index", "readwrite");
            change(tx.objectStore("index"));
            tx.oncomplete = tx.onerror = tx.onabort = () => resolve();
        });
    }).catch(err => console.warn("[lore-reference-board] search cache write failed:", err));
}

function loreRefBoard_searchCacheReady() {
    loreRefBoard_searchCacheLoading ??= (async () => {
        const db = await loreRefBoard_openSearchDb();
        const pfx = loreRefBoard_searchDbKey("");
        if (db) {
            await new Promise(resolve => {
                const request = db.transaction("index").objectStore("index").openCursor(loreRefBoard_searchDbRange());
                request.onsuccess = () => {
                    const cursor = request.result;
                    if (!cursor) return resolve();
                    loreRefBoard_storedIndex.set(String(cursor.key).slice(pfx.length), cursor.value);
                    cursor.continue();
                };
                request.onerror = () => resolve();
            });
        }
        loreRefBoard_adoptOldSearchCache();
    })().catch(err => console.warn("[lore-reference-board] search cache unavailable:", err));
    return loreRefBoard_searchCacheLoading;
}

function loreRefBoard_adoptOldSearchCache() {
    const pfx = loreRefBoard_searchWorldKey(loreRefBoard_SEARCH_CACHE_PFX) + "::";
    let keys = [];
    try { keys = Object.keys(localStorage).filter(k => k.startsWith(pfx)); } catch { return; }
    for (const key of keys) {
        const id = key.slice(pfx.length);
        try {
            const entry = JSON.parse(localStorage.getItem(key));
            if (entry && !loreRefBoard_storedIndex.has(id)) loreRefBoard_saveCachedIndex(id, entry);
        } catch (err) {
            console.warn("[lore-reference-board] dropped an unreadable search record:", id, err);
        }
        localStorage.removeItem(key);
    }
}

function loreRefBoard_loadCachedIndex(id) {
    return loreRefBoard_storedIndex.get(id) ?? null;
}

function loreRefBoard_saveCachedIndex(id, entry) {
    loreRefBoard_storedIndex.set(id, entry);
    loreRefBoard_searchDbWrite(store => store.put(entry, loreRefBoard_searchDbKey(id)));
}

function loreRefBoard_dropCachedIndex(id) {
    loreRefBoard_memIndex.delete(id);
    loreRefBoard_storedIndex.delete(id);
    loreRefBoard_searchDbWrite(store => store.delete(loreRefBoard_searchDbKey(id)));
}

function loreRefBoard_startIndexing(id, placeholder) {
    loreRefBoard_memIndex.set(id, placeholder);
    return () => loreRefBoard_memIndex.get(id) === placeholder;
}

function loreRefBoard_trackWork(work) {
    loreRefBoard_indexWork.add(work);
    work.finally(() => loreRefBoard_indexWork.delete(work)).catch(() => {});
    return work;
}

const loreRefBoard_HEAVY_LIMIT = 2;
const loreRefBoard_heavyQueue = [];
let loreRefBoard_heavyRunning = 0;

function loreRefBoard_runHeavy(job) {
    return new Promise((resolve, reject) => {
        loreRefBoard_heavyQueue.push({ job, resolve, reject });
        loreRefBoard_pumpHeavy();
    });
}

function loreRefBoard_pumpHeavy() {
    while (loreRefBoard_heavyRunning < loreRefBoard_HEAVY_LIMIT && loreRefBoard_heavyQueue.length) {
        const { job, resolve, reject } = loreRefBoard_heavyQueue.shift();
        loreRefBoard_heavyRunning++;
        Promise.resolve().then(job).then(resolve, reject).finally(() => {
            loreRefBoard_heavyRunning--;
            loreRefBoard_pumpHeavy();
        });
    }
}

function loreRefBoard_pdfPageText(items) {
    let text = "", spaced = "";
    for (const item of items) {
        text += item.str + (item.hasEOL ? " " : "");
        spaced += item.str + " ";
    }
    const tidy = s => s.replace(/\s+/g, " ").trim();
    return { text: tidy(text), spaced: tidy(spaced) };
}

async function loreRefBoard_pdfToChunks(path, progressId = null, current = () => true) {
    let task = null;
    try {
        if (!current()) return null;
        const lib = await loreRefBoard_loadLib("pdf").catch(() => null);
        if (!lib) return null;
        const resp = await fetch(path);
        if (!resp.ok) return null;
        const buf = await resp.arrayBuffer();
        if (!current()) return null;
        task = loreRefBoard_openPdf(lib, buf);
        const pdf = await task.promise;
        if (progressId) loreRefBoard_indexProgressStart(progressId, pdf.numPages);
        const chunks = [];
        for (let i = 1; i <= pdf.numPages; i++) {
            if (!current()) return null;
            if (progressId && loreRefBoard_indexCanceled.has(progressId)) return "canceled";
            const pg = await pdf.getPage(i);
            const ct = await pg.getTextContent();
            const { text, spaced } = loreRefBoard_pdfPageText(ct.items);
            if (text) chunks.push(spaced === text ? { text, location: { page: i } } : { text, alt: spaced, location: { page: i } });
            if (progressId) loreRefBoard_indexProgressStep(progressId, i, pdf.numPages);
        }
        return chunks;
    } catch (err) {
        console.warn("[lore-reference-board] PDF indexing failed:", err);
        return null;
    } finally {
        task?.destroy();
        if (progressId && current()) loreRefBoard_indexProgressEnd(progressId);
    }
}

async function loreRefBoard_docxToText(path, current = () => true) {
    try {
        if (!current()) return null;
        const mammoth = await loreRefBoard_loadLib("mammoth").catch(() => null);
        if (!mammoth) return null;
        const resp = await fetch(path);
        if (!resp.ok) return null;
        const arrayBuffer = await resp.arrayBuffer();
        const result = await mammoth.convertToHtml({ arrayBuffer });
        return loreRefBoard_htmlToText(result.value ?? "");
    } catch (err) {
        console.warn("[lore-reference-board] DOCX indexing failed:", err);
        return null;
    }
}

function loreRefBoard_maybeRefreshSearch() {
    try {
        const panel = loreRefBoard_byId("lr-search-panel");
        if (!panel) return;
        const input = loreRefBoard_byId("lr-search-input");
        const q = input?.value ?? "";
        if (!q || q.trim().length < 2) return;
        const results = loreRefBoard_runSearch(q);
        loreRefBoard_patchSearchPanelState({ results });
        loreRefBoard_renderSearchResults(results, q, panel);
    } catch (err) {
        console.warn("[lore-reference-board] maybeRefreshSearch failed:", err);
    }
}

async function loreRefBoard_indexDocTab(tab, awaitHeavy = false) {
    await loreRefBoard_searchCacheReady();
    const id = `doc::${tab.id}`;
    const docType = tab.docType ?? null;
    const docRef = tab.docRef ?? null;
    const name = tab.name ?? "";

    if (!docType || docType === "image") {
        loreRefBoard_memIndex.set(id, { id, name, type: docType ?? "none", chunks: [], docRef: null });
        return;
    }

    if (docType === "url") {
        loreRefBoard_memIndex.set(id, { id, name, type: "url", chunks: [], docRef: null });
        return;
    }

    if (docType === "journal") {
        const _exJ = loreRefBoard_memIndex.get(id);
        if (_exJ && _exJ.docRef !== docRef) loreRefBoard_dropCachedIndex(id);
        if (loreRefBoard_memIndex.has(id)) return;
        const current = loreRefBoard_startIndexing(id, { id, name, type: "indexing", chunks: [], docRef });
        const entry = await loreRefBoard_resolveJournalRef(docRef);
        if (!current()) return;
        if (!entry) { loreRefBoard_memIndex.delete(id); return; }
        const modTime = loreRefBoard_journalStamp(entry);
        const cached = loreRefBoard_loadCachedIndex(id);
        if (cached?.docRef === docRef && cached?.lastModified === modTime) {
            loreRefBoard_memIndex.set(id, cached);
            loreRefBoard_maybeRefreshSearch();
            return;
        }
        const pages = (entry.pages?.contents ?? []).slice().sort((a, b) => a.sort - b.sort);
        const chunks = pages
            .map((p, i) => {
                const text = loreRefBoard_htmlToText(p.text?.content ?? "");
                return text.trim() ? { text, location: { pageIndex: i, pageId: p.id } } : null;
            })
            .filter(Boolean);
        const rec = { id, name, type: "journal", chunks, lastModified: modTime, docRef };
        loreRefBoard_memIndex.set(id, rec);
        loreRefBoard_saveCachedIndex(id, rec);
        loreRefBoard_maybeRefreshSearch();
        return;
    }

    if (docType === "pdf") {
        const _exP = loreRefBoard_memIndex.get(id);
        if (_exP && _exP.docRef !== docRef) loreRefBoard_dropCachedIndex(id);
        if (loreRefBoard_memIndex.has(id)) return loreRefBoard_rewarm(id, docRef, () => loreRefBoard_indexDocTab(tab));
        loreRefBoard_fileChecks.add(id);
        const cached = loreRefBoard_loadCachedIndex(id);
        if (cached?.docRef === docRef && cached.v === 2) {
            loreRefBoard_memIndex.set(id, cached);
            loreRefBoard_recheckFile(id, docRef, cached, () => loreRefBoard_indexDocTab(tab));
            return;
        }
        const current = loreRefBoard_startIndexing(id, { id, name, type: "pdf-indexing", chunks: [], docRef });
        const work = loreRefBoard_trackWork((async () => {
            if (!(await loreRefBoard_loadLib("pdf").catch(() => null))) {
                if (!current()) return;
                loreRefBoard_memIndex.set(id, { id, name, type: "pdf-unavailable", chunks: [], docRef });
                loreRefBoard_maybeRefreshSearch();
                return;
            }
            const stamp = await loreRefBoard_fileStamp(docRef);
            const chunks = await loreRefBoard_runHeavy(() => loreRefBoard_pdfToChunks(docRef, id, current));
            if (!current()) return;
            if (chunks === "canceled") {
                loreRefBoard_memIndex.set(id, { id, name, type: "canceled", chunks: [], docRef });
                return;
            }
            if (!chunks) {
                // don't cache failed reads. The file may be fixed
                loreRefBoard_memIndex.set(id, { id, name: name, type: "pdf", chunks: [], docRef: docRef, stamp: null });
                loreRefBoard_maybeRefreshSearch();
                return;
            }
            const rec = { id, name, type: "pdf", chunks, docRef, stamp, v: 2 };
            loreRefBoard_memIndex.set(id, rec);
            loreRefBoard_saveCachedIndex(id, rec);
            loreRefBoard_maybeRefreshSearch();
        })());
        if (awaitHeavy) await work;
        return;
    }

    if (docType === "docx") {
        const _exD = loreRefBoard_memIndex.get(id);
        if (_exD && _exD.docRef !== docRef) loreRefBoard_dropCachedIndex(id);
        if (loreRefBoard_memIndex.has(id)) return loreRefBoard_rewarm(id, docRef, () => loreRefBoard_indexDocTab(tab));
        loreRefBoard_fileChecks.add(id);
        const cached = loreRefBoard_loadCachedIndex(id);
        if (cached?.docRef === docRef) {
            loreRefBoard_memIndex.set(id, cached);
            loreRefBoard_recheckFile(id, docRef, cached, () => loreRefBoard_indexDocTab(tab));
            return;
        }
        const current = loreRefBoard_startIndexing(id, { id, name, type: "docx-indexing", chunks: [], docRef });
        const work = loreRefBoard_trackWork((async () => {
            if (!(await loreRefBoard_loadLib("mammoth").catch(() => null))) {
                if (!current()) return;
                loreRefBoard_memIndex.set(id, { id, name, type: "docx-unavailable", chunks: [], docRef });
                loreRefBoard_maybeRefreshSearch();
                return;
            }
            const stamp = await loreRefBoard_fileStamp(docRef);
            const text = await loreRefBoard_runHeavy(() => loreRefBoard_docxToText(docRef, current));
            if (!current()) return;
            if (text === null) {
                loreRefBoard_memIndex.set(id, { id, name, type: "docx", chunks: [], docRef, stamp: null });
                loreRefBoard_maybeRefreshSearch();
                return;
            }
            const rec = { id, name, type: "docx", chunks: [{ text, location: {} }], docRef, stamp };
            loreRefBoard_memIndex.set(id, rec);
            loreRefBoard_saveCachedIndex(id, rec);
            loreRefBoard_maybeRefreshSearch();
        })());
        if (awaitHeavy) await work;
        return;
    }

    // txt, md, html
    const _exT = loreRefBoard_memIndex.get(id);
    if (_exT && _exT.docRef !== docRef) loreRefBoard_dropCachedIndex(id);
    if (loreRefBoard_memIndex.has(id)) return loreRefBoard_rewarm(id, docRef, () => loreRefBoard_indexDocTab(tab));
    loreRefBoard_fileChecks.add(id);
    const current = loreRefBoard_startIndexing(id, { id, name, type: "indexing", chunks: [], docRef });
    const cached = loreRefBoard_loadCachedIndex(id);
    try {
        const resp = await fetch(docRef);
        if (!current()) return;
        if (!resp.ok) {
            console.warn(`[lore-reference-board] fetch failed for ${docRef}: ${resp.status}`);
            loreRefBoard_memIndex.delete(id);
            return;
        }
        const raw = await resp.text();
        if (!current()) return;
        const hash = loreRefBoard_searchHash(raw);
        if (cached?.hash === hash) {
            loreRefBoard_memIndex.set(id, cached);
            loreRefBoard_maybeRefreshSearch();
            return;
        }
        const text = (docType === "txt" || docType === "md") ? raw : loreRefBoard_htmlToText(raw);
        const rec = { id, name, type: docType, chunks: [{ text, location: {} }], docRef, hash };
        loreRefBoard_memIndex.set(id, rec);
        loreRefBoard_saveCachedIndex(id, rec);
    } catch (err) {
        console.warn(`[lore-reference-board] indexing failed for ${docRef}:`, err);
        if (current()) loreRefBoard_memIndex.delete(id);
        return;
    }
    loreRefBoard_maybeRefreshSearch();
}

async function loreRefBoard_indexRefCell(cell, cellName, tabId = null, awaitHeavy = false) {
    await loreRefBoard_searchCacheReady();
    const id = `ref::${cell.id}`;

    if (cell.docType === "file") {
        const fType = cell.fileType ?? "txt";
        const fPath = cell.filePath ?? "";

        if (fType === "img") {
            loreRefBoard_memIndex.set(id, { id, name: cellName, type: "image", chunks: [], parentTabId: tabId });
            return;
        }

        if (fType === "pdf") {
            const _exRP = loreRefBoard_memIndex.get(id);
            if (_exRP && _exRP.docRef !== fPath) loreRefBoard_dropCachedIndex(id);
            if (loreRefBoard_memIndex.has(id)) return loreRefBoard_rewarm(id, fPath, () => loreRefBoard_indexRefCell(cell, cellName, tabId));
            loreRefBoard_fileChecks.add(id);
            const cached = loreRefBoard_loadCachedIndex(id);
            if (cached?.docRef === fPath && cached.v === 2) {
                loreRefBoard_memIndex.set(id, cached);
                loreRefBoard_recheckFile(id, fPath, cached, () => loreRefBoard_indexRefCell(cell, cellName, tabId));
                return;
            }
            const current = loreRefBoard_startIndexing(id, { id, name: cellName, type: "pdf-indexing", chunks: [], docRef: fPath, parentTabId: tabId });
            const work = loreRefBoard_trackWork((async () => {
                if (!(await loreRefBoard_loadLib("pdf").catch(() => null))) {
                    if (!current()) return;
                    loreRefBoard_memIndex.set(id, { id, name: cellName, type: "pdf-unavailable", chunks: [], docRef: fPath, parentTabId: tabId });
                    loreRefBoard_maybeRefreshSearch();
                    return;
                }
                const stamp = await loreRefBoard_fileStamp(fPath);
                const chunks = await loreRefBoard_runHeavy(() => loreRefBoard_pdfToChunks(fPath, id, current));
                if (!current()) return;
                if (chunks === "canceled") {
                    loreRefBoard_memIndex.set(id, { id, name: cellName, type: "canceled", chunks: [], docRef: fPath, parentTabId: tabId });
                    return;
                }
                if (!chunks) {
                    loreRefBoard_memIndex.set(id, { id, name: cellName, type: "pdf", chunks: [], docRef: fPath, parentTabId: tabId, stamp: null });
                    loreRefBoard_maybeRefreshSearch();
                    return;
                }
                const rec = { id, name: cellName, type: "pdf", chunks, docRef: fPath, parentTabId: tabId, stamp, v: 2 };
                loreRefBoard_memIndex.set(id, rec);
                loreRefBoard_saveCachedIndex(id, rec);
                loreRefBoard_maybeRefreshSearch();
            })());
            if (awaitHeavy) await work;
            return;
        }

        const _exRF = loreRefBoard_memIndex.get(id);
        if (_exRF && _exRF.docRef !== fPath) loreRefBoard_dropCachedIndex(id);
        if (loreRefBoard_memIndex.has(id)) return loreRefBoard_rewarm(id, fPath, () => loreRefBoard_indexRefCell(cell, cellName, tabId));
        loreRefBoard_fileChecks.add(id);
        const current = loreRefBoard_startIndexing(id, { id, name: cellName, type: "indexing", chunks: [], docRef: fPath, parentTabId: tabId });
        const cached = loreRefBoard_loadCachedIndex(id);
        let _cellRefreshed = false;
        try {
            const resp = await fetch(fPath);
            if (!current()) return;
            if (!resp.ok) {
                console.warn(`[lore-reference-board] fetch failed for cell ${fPath}: ${resp.status}`);
                loreRefBoard_memIndex.delete(id);
                return;
            }
            const raw = await resp.text();
            if (!current()) return;
            const hash = loreRefBoard_searchHash(raw);
            if (cached?.hash === hash) {
                loreRefBoard_memIndex.set(id, cached);
                _cellRefreshed = true;
            } else {
                const text = (fType === "txt" || fType === "md") ? raw : loreRefBoard_htmlToText(raw);
                const rec = { id, name: cellName, type: fType, chunks: [{ text, location: {} }], docRef: fPath, hash, parentTabId: tabId };
                loreRefBoard_memIndex.set(id, rec);
                loreRefBoard_saveCachedIndex(id, rec);
                _cellRefreshed = true;
            }
        } catch (err) {
            console.warn(`[lore-reference-board] cell indexing failed for ${fPath}:`, err);
            if (current()) loreRefBoard_memIndex.delete(id);
        }
        if (_cellRefreshed) loreRefBoard_maybeRefreshSearch();
        return;
    }

    if (cell.docType === "JournalEntry") {
        const docRef = cell.docUuid ?? "";
        const known = loreRefBoard_memIndex.get(id);
        if (known?.docRef === docRef) return;
        if (known) loreRefBoard_dropCachedIndex(id);
        const current = loreRefBoard_startIndexing(id, { id, name: cellName, type: "indexing", chunks: [], docRef, parentTabId: tabId });
        try {
            const resolved = await fromUuid(docRef);
            if (!current()) return;
            const doc = resolved?.documentName === "JournalEntryPage" ? resolved.parent : resolved;
            if (!doc) { loreRefBoard_memIndex.delete(id); return; }
            const modTime = loreRefBoard_journalStamp(doc);
            const cached = loreRefBoard_loadCachedIndex(id);
            if (cached?.docRef === docRef && cached?.lastModified === modTime) {
                loreRefBoard_memIndex.set(id, cached);
                loreRefBoard_maybeRefreshSearch();
                return;
            }
            const pages = (doc.pages?.contents ?? []).slice().sort((a, b) => a.sort - b.sort);
            const chunks = pages
                .map((p, i) => {
                    const text = loreRefBoard_htmlToText(p.text?.content ?? "");
                    return text.trim() ? { text, location: { pageIndex: i, pageId: p.id } } : null;
                })
                .filter(Boolean);
            const rec = { id, name: cellName, type: "journal", chunks, lastModified: modTime, docRef, parentTabId: tabId };
            loreRefBoard_memIndex.set(id, rec);
            loreRefBoard_saveCachedIndex(id, rec);
            loreRefBoard_maybeRefreshSearch();
        } catch (err) {
            console.warn("[lore-reference-board] journal cell indexing failed:", err);
            if (current()) loreRefBoard_memIndex.delete(id);
        }
        return;
    }

    loreRefBoard_memIndex.set(id, { id, name: cellName, type: cell.docType ?? "other", chunks: [], parentTabId: tabId });
}

function loreRefBoard_runSearch(query) {
    if (!query || query.trim().length < 2) return [];
    const q = query.trim().toLowerCase().replace(/\s+/g, " ");
    const results = [];

    for (const [, entry] of loreRefBoard_memIndex) {
        if (entry.type === "url" || entry.type === "pdf-unavailable" || entry.type === "docx-unavailable" || entry.type === "indexing" || entry.type === "pdf-indexing" || entry.type === "docx-indexing") {
            results.push({ id: entry.id, name: entry.name, type: entry.type, matches: [], parentTabId: entry.parentTabId ?? null });
            continue;
        }
        if (!entry.chunks.length) continue;

        const matches = [];
        for (const chunk of entry.chunks) {
            let lower = loreRefBoard_searchLower.get(chunk);
            if (lower === undefined) loreRefBoard_searchLower.set(chunk, lower = { text: chunk.text.toLowerCase(), alt: chunk.alt?.toLowerCase() });
            const key = lower.text.includes(q) || !lower.alt ? "text" : "alt";
            let idx = 0;
            let occurrenceIdx = 0;
            while (true) {
                const pos = lower[key].indexOf(q, idx);
                if (pos === -1) break;
                const start = Math.max(0, pos - 55);
                const end = Math.min(chunk[key].length, pos + q.length + 55);
                matches.push({
                    snippet: chunk[key].slice(start, end),
                    matchStart: pos - start,
                    matchLen: q.length,
                    location: chunk.location,
                    occurrenceIdx,
                });
                occurrenceIdx++;
                idx = pos + q.length;
            }
        }
        if (matches.length) results.push({ id: entry.id, name: entry.name, type: entry.type, matches, parentTabId: entry.parentTabId ?? null });
    }
    return results;
}

function loreRefBoard_searchPlain(text) {
    return text.replace(/@(?:UUID|Embed)\[[^\]]*\](?:\{([^}]*)\})?/g, (_, label) => label ?? "")
        .replace(/\S*(?:JournalEntry|JournalEntryPage|Compendium|Actor|Item|RollTable)\.[\w.-]+(?:\s+inline)?\]/g, "")
        .replace(/@(?:UUID|Embed)\[[^\]]*$/, "");
}

function loreRefBoard_searchSnippetHtml(snippet, start, len) {
    const pre = loreRefBoard_escapeHtml(loreRefBoard_searchPlain(snippet.slice(0, start)));
    const hit = loreRefBoard_escapeHtml(snippet.slice(start, start + len));
    const post = loreRefBoard_escapeHtml(loreRefBoard_searchPlain(snippet.slice(start + len)));
    return `${pre}<mark>${hit}</mark>${post}`;
}

function loreRefBoard_searchTypeIcon(type) {
    const icons = {
        "pdf": "fa-file-pdf", "pdf-indexing": "fa-file-pdf", "pdf-unavailable": "fa-file-pdf",
        "txt": "fa-file-lines", "md": "fa-file-code", "html": "fa-file-code",
        "docx": "fa-file-word", "docx-indexing": "fa-file-word", "docx-unavailable": "fa-file-word",
        "journal": "fa-book-open", "url": "fa-globe", "image": "fa-image",
    };
    return icons[type] ?? "fa-file";
}

function loreRefBoard_getIndexStatus() {
    let indexed = 0, pending = 0, skipped = 0;
    for (const [, e] of loreRefBoard_memIndex) {
        if (e.type === "indexing" || e.type === "pdf-indexing" || e.type === "docx-indexing") pending++;
        else if (!e.chunks?.length) skipped++;
        else indexed++;
    }
    return { indexed, pending, skipped };
}

function loreRefBoard_renderSearchResults(results, query, panel) {
    const el = panel.querySelector("#lr-search-results");
    if (!el) return;

    if (!query || query.trim().length < 2) { el.innerHTML = ""; return; }

    const { indexed, pending } = loreRefBoard_getIndexStatus();
    const statusBar = pending > 0
        ? `<div class="lr-search-status-bar">${game.i18n.format("lore-reference-board.Search.IndexingStatus", { indexed, pending })}</div>`
        : "";

    if (!results.length) {
        el.innerHTML = statusBar + `<div class="lr-search-status">${game.i18n.localize("lore-reference-board.Search.NoResults")}</div>`;
        return;
    }

    const colBar = panel.querySelector("#lr-search-collapse-bar");
    if (colBar) colBar.style.display = results.length > 1 ? "" : "none";

    el.innerHTML = statusBar + results.map((r, ri) => {
        const icon = loreRefBoard_searchTypeIcon(r.type);
        const collapsed = loreRefBoard_searchCollapsedIds.has(r.id);
        const chevron = `<i class="fas fa-chevron-down lr-search-chevron${collapsed ? " lr-search-chevron--up" : ""}"></i>`;
        const hdr = `<div class="lr-search-group-label" data-group-id="${loreRefBoard_escapeHtml(r.id)}">${chevron}<i class="fas ${icon}"></i>${loreRefBoard_escapeHtml(loreRefBoard_decodeName(r.name))}</div>`;

        if (r.type === "url") {
            return `<div class="lr-search-group" data-group-id="${loreRefBoard_escapeHtml(r.id)}">${hdr}<div class="lr-search-group-rows"><div class="lr-search-result lr-search-na"><span class="lr-search-snippet">${game.i18n.localize("lore-reference-board.Search.NotSearchable")}</span></div></div></div>`;
        }
        if (r.type === "pdf-unavailable") {
            return `<div class="lr-search-group" data-group-id="${loreRefBoard_escapeHtml(r.id)}">${hdr}<div class="lr-search-group-rows"><div class="lr-search-result lr-search-na"><span class="lr-search-snippet">${game.i18n.localize("lore-reference-board.Search.PdfUnavailable")}</span></div></div></div>`;
        }
        if (r.type === "docx-unavailable") {
            return `<div class="lr-search-group" data-group-id="${loreRefBoard_escapeHtml(r.id)}">${hdr}<div class="lr-search-group-rows"><div class="lr-search-result lr-search-na"><span class="lr-search-snippet">${game.i18n.localize("lore-reference-board.Search.DocxUnavailable")}</span></div></div></div>`;
        }
        if (r.type === "indexing" || r.type === "pdf-indexing" || r.type === "docx-indexing") {
            return `<div class="lr-search-group" data-group-id="${loreRefBoard_escapeHtml(r.id)}">${hdr}<div class="lr-search-group-rows"><div class="lr-search-result lr-search-na"><span class="lr-search-snippet lr-search-indexing-msg">${game.i18n.localize("lore-reference-board.Search.Indexing")}</span></div></div></div>`;
        }

        const groupCollapsed = loreRefBoard_searchCollapsedIds.has(r.id);
        const shown = Math.max(loreRefBoard_searchShown.get(r.id) ?? 0, loreRefBoard_SEARCH_PAGE);
        const left = r.matches.length - shown;
        const moreRow = left > 0
            ? `<div class="lr-search-more" data-group-id="${loreRefBoard_escapeHtml(r.id)}">${game.i18n.format("lore-reference-board.Search.ShowMore", { count: left })}</div>`
            : "";
        const matchRows = r.matches.slice(0, shown).map((m, mi) => {
            const pgLabel = m.location?.page
                ? ` <span class="lr-search-pg">${game.i18n.format("lore-reference-board.Search.PageLabel", { page: m.location.page })}</span>`
                : "";
            return `<div class="lr-search-result" data-ri="${ri}" data-mi="${mi}"><span class="lr-search-snippet">${loreRefBoard_searchSnippetHtml(m.snippet, m.matchStart, m.matchLen)}${pgLabel}</span></div>`;
        }).join("");

        return `<div class="lr-search-group${groupCollapsed ? " lr-search-group--collapsed" : ""}" data-group-id="${loreRefBoard_escapeHtml(r.id)}">${hdr}<div class="lr-search-group-rows">${matchRows}${moreRow}</div></div>`;
    }).join("");
}

// runs cb with the page's text layer and waiting for lrb-pdf-page-rendered if needed
function loreRefBoard_whenPdfPageReady(root, selector, targetPage, cb) {
    const existing = root.querySelector(selector);
    if (existing) { cb(existing); return; }
    let settled = false;
    const finish = (tl) => {
        if (settled) return;
        settled = true;
        document.removeEventListener("lrb-pdf-page-rendered", onRendered);
        if (tl) cb(tl);
        else console.warn("[lore-reference-board] PDF page", targetPage, "never finished rendering; highlight skipped");
    };
    const onRendered = (ev) => {
        if (ev.detail?.page !== targetPage) return;
        finish(root.querySelector(selector));
    };
    document.addEventListener("lrb-pdf-page-rendered", onRendered);
    // safety net to give up after 90 seconds so the listener never leaks
    setTimeout(() => { if (!settled) finish(root.querySelector(selector)); }, 90000);
}

function loreRefBoard_pollForEl(root, selector, callback, maxTries = 25, interval = 150) {
    let tries = 0;
    const poll = () => {
        const el = (root ?? document).querySelector(selector);
        if (el) { callback(el); return; }
        if (tries++ < maxTries) setTimeout(poll, interval);
    };
    setTimeout(poll, 50);
}

async function loreRefBoard_goToSearchResult(result, matchIdx, app) {
    app._places = null;
    const [kind, entityId] = result.id.split("::");
    const match = result.matches[matchIdx] ?? result.matches[0];

    if (kind === "doc") {
        if (result.type === "pdf" && match?.location?.page) {
            app._pdfInitPage = match.location.page;
        }
        app.activeTab = entityId;
        await app.render();
        if (!match) return;
        if (result.type === "pdf") {
            const targetPage = match?.location?.page ?? 1;
            loreRefBoard_pollForEl(document, "#lr-doc-pane .lrb-pdf-scroll", scrollEl => {
                const ph = scrollEl.querySelector(`[data-page="${targetPage}"]`);
                if (ph) ph.scrollIntoView({ behavior: "smooth", block: "start" });
                const tlSel = targetPage > 1
                    ? `#lr-doc-pane .lrb-pdf-text-layer[data-pdf-page="${targetPage}"]`
                    : "#lr-doc-pane .lrb-pdf-text-layer";
                const needle = match?.snippet?.slice(match.matchStart, match.matchStart + match.matchLen)
                    || loreRefBoard_getSearchPanelState().query;
                loreRefBoard_whenPdfPageReady(document, tlSel, targetPage, tl => {
                    setTimeout(() => loreRefBoard_highlightPdfTextLayer(tl, needle), 150);
                });
            }, 60, 300);
        } else if (result.type === "journal" && match.location?.pageIndex != null && match.location.pageIndex > 0) {
            loreRefBoard_pollForEl(document, `#lrt-doc-psel-${entityId}`, sel => {
                sel.value = String(match.location.pageIndex);
                sel.dispatchEvent(new Event("change"));
                setTimeout(() => loreRefBoard_highlightInElement(loreRefBoard_byId("lr-doc-pane"), match), 500);
            });
        } else {
            // docx/txt/md render asynchronously so retry until content exists
            let hlTries = 0;
            const attempt = () => {
                const el = loreRefBoard_byId("lr-doc-pane");
                if (el && loreRefBoard_highlightInElement(el, match)) return;
                if (++hlTries < 15) setTimeout(attempt, 300);
            };
            setTimeout(attempt, 200);
        }
        return;
    }

    if (kind === "ref") {
        const allTabs = await loreRefBoard_loadTabs();
        let refTab = result.parentTabId ? allTabs.find(t => t.id === result.parentTabId) ?? null : null;
        if (!refTab) refTab = allTabs.find(t => t.type === "reference" && (t.cells ?? []).some(c => c.id === entityId)) ?? null;
        if (!refTab) {
            console.warn("[lore-reference-board] ref nav: tab not found for cell", entityId, "parentTabId:", result.parentTabId);
            return;
        }
        app.activeTab = refTab.id;
        await app.render();
        setTimeout(() => loreRefBoard_highlightRefCell(entityId, match), 250);
    }
}

function loreRefBoard_highlightInElement(el, match) {
    if (!el || !match?.snippet) return false;

    el.querySelectorAll("mark.lr-hl").forEach(m => m.replaceWith(document.createTextNode(m.textContent)));

    const q = match.snippet.slice(match.matchStart, match.matchStart + match.matchLen).toLowerCase();
    if (!q) return false;

    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const nodes = [];
    let node;
    while ((node = walker.nextNode())) nodes.push(node);

    let offset = 0;
    const map = nodes.map(n => {
        const start = offset;
        offset += n.textContent.length;
        return { node: n, start, end: offset };
    });
    const flat = nodes.map(n => n.textContent).join("").toLowerCase();

    const targetOcc = match.occurrenceIdx ?? 0;
    let occ = 0;
    let hitStart = -1;
    let searchFrom = 0;
    while (true) {
        const found = flat.indexOf(q, searchFrom);
        if (found === -1) break;
        if (occ === targetOcc) { hitStart = found; break; }
        occ++;
        searchFrom = found + 1;
    }
    if (hitStart === -1) return false;
    const hitEnd = hitStart + q.length;

    let firstMark = null;
    for (const { node: n, start, end } of map) {
        if (end <= hitStart || start >= hitEnd) continue;
        const lo = Math.max(hitStart - start, 0);
        const hi = Math.min(hitEnd - start, n.textContent.length);
        if (lo >= hi) continue;
        const before = n.textContent.slice(0, lo);
        const mid = n.textContent.slice(lo, hi);
        const after = n.textContent.slice(hi);
        const mark = document.createElement("mark");
        mark.className = "lr-hl";
        mark.textContent = mid;
        const frag = document.createDocumentFragment();
        if (before) frag.appendChild(document.createTextNode(before));
        frag.appendChild(mark);
        if (after) frag.appendChild(document.createTextNode(after));
        n.parentNode?.replaceChild(frag, n);
        if (!firstMark) firstMark = mark;
    }
    firstMark?.scrollIntoView({ behavior: "smooth", block: "center" });
    return !!firstMark;
}

function loreRefBoard_highlightRefCell(cellId, match) {
    const cell = loreRefBoard_find(`[data-cell-id="${cellId}"]`);
    if (!cell) return;
    cell.scrollIntoView({ behavior: "smooth", block: "center" });
    cell.classList.add("lr-search-cell-hl");
    setTimeout(() => cell.classList.remove("lr-search-cell-hl"), 2000);
    if (!match?.snippet) return;

    // PDF ref cell, have to wait for scroll container, then navigate
    if (match.location?.page) {
        const targetPage = match.location.page;
        let scTries = 0;
        const waitForScroll = () => {
            const scrollEl = cell.querySelector(".lrb-pdf-scroll");
            if (scrollEl) {
                const ph = scrollEl.querySelector(`[data-page="${targetPage}"]`);
                if (ph) ph.scrollIntoView({ behavior: "smooth", block: "start" });
                const needle = match?.snippet?.slice(match.matchStart, match.matchStart + match.matchLen)
                    || loreRefBoard_getSearchPanelState().query;
                const tlSel = `.lrb-pdf-text-layer[data-pdf-page="${targetPage}"]`;
                loreRefBoard_whenPdfPageReady(cell, tlSel, targetPage, tl => {
                    loreRefBoard_highlightPdfTextLayer(tl, needle);
                });
                return;
            }
            if (++scTries < 60) setTimeout(waitForScroll, 300);
        };
        waitForScroll();
        return;
    }

    const pageIndex = match.location?.pageIndex ?? 0;
    const doHighlight = () => {
        let tries = 0;
        const tryHl = () => {
            const contentEl = cell.querySelector(".lrt-ref-cell-content");
            if (!contentEl || contentEl.querySelector("iframe")) return;
            const text = contentEl.innerText?.trim();
            if (!text && tries++ < 6) { setTimeout(tryHl, 300); return; }
            loreRefBoard_highlightInElement(contentEl, match);
        };
        tryHl();
    };

    if (pageIndex > 0) {
        loreRefBoard_pollForEl(cell, ".lrb-page-nav .lrb-pg-select", sel => {
            const opts = Array.from(sel.options);
            if (opts[pageIndex]) {
                sel.value = opts[pageIndex].value;
                sel.dispatchEvent(new Event("change"));
                setTimeout(doHighlight, 500);
            } else {
                setTimeout(doHighlight, 400);
            }
        });
        return;
    }

    setTimeout(doHighlight, 400);
}

let loreRefBoard_searchResults = [];

function loreRefBoard_getSearchPanelState() {
    const state = { open: false, query: "", panelWidthPct: 0.28 };
    try {
        const raw = localStorage.getItem(loreRefBoard_searchWorldKey(loreRefBoard_SEARCH_STATE_PFX));
        Object.assign(state, raw ? JSON.parse(raw) : {});
    } catch {}
    return Object.assign(state, { results: loreRefBoard_searchResults });
}

function loreRefBoard_patchSearchPanelState(patch) {
    if ("results" in patch) loreRefBoard_searchResults = patch.results ?? [];
    try {
        const { results, ...kept } = Object.assign(loreRefBoard_getSearchPanelState(), patch);
        localStorage.setItem(
            loreRefBoard_searchWorldKey(loreRefBoard_SEARCH_STATE_PFX),
            JSON.stringify(kept)
        );
    } catch {}
}

function loreRefBoard_setupSearchPanel(app, root) {
    if (!app._loreRefBoard_filesChecked) {
        app._loreRefBoard_filesChecked = true;
        loreRefBoard_fileChecks.clear();
    }
    const panel = root.querySelector("#lr-search-panel");
    const divider = root.querySelector("#lr-search-divider");
    const input = root.querySelector("#lr-search-input");
    const toggleBtn = root.querySelector("#lr-search-toggle");
    const closeBtn = root.querySelector("#lr-search-close");
    if (!panel || !divider || !input) return;

    const state = loreRefBoard_getSearchPanelState();

    const applyPanelWidth = (pct) => {
        const maxW = Math.floor(root.offsetWidth * loreRefBoard_SEARCH_MAX_PCT);
        const w = Math.max(loreRefBoard_SEARCH_MIN_W, Math.min(Math.floor(root.offsetWidth * pct), maxW));
        panel.style.width = `${w}px`;
    };

    const openPanel = () => {
        root.classList.add("lr-search-open");
        applyPanelWidth(loreRefBoard_getSearchPanelState().panelWidthPct);
        toggleBtn?.classList.add("active");
        loreRefBoard_patchSearchPanelState({ open: true });
        setTimeout(() => input.focus(), 60);
    };

    const closePanel = () => {
        root.classList.remove("lr-search-open");
        panel.style.width = "";
        toggleBtn?.classList.remove("active");
        loreRefBoard_patchSearchPanelState({ open: false });
    };

    if (state.open) {
        root.classList.add("lr-search-open");
        toggleBtn?.classList.add("active");
        applyPanelWidth(state.panelWidthPct);
    }

    if (state.query) {
        input.value = state.query;
        const q = state.query;
        if (q.trim().length >= 2) {
            const fresh = loreRefBoard_runSearch(q);
            const picked = (fresh.length ? fresh : state.results ?? [])[state.activeRi ?? -1];
            if (picked && (state.activeMi ?? 0) >= loreRefBoard_SEARCH_PAGE) loreRefBoard_searchShown.set(picked.id, state.activeMi + 1);
            if (fresh.length) {
                loreRefBoard_renderSearchResults(fresh, q, panel);
            } else if (state.results?.length) {
                loreRefBoard_renderSearchResults(state.results, q, panel);
            }
            if (state.resultsScrollTop || state.activeRi != null) {
                loreRefBoard_viewOf(panel).requestAnimationFrame(() => {
                    const resultsEl = panel.querySelector("#lr-search-results");
                    if (!resultsEl) return;
                    if (state.resultsScrollTop) resultsEl.scrollTop = state.resultsScrollTop;
                    if (state.activeRi != null) {
                        resultsEl.querySelector(`[data-ri="${state.activeRi}"][data-mi="${state.activeMi ?? 0}"]`)?.classList.add("active");
                    }
                });
            }
        }
    }

    const resultsList = panel.querySelector("#lr-search-results");
    resultsList?.addEventListener("scroll", () => {
        if (resultsList.isConnected) loreRefBoard_patchSearchPanelState({ resultsScrollTop: resultsList.scrollTop });
    }, { passive: true });

    toggleBtn?.addEventListener("click", () => {
        root.classList.contains("lr-search-open") ? closePanel() : openPanel();
    });

    closeBtn?.addEventListener("click", () => {
        loreRefBoard_searchCollapsedIds.clear();
        loreRefBoard_searchShown.clear();
        loreRefBoard_patchSearchPanelState({ query: "", results: [] });
        input.value = "";
        const resultsEl = panel.querySelector("#lr-search-results");
        if (resultsEl) resultsEl.innerHTML = "";
        const colBar = panel.querySelector("#lr-search-collapse-bar");
        if (colBar) colBar.style.display = "none";
        closePanel();
    });

    input.addEventListener("input", () => {
        const q = input.value;
        loreRefBoard_searchCollapsedIds.clear();
        loreRefBoard_searchShown.clear();
        loreRefBoard_patchSearchPanelState({ query: q });
        clearTimeout(loreRefBoard_searchDebounceTimer);
        loreRefBoard_searchDebounceTimer = setTimeout(() => {
            const results = loreRefBoard_runSearch(q);
            loreRefBoard_patchSearchPanelState({ results });
            loreRefBoard_renderSearchResults(results, q, panel);
        }, loreRefBoard_SEARCH_DEBOUNCE_MS);
    });

    input.addEventListener("keydown", e => { if (e.key === "Escape") closePanel(); });

    panel.addEventListener("click", async e => {
        const el = e.target.closest(".lr-search-result[data-ri]");
        if (!el) return;
        const ri = parseInt(el.dataset.ri, 10);
        const mi = parseInt(el.dataset.mi ?? "0", 10);
        const results = loreRefBoard_runSearch(input.value);
        if (!results[ri]) return;
        panel.querySelectorAll(".lr-search-result").forEach(r => r.classList.remove("active"));
        el.classList.add("active");
        const resultsEl = panel.querySelector("#lr-search-results");
        loreRefBoard_patchSearchPanelState({ resultsScrollTop: resultsEl?.scrollTop ?? 0, activeRi: ri, activeMi: mi });
        await loreRefBoard_goToSearchResult(results[ri], mi, app);
    });

    panel.addEventListener("click", e => {
        const more = e.target.closest(".lr-search-more[data-group-id]");
        if (!more) return;
        const id = more.dataset.groupId;
        loreRefBoard_searchShown.set(id, Math.max(loreRefBoard_searchShown.get(id) ?? 0, loreRefBoard_SEARCH_PAGE) + loreRefBoard_SEARCH_PAGE);
        const resultsEl = panel.querySelector("#lr-search-results");
        const top = resultsEl?.scrollTop ?? 0;
        loreRefBoard_renderSearchResults(loreRefBoard_runSearch(input.value), input.value, panel);
        if (resultsEl) resultsEl.scrollTop = top;
    });

    // Group collapse toggle
    panel.addEventListener("click", e => {
        const lbl = e.target.closest(".lr-search-group-label[data-group-id]");
        if (!lbl) return;
        if (e.target.closest(".lr-search-result")) return;
        const groupId = lbl.dataset.groupId;
        const groupEl = panel.querySelector(`.lr-search-group[data-group-id="${CSS.escape(groupId)}"]`);
        if (!groupEl) return;
        const isCollapsed = groupEl.classList.toggle("lr-search-group--collapsed");
        const chevron = lbl.querySelector(".lr-search-chevron");
        if (chevron) chevron.classList.toggle("lr-search-chevron--up", isCollapsed);
        if (isCollapsed) loreRefBoard_searchCollapsedIds.add(groupId);
        else loreRefBoard_searchCollapsedIds.delete(groupId);
    }, true);

    panel.querySelector("#lr-search-collapse-all")?.addEventListener("click", () => {
        panel.querySelectorAll(".lr-search-group[data-group-id]").forEach(g => {
            g.classList.add("lr-search-group--collapsed");
            g.querySelector(".lr-search-chevron")?.classList.add("lr-search-chevron--up");
            loreRefBoard_searchCollapsedIds.add(g.dataset.groupId);
        });
    });

    panel.querySelector("#lr-search-expand-all")?.addEventListener("click", () => {
        panel.querySelectorAll(".lr-search-group[data-group-id]").forEach(g => {
            g.classList.remove("lr-search-group--collapsed");
            g.querySelector(".lr-search-chevron")?.classList.remove("lr-search-chevron--up");
            loreRefBoard_searchCollapsedIds.delete(g.dataset.groupId);
        });
    });

    let dragStartX = 0, dragStartW = 0;
    const page = root.ownerDocument;

    const onDragMove = e => {
        if (!loreRefBoard_searchIsDragging) return;
        const delta = dragStartX - e.clientX;
        const maxW = Math.floor(root.offsetWidth * loreRefBoard_SEARCH_MAX_PCT);
        panel.style.width = `${Math.max(loreRefBoard_SEARCH_MIN_W, Math.min(dragStartW + delta, maxW))}px`;
    };

    const endDrag = () => {
        loreRefBoard_searchIsDragging = false;
        root.querySelectorAll("iframe").forEach(f => { f.style.pointerEvents = ""; });
        page.body.style.userSelect = "";
        page.body.style.cursor = "";
    };

    const onDragUp = () => {
        if (!loreRefBoard_searchIsDragging) return;
        endDrag();
        loreRefBoard_patchSearchPanelState({ panelWidthPct: panel.offsetWidth / root.offsetWidth });
    };

    divider.addEventListener("mousedown", e => {
        if (e.button !== 0) return;
        loreRefBoard_searchIsDragging = true;
        dragStartX = e.clientX;
        dragStartW = panel.offsetWidth;
        root.querySelectorAll("iframe").forEach(f => { f.style.pointerEvents = "none"; });
        page.body.style.userSelect = "none";
        page.body.style.cursor = "col-resize";
        e.preventDefault();
    });

    page.addEventListener("mousemove", onDragMove);
    page.addEventListener("mouseup", onDragUp);
    const resizeObs = new (loreRefBoard_viewOf(root).ResizeObserver)(() => {
        if (!root.classList.contains("lr-search-open")) return;
        const maxW = Math.floor(root.offsetWidth * loreRefBoard_SEARCH_MAX_PCT);
        if (panel.offsetWidth > maxW) panel.style.width = `${maxW}px`;
    });
    resizeObs.observe(root);
    app.onTeardown(() => {
        if (loreRefBoard_searchIsDragging) endDrag();
        page.removeEventListener("mousemove", onDragMove);
        page.removeEventListener("mouseup", onDragUp);
        resizeObs.disconnect();
    }, app._renderGen);

    Promise.all([loreRefBoard_loadTabs(), loreRefBoard_searchCacheReady()]).then(([tabs]) => {
        const activeTab = tabs.find(t => t.id === app.activeTab) ?? null;

        // Remove memIndex entries for tabs/cells that no longer exist
        const validIds = new Set();
        for (const tab of tabs) {
            validIds.add(`doc::${tab.id}`);
            if (tab.type === "reference") {
                for (const c of (tab.cells ?? [])) validIds.add(`ref::${c.id}`);
            }
        }
        for (const key of new Set([...loreRefBoard_memIndex.keys(), ...loreRefBoard_storedIndex.keys()])) {
            if (!validIds.has(key)) loreRefBoard_dropCachedIndex(key);
        }

        // Full index for the active doc tab
        if (activeTab?.type === "document") {
            loreRefBoard_indexDocTab(activeTab).catch(err =>
                console.warn("[lore-reference-board] indexDocTab failed:", err)
            );
        }

        for (const tab of tabs) {
            if (tab.id === activeTab?.id) continue;
            if (tab.type !== "document") continue;
            if (!tab.docType || tab.docType === "url" || tab.docType === "image") continue;
            loreRefBoard_indexDocTab(tab).catch(() => {});
        }

        for (const tab of tabs) {
            if (tab.type !== "reference") continue;
            for (const c of (tab.cells ?? [])) {
                const cellName = c.name || (c.filePath ?? "").split("/").pop() || "Cell";
                loreRefBoard_indexRefCell(c, cellName, tab.id).catch(() => {});
            }
        }

        // Refresh search once after all synchronous cache loads complete
        loreRefBoard_maybeRefreshSearch();
    }).catch(err => console.warn("[lore-reference-board] setupSearchPanel loadTabs failed:", err));
}

export { loreRefBoard_clearSearchCache, loreRefBoard_forceIndexAll, loreRefBoard_setupSearchPanel };
