import { loreRefBoard_boardApply, loreRefBoard_boardChangeOk, loreRefBoard_boardDiff } from "./board-merge.js";
import { loreRefBoard_DEFAULT_RELATIONSHIP_TYPES, loreRefBoard_DEFAULT_STANDING_TIERS, loreRefBoard_MODULE_SCOPE } from "./module-init.js";

const _loreRefBoard_SHARED = new Set(["tabs", "pins", "image-lore", "imageJournals", "factionBoardData", "threadsData", "castData", "castLinks",
    "relationshipTypes", "factionStandingTiers", "switchboardMaps", "switchboardPins", "switchboardImages", "imageActors"]);
const _loreRefBoard_SAVE_GRACE = 30000;
const _loreRefBoard_channel = () => `module.${loreRefBoard_MODULE_SCOPE}`;
const _loreRefBoard_shared = new Map();
const _loreRefBoard_heard = new Map();
let _loreRefBoard_changes = 0;
let _loreRefBoard_stalled = false;
let _loreRefBoard_writerId = null;
let _loreRefBoard_writerSince = null;
let _loreRefBoard_asking = null;

function _loreRefBoard_keyState(key) {
    let state = _loreRefBoard_shared.get(key);
    if (!state) _loreRefBoard_shared.set(key, state = { known: null, ops: [], shown: null, turns: 0, landed: 0, last: null, writing: null });
    return state;
}

function _loreRefBoard_getSetting(key, fallback) {
    const shown = _loreRefBoard_shared.get(key)?.shown;
    if (shown) return shown.value;
    try { return game.settings.get(loreRefBoard_MODULE_SCOPE, key) ?? fallback; }
    catch { return fallback; }
}

// callers mutate loaded values so compare against saved JSON
function _loreRefBoard_known(key) {
    const state = _loreRefBoard_keyState(key);
    if (state.known === null) {
        try { state.known = JSON.stringify(game.settings.get(loreRefBoard_MODULE_SCOPE, key) ?? null); }
        catch { return "null"; }
    }
    return state.known;
}

const _loreRefBoard_pinsMap = value => (Array.isArray(value) ? { ...value } : value);

function _loreRefBoard_applyChange(key, value, change) {
    const out = loreRefBoard_boardApply(key === "pins" ? _loreRefBoard_pinsMap(value) : value, change) ?? null;
    if (key === "threadsData" && change?.keys && out) {
        for (const tabId of Object.keys(change.keys)) if (out[tabId]) out[tabId] = loreRefBoard_rehomeThreads(out[tabId]);
    }
    return out;
}

function _loreRefBoard_reshow(key) {
    const state = _loreRefBoard_keyState(key);
    if (!state.ops.length) { state.shown = null; return; }
    let value;
    try { value = JSON.parse(JSON.stringify(game.settings.get(loreRefBoard_MODULE_SCOPE, key) ?? null)); }
    catch { value = null; }
    for (const op of state.ops) value = _loreRefBoard_applyChange(key, value, op.change);
    state.shown = { value, json: JSON.stringify(value) };
}

function _loreRefBoard_onStored(setting, userId) {
    const id = String(setting?.key ?? ""), prefix = `${loreRefBoard_MODULE_SCOPE}.`;
    const key = id.startsWith(prefix) ? id.slice(prefix.length) : "";
    if (!_loreRefBoard_SHARED.has(key)) return;
    const state = _loreRefBoard_keyState(key);
    state.known = JSON.stringify(setting.value ?? null);
    if (state.ops.length) _loreRefBoard_reshow(key);
    if (userId && userId !== game.user.id && _loreRefBoard_asking === null && _loreRefBoard_writerId === game.user.id) _loreRefBoard_announce();
}

// a setting's first save fires createSetting instead of updateSetting
Hooks.on("createSetting", (setting, _options, userId) => _loreRefBoard_onStored(setting, userId));
Hooks.on("updateSetting", (setting, _changes, _options, userId) => _loreRefBoard_onStored(setting, userId));

const _loreRefBoard_canSave = user => !!user && user.active && user.isGM && user.can("SETTINGS_MODIFY");

// browsers' clocks differ. The server's is shared
const _loreRefBoard_clock = () => game.time?.serverTime ?? Date.now();

function _loreRefBoard_writer() {
    const kept = game.users?.get?.(_loreRefBoard_writerId);
    if (_loreRefBoard_canSave(kept)) return kept;
    if (_loreRefBoard_asking !== null) return undefined;
    const able = (game.users?.filter?.(_loreRefBoard_canSave) ?? []).sort((a, b) => (a.id > b.id ? 1 : -1));
    _loreRefBoard_writerId = able[0]?.id ?? null;
    _loreRefBoard_writerSince = able[0] === game.user ? _loreRefBoard_clock() : null;
    return able[0] ?? null;
}

function _loreRefBoard_setWriter(id, since = null) {
    clearTimeout(_loreRefBoard_asking);
    _loreRefBoard_asking = null;
    if (id !== null) {
        _loreRefBoard_writerId = id;
        _loreRefBoard_writerSince = since;
    }
    for (const key of _loreRefBoard_shared.keys()) _loreRefBoard_ask(key, true);
}

function _loreRefBoard_announce(to) {
    game.socket?.emit(_loreRefBoard_channel(), { t: "writer", id: game.user.id, since: _loreRefBoard_writerSince, ...(to ? { to } : {}) });
}

function _loreRefBoard_takeOn() {
    _loreRefBoard_setWriter(game.user.id, _loreRefBoard_clock());
    _loreRefBoard_announce();
}

function _loreRefBoard_claimed(id, since) {
    if (!_loreRefBoard_canSave(game.users.get(id))) return;
    const mine = _loreRefBoard_asking === null ? _loreRefBoard_writer() : null;
    if (mine?.id === id) {
        _loreRefBoard_writerSince ??= since;
        return;
    }
    const here = _loreRefBoard_writerSince ?? Infinity, there = since ?? Infinity;
    if (mine === game.user && (here < there || (here === there && mine.id < id))) return _loreRefBoard_announce();
    _loreRefBoard_setWriter(id, since);
}

function _loreRefBoard_change(key, change, shown = null, here = false) {
    const state = _loreRefBoard_keyState(key);
    _loreRefBoard_known(key);
    let next = shown;
    if (!next) {
        let now = null;
        if (state.shown) now = JSON.parse(state.shown.json);
        else { try { now = JSON.parse(JSON.stringify(game.settings.get(loreRefBoard_MODULE_SCOPE, key) ?? null)); } catch { now = null; } }
        const value = _loreRefBoard_applyChange(key, now, change);
        next = { value, json: JSON.stringify(value) };
    }
    const op = { id: `${game.user?.id ?? ""}.${Date.now().toString(36)}.${++_loreRefBoard_changes}`, key, change, to: null };
    op.landing = new Promise((resolve, reject) => { op.resolve = resolve; op.reject = reject; });
    op.landing.catch(() => {});
    state.ops.push(op);
    state.shown = next;
    const writer = here ? null : _loreRefBoard_writer();
    if (writer && writer !== game.user) _loreRefBoard_ask(key);
    else if (writer !== undefined) _loreRefBoard_write(op);
    return op;
}

function _loreRefBoard_ask(key, again = false) {
    const state = _loreRefBoard_keyState(key), writer = _loreRefBoard_writer();
    const waiting = state.ops.filter(op => !op.answered && ((again && op.to !== null) || !op.sent));
    if (!waiting.length || writer === undefined) return;
    if (!writer || writer === game.user) {
        _loreRefBoard_write(waiting.at(-1));
        return;
    }
    for (const op of waiting) {
        op.to = writer.id;
        op.sent = true;
        game.socket.emit(_loreRefBoard_channel(), { t: "save", id: op.id, key, change: op.change, to: writer.id });
    }
}

async function _loreRefBoard_write(op) {
    const { key } = op, state = _loreRefBoard_keyState(key);
    for (const earlier of state.ops.slice(0, state.ops.indexOf(op) + 1)) { earlier.to = null; earlier.sent = true; }
    const json = state.shown.json, turn = ++state.turns, before = state.writing;
    state.last = { json, turn };
    const run = (async () => {
        // two first saves at once make the setting twice
        if (before && !game.settings.storage.get("world").getSetting(`${loreRefBoard_MODULE_SCOPE}.${key}`)) {
            await Promise.race([before.catch(() => {}), new Promise(resolve => setTimeout(resolve, _loreRefBoard_SAVE_GRACE))]);
        }
        // Foundry skips a save that matches the stored value
        await game.settings.set(loreRefBoard_MODULE_SCOPE, key, JSON.parse(json), { diff: false });
    })();
    state.writing = run;
    run.catch(() => {}).then(() => { if (state.writing === run) state.writing = null; });
    try { await run; }
    catch (err) {
        state.ops = state.ops.filter(other => other !== op);
        _loreRefBoard_reshow(key);
        op.reject(err);
        return;
    }
    _loreRefBoard_stalled = false;
    state.known = json;
    const done = state.ops.splice(0, state.ops.indexOf(op) + 1);
    if (turn > state.landed) state.landed = turn;
    else _loreRefBoard_change(key, { set: JSON.parse(state.last.json) }, null, true).landing.catch(err => console.error("[lore-reference-board] saving again after a late save failed:", err));
    _loreRefBoard_reshow(key);
    for (const landed of done) landed.resolve();
}

function _loreRefBoard_answered(data) {
    for (const [key, state] of _loreRefBoard_shared) {
        const op = state.ops.find(waiting => waiting.id === data.id && !waiting.answered);
        if (!op) continue;
        if (data.error) {
            state.ops = state.ops.filter(other => other !== op);
            _loreRefBoard_reshow(key);
            op.reject(new Error(data.error));
            return;
        }
        _loreRefBoard_stalled = false;
        op.answered = true;
        const at = state.ops.indexOf(op), undone = state.ops.slice(at + 1).filter(later => later.answered);
        state.ops = state.ops.filter(other => !undone.includes(other));
        while (state.ops[0]?.answered) state.ops.shift();
        _loreRefBoard_reshow(key);
        for (const later of undone) _loreRefBoard_change(key, later.change).landing.catch(err => console.error("[lore-reference-board] saving again after a late save failed:", err));
        op.resolve();
        return;
    }
}

function _loreRefBoard_onMessage(data, senderId) {
    if (!data) return;
    const sender = game.users.get(senderId);
    if (data.t === "who") {
        if (_loreRefBoard_asking === null && _loreRefBoard_writer() === game.user) _loreRefBoard_announce(senderId);
        return;
    }
    // socket payloads can name a different GM than the sender
    if (data.t === "writer") {
        if (sender?.isGM && data.id === senderId && (data.to === undefined || data.to === game.user.id)) _loreRefBoard_claimed(data.id, Number.isFinite(data.since) ? data.since : null);
        return;
    }
    if (data.to !== game.user.id) return;
    if (data.t === "saved") return _loreRefBoard_answered(data);
    if (data.t !== "save" || typeof data.id !== "string") return;
    const answer = error => game.socket.emit(_loreRefBoard_channel(), { t: "saved", id: data.id, to: senderId, ...(error ? { error } : {}) });
    if (!sender?.can("SETTINGS_MODIFY") || !_loreRefBoard_SHARED.has(data.key) || !loreRefBoard_boardChangeOk(data.change)) return answer("refused");
    let landing = _loreRefBoard_heard.get(data.id);
    if (!landing) {
        try { landing = _loreRefBoard_change(data.key, data.change ?? null, null, true).landing; }
        catch (err) { return answer(String(err?.message ?? err)); }
        // the same change can be resent after a lost response
        _loreRefBoard_heard.set(data.id, landing);
        landing.catch(() => _loreRefBoard_heard.delete(data.id));
        if (_loreRefBoard_heard.size > 400) _loreRefBoard_heard.delete(_loreRefBoard_heard.keys().next().value);
    }
    landing.then(() => answer(), err => answer(String(err?.message ?? err)));
}

Hooks.once("ready", () => {
    for (const key of _loreRefBoard_SHARED) _loreRefBoard_known(key);
    game.socket?.on(_loreRefBoard_channel(), _loreRefBoard_onMessage);
    const able = _loreRefBoard_canSave(game.user);
    const unanswered = () => (able ? _loreRefBoard_takeOn() : _loreRefBoard_setWriter(null));
    if (!game.users.some(user => user !== game.user && _loreRefBoard_canSave(user))) {
        if (able) _loreRefBoard_setWriter(game.user.id, _loreRefBoard_clock());
        return;
    }
    _loreRefBoard_asking = setTimeout(unanswered, 1500);
    game.socket.emit(_loreRefBoard_channel(), { t: "who" });
});

Hooks.on("userConnected", (_user, connected) => {
    if (_loreRefBoard_asking !== null && !game.users.some(user => user !== game.user && _loreRefBoard_canSave(user))) {
        if (_loreRefBoard_canSave(game.user)) _loreRefBoard_takeOn();
        else _loreRefBoard_setWriter(null);
    }
    const was = _loreRefBoard_writerId;
    const writer = _loreRefBoard_writer();
    if (writer === game.user && (connected || was !== writer.id)) _loreRefBoard_announce();
    for (const [key, state] of _loreRefBoard_shared) if (state.ops.some(op => !op.answered && op.to !== null && op.to !== writer?.id)) _loreRefBoard_ask(key, true);
});

// lost connections can leave saves waiting without a response
function _loreRefBoard_landed(op) {
    let timer;
    const grace = new Promise(resolve => {
        timer = setTimeout(() => {
            if (!_loreRefBoard_stalled) ui.notifications.warn(game.i18n.localize("lore-reference-board.Notify.StillSaving"));
            _loreRefBoard_stalled = true;
            if (op.to !== null) _loreRefBoard_ask(op.key, true);
            resolve();
        }, _loreRefBoard_SAVE_GRACE);
    });
    return Promise.race([op.landing, grace]).finally(() => clearTimeout(timer));
}

async function _loreRefBoard_save(key, value) {
    const state = _loreRefBoard_keyState(key), json = JSON.stringify(value) ?? "null";
    const change = loreRefBoard_boardDiff(JSON.parse(state.shown?.json ?? _loreRefBoard_known(key)), JSON.parse(json)) ?? null;
    await _loreRefBoard_landed(_loreRefBoard_change(key, change, { value, json }));
}

async function loreRefBoard_loadTabs() {
    const tabs = _loreRefBoard_getSetting("tabs", []);
    return Array.isArray(tabs) ? tabs : [];
}

const _loreRefBoard_ordered = value => JSON.stringify(value ?? null, (_key, v) => (v && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v));

function loreRefBoard_sameData(a, b) {
    return _loreRefBoard_ordered(a) === _loreRefBoard_ordered(b);
}

function loreRefBoard_tabSeen(tab) {
    return _loreRefBoard_ordered(tab ? { ...tab, pinned: !!tab.pinned, type: tab.type || "image" } : null);
}

function loreRefBoard_stripSeen(tabs) {
    return JSON.stringify(tabs.map(t => [t.id, t.name, !!t.pinned, t.type || "image"]));
}

// old imports can have duplicate cell ids used by search
async function loreRefBoard_repairDuplicateCellIds() {
    if (game.user !== game.users.activeGM) return 0;
    const tabs = await loreRefBoard_loadTabs();
    const seen = new Set();
    let fixed = 0;
    const next = tabs.map(tab => {
        if (tab?.type !== "reference" || !Array.isArray(tab.cells)) return tab;
        const cells = tab.cells.map(cell => {
            if (!cell?.id) return cell;
            if (!seen.has(cell.id)) { seen.add(cell.id); return cell; }
            let id = foundry.utils.randomID();
            while (seen.has(id)) id = foundry.utils.randomID();
            seen.add(id);
            fixed++;
            return { ...cell, id };
        });
        return { ...tab, cells };
    });
    if (fixed) await loreRefBoard_saveTabs(next);
    return fixed;
}

async function loreRefBoard_saveTabs(tabs) {
    await _loreRefBoard_save("tabs", Array.isArray(tabs) ? tabs : []);
    return true;
}

let _loreRefBoard_pinsWriteCache = null;
let _loreRefBoard_pinsSeen = null;
let _loreRefBoard_pinsDebounceId = null;
const _loreRefBoard_pinsPending = new Map();
const _loreRefBoard_pinsBase = new Map();
let _loreRefBoard_pinsWriting = Promise.resolve();

function _loreRefBoard_pinsChange(tabId, pins) {
    return loreRefBoard_boardDiff(_loreRefBoard_pinsBase.get(tabId), pins === null ? undefined : JSON.parse(JSON.stringify(pins)));
}

// Ensure the cache is populated from the settings store.
function _loreRefBoard_initPinsCache() {
    if (_loreRefBoard_pinsWriteCache !== null) return;
    const json = JSON.stringify(_loreRefBoard_getSetting("pins", {}) ?? {});
    const read = () => { const map = JSON.parse(json); return (map && typeof map === "object") ? _loreRefBoard_pinsMap(map) : {}; };
    _loreRefBoard_pinsWriteCache = read();
    _loreRefBoard_pinsSeen = read();
    for (const [tabId, pins] of _loreRefBoard_pinsPending) {
        const now = loreRefBoard_boardApply(_loreRefBoard_pinsWriteCache[tabId], _loreRefBoard_pinsChange(tabId, pins));
        if (now === undefined) delete _loreRefBoard_pinsWriteCache[tabId];
        else _loreRefBoard_pinsWriteCache[tabId] = now;
    }
}

function _loreRefBoard_pendPins(tabId, pins) {
    if (!_loreRefBoard_pinsPending.has(tabId)) _loreRefBoard_pinsBase.set(tabId, _loreRefBoard_pinsSeen[tabId]);
    _loreRefBoard_pinsPending.set(tabId, pins);
}

function _loreRefBoard_writePins() {
    _loreRefBoard_pinsDebounceId = null;
    const run = _loreRefBoard_pinsWriting.catch(() => {}).then(async () => {
        if (!_loreRefBoard_pinsPending.size) return;
        const taken = new Map(_loreRefBoard_pinsPending), bases = new Map(_loreRefBoard_pinsBase);
        const keys = {};
        for (const [tabId, pins] of taken) {
            const change = _loreRefBoard_pinsChange(tabId, pins);
            if (change) keys[tabId] = change;
        }
        _loreRefBoard_pinsPending.clear();
        _loreRefBoard_pinsBase.clear();
        const op = _loreRefBoard_change("pins", Object.keys(keys).length ? { keys } : null);
        _loreRefBoard_initPinsCache();
        for (const [tabId, pins] of taken) {
            if (pins === null) delete _loreRefBoard_pinsSeen[tabId];
            else _loreRefBoard_pinsSeen[tabId] = JSON.parse(JSON.stringify(pins));
        }
        try {
            await _loreRefBoard_landed(op);
        } catch (err) {
            for (const [tabId, pins] of taken) {
                if (!_loreRefBoard_pinsPending.has(tabId)) _loreRefBoard_pinsPending.set(tabId, pins);
                _loreRefBoard_pinsBase.set(tabId, bases.get(tabId));
                if (_loreRefBoard_pinsSeen) { if (bases.get(tabId) === undefined) delete _loreRefBoard_pinsSeen[tabId]; else _loreRefBoard_pinsSeen[tabId] = bases.get(tabId); }
            }
            throw err;
        }
    });
    _loreRefBoard_pinsWriting = run;
    return run;
}

function _loreRefBoard_queuePinsWrite() {
    if (_loreRefBoard_pinsDebounceId !== null) clearTimeout(_loreRefBoard_pinsDebounceId);
    _loreRefBoard_pinsDebounceId = setTimeout(() => {
        _loreRefBoard_writePins().catch(err => console.error("[lore-reference-board] saving pins failed:", err));
    }, 300);
}

async function _loreRefBoard_flushPins() {
    if (_loreRefBoard_pinsDebounceId !== null) clearTimeout(_loreRefBoard_pinsDebounceId);
    await _loreRefBoard_writePins();
}

function _loreRefBoard_invalidatePinsCache() {
    _loreRefBoard_pinsWriteCache = null;
    _loreRefBoard_pinsSeen = null;
}

async function loreRefBoard_loadPinsForTab(tabId) {
    _loreRefBoard_initPinsCache();
    return Array.isArray(_loreRefBoard_pinsWriteCache[tabId]) ? _loreRefBoard_pinsWriteCache[tabId] : [];
}

async function loreRefBoard_savePinsForTab(tabId, pinsForTab) {
    _loreRefBoard_initPinsCache();
    const pins = Array.isArray(pinsForTab) ? pinsForTab : [];
    _loreRefBoard_pendPins(tabId, pins);
    _loreRefBoard_pinsWriteCache[tabId] = pins;
    _loreRefBoard_queuePinsWrite();
    return true;
}

async function loreRefBoard_deletePinsForTab(tabId) {
    _loreRefBoard_initPinsCache();
    _loreRefBoard_pendPins(tabId, null);
    delete _loreRefBoard_pinsWriteCache[tabId];
    _loreRefBoard_queuePinsWrite();
}

// Pin write on import restore drops the read cache so the next read reflects the new store.
async function loreRefBoard_setPinsMap(map) {
    if (_loreRefBoard_pinsDebounceId !== null) { clearTimeout(_loreRefBoard_pinsDebounceId); _loreRefBoard_pinsDebounceId = null; }
    _loreRefBoard_pinsPending.clear();
    _loreRefBoard_pinsBase.clear();
    await _loreRefBoard_pinsWriting.catch(() => {});
    _loreRefBoard_pinsPending.clear();
    _loreRefBoard_pinsBase.clear();
    await _loreRefBoard_save("pins", (map && typeof map === "object") ? map : {});
    _loreRefBoard_invalidatePinsCache();
}

// Image Storage Helpers
async function loreRefBoard_loadImageLore() {
    const lore = _loreRefBoard_getSetting("image-lore", {});
    return (lore && typeof lore === "object") ? lore : {};
}

async function loreRefBoard_saveLoreForImage(src, journalId) {
    const lore = await loreRefBoard_loadImageLore();
    await _loreRefBoard_save("image-lore", { ...lore, [src]: journalId });
}

async function loreRefBoard_clearLoreForImage(src) {
    const lore = await loreRefBoard_loadImageLore();
    const updated = { ...lore };
    delete updated[src];
    await _loreRefBoard_save("image-lore", updated);
}

async function loreRefBoard_clearLoreForImages(srcArray) {
    if (!srcArray?.length) return;
    const lore = await loreRefBoard_loadImageLore();
    const updated = { ...lore };
    let changed = false;
    for (const src of srcArray) {
        if (src in updated) { delete updated[src]; changed = true; }
    }
    if (changed) await _loreRefBoard_save("image-lore", updated);
}

// Whole-blob image-lore write during import restore.
async function loreRefBoard_setImageLoreMap(map) {
    await _loreRefBoard_save("image-lore", (map && typeof map === "object") ? map : {});
}

function loreRefBoard_collectPinImages(pin) {
    return (pin?.gallery?.folders ?? []).flatMap(f => f.images ?? []);
}

// Image Journal
function loreRefBoard_getImageJournalMap() {
    const data = _loreRefBoard_getSetting("imageJournals", {});
    return (data && typeof data === "object") ? data : {};
}

async function loreRefBoard_setImageJournalMap(map) {
    await _loreRefBoard_save("imageJournals", (map && typeof map === "object") ? map : {});
}

async function loreRefBoard_saveImageJournalLink(pinId, src, journalId) {
    const map = loreRefBoard_getImageJournalMap();
    const pinMap = map[pinId] ?? {};
    await _loreRefBoard_save("imageJournals", {
        ...map,
        [pinId]: { ...pinMap, [src]: journalId },
    });
}

async function loreRefBoard_clearImageJournalLink(pinId, src) {
    const map = loreRefBoard_getImageJournalMap();
    if (!map[pinId]?.[src]) return;
    const pinMap = { ...map[pinId] };
    delete pinMap[src];
    const updated = { ...map };
    if (Object.keys(pinMap).length === 0) delete updated[pinId];
    else updated[pinId] = pinMap;
    await _loreRefBoard_save("imageJournals", updated);
}

async function loreRefBoard_clearAllImageJournalLinksForPin(pinId) {
    const map = loreRefBoard_getImageJournalMap();
    if (!map[pinId]) return;
    const updated = { ...map };
    delete updated[pinId];
    await _loreRefBoard_save("imageJournals", updated);
}

// collection of cast card data
async function loreRefBoard_loadCastDataMap() {
    const data = _loreRefBoard_getSetting("castData", {});
    return (data && typeof data === "object") ? data : {};
}

async function loreRefBoard_setCastDataMap(map) {
    await _loreRefBoard_save("castData", (map && typeof map === "object") ? map : {});
}

async function loreRefBoard_saveCastEntry(castId, entry) {
    const map = await loreRefBoard_loadCastDataMap();
    await _loreRefBoard_save("castData", { ...map, [castId]: entry });
}

async function loreRefBoard_deleteCastEntry(castId) {
    const map = await loreRefBoard_loadCastDataMap();
    if (castId in map) {
        const updated = { ...map };
        delete updated[castId];
        await _loreRefBoard_save("castData", updated);
    }
    const links = loreRefBoard_getCastLinksMap();
    let changed = false;
    const kept = {};
    for (const [pinId, images] of Object.entries(links)) {
        const left = Object.fromEntries(Object.entries(images ?? {}).filter(([, link]) => link?.castId !== castId));
        if (Object.keys(left).length !== Object.keys(images ?? {}).length) changed = true;
        if (Object.keys(left).length) kept[pinId] = left;
    }
    if (changed) await _loreRefBoard_save("castLinks", kept);
}

// cast card toggle
function loreRefBoard_getCastLinksMap() {
    const data = _loreRefBoard_getSetting("castLinks", {});
    return (data && typeof data === "object") ? data : {};
}

async function loreRefBoard_setCastLinksMap(map) {
    await _loreRefBoard_save("castLinks", (map && typeof map === "object") ? map : {});
}

function loreRefBoard_getCastLinkForImage(pinId, src) {
    const map = loreRefBoard_getCastLinksMap();
    return map[pinId]?.[src] ?? null;
}

async function loreRefBoard_setCastLinkForImage(pinId, src, castId, active) {
    const map = loreRefBoard_getCastLinksMap();
    const pinMap = map[pinId] ?? {};
    await _loreRefBoard_save("castLinks", {
        ...map,
        [pinId]: { ...pinMap, [src]: { castId, active } },
    });
}

async function loreRefBoard_clearCastLinksForPin(pinId) {
    const map = loreRefBoard_getCastLinksMap();
    if (!map[pinId]) return;
    const updated = { ...map };
    delete updated[pinId];
    await _loreRefBoard_save("castLinks", updated);
}

async function loreRefBoard_clearCastLinkForImage(pinId, src) {
    const map = loreRefBoard_getCastLinksMap();
    if (!map[pinId]?.[src]) return;
    const pinMap = { ...map[pinId] };
    delete pinMap[src];
    const updated = { ...map };
    if (Object.keys(pinMap).length === 0) delete updated[pinId];
    else updated[pinId] = pinMap;
    await _loreRefBoard_save("castLinks", updated);
}

// Client scopred Cast Directory collapsed group
function loreRefBoard_getCastDirectoryCollapsed() {
    const map = _loreRefBoard_getSetting("castDirectoryCollapsed", {});
    return (map && typeof map === "object") ? map : {};
}

async function loreRefBoard_setCastDirectoryCollapsed(map) {
    await game.settings.set(loreRefBoard_MODULE_SCOPE, "castDirectoryCollapsed", (map && typeof map === "object") ? map : {});
    return true;
}

// Faction Board Data
function _loreRefBoard_emptyFactionData() {
    return { circles: [], relationships: [] };
}

async function loreRefBoard_loadFactionDataForTab(tabId) {
    const data = _loreRefBoard_getSetting("factionBoardData", {})?.[tabId];
    if (!data || typeof data !== "object") return _loreRefBoard_emptyFactionData();
    return {
        circles: Array.isArray(data.circles) ? data.circles : [],
        relationships: Array.isArray(data.relationships) ? data.relationships : [],
    };
}

async function _loreRefBoard_writeTabEntry(key, tabId, value) {
    const stored = _loreRefBoard_getSetting(key, {});
    const map = (stored && typeof stored === "object") ? { ...stored } : {};
    if (value === null) delete map[tabId];
    else map[tabId] = value;
    await _loreRefBoard_save(key, map);
}

async function loreRefBoard_saveFactionDataForTab(tabId, data) {
    await _loreRefBoard_writeTabEntry("factionBoardData", tabId, {
        circles: Array.isArray(data?.circles) ? data.circles : [],
        relationships: Array.isArray(data?.relationships) ? data.relationships : [],
    });
    return true;
}

async function loreRefBoard_deleteFactionDataForTab(tabId) {
    await _loreRefBoard_writeTabEntry("factionBoardData", tabId, null);
}

// Whole-blob faction-data write on imported restore
async function loreRefBoard_setFactionDataMap(map) {
    await _loreRefBoard_save("factionBoardData", (map && typeof map === "object") ? map : {});
}

// Threads tab data
async function loreRefBoard_loadThreadsForTab(tabId) {
    const data = _loreRefBoard_getSetting("threadsData", {})?.[tabId];
    return {
        groups: Array.isArray(data?.groups) ? data.groups : [],
        rows: Array.isArray(data?.rows) ? data.rows : [],
    };
}

function loreRefBoard_rehomeThreads(data) {
    const groups = Array.isArray(data?.groups) ? data.groups : [];
    const rows = Array.isArray(data?.rows) ? data.rows : [];
    const live = new Set(groups.map(g => g?.id));
    const lost = rows.filter(r => r?.groupId && !live.has(r.groupId)).sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
    if (!lost.length) return { groups, rows };
    let next = Math.max(-1, ...groups.map(g => g.sort ?? 0), ...rows.filter(r => !r?.groupId).map(r => r.sort ?? 0)) + 1;
    const moved = new Map(lost.map(r => [r, { ...r, groupId: null, sort: next++ }]));
    return { groups, rows: rows.map(r => moved.get(r) ?? r) };
}

function loreRefBoard_mergeThreads(base, local, current) {
    const list = value => Array.isArray(value) ? value : [];
    const merge = (was, mine, now) => {
        if (now.some(entry => typeof entry?.id !== "string")) return mine;
        const before = new Map(was.map(entry => [entry.id, JSON.stringify(entry)]));
        const ours = new Map(mine.map(entry => [entry.id, entry]));
        const out = new Map(now.map(entry => [entry.id, entry]));
        for (const id of before.keys()) if (!ours.has(id)) out.delete(id);
        for (const [id, entry] of ours) {
            if (before.get(id) === JSON.stringify(entry)) continue;
            if (before.has(id) && !out.has(id)) continue;
            out.set(id, entry);
        }
        return [...out.values()];
    };
    if (!base || !current) return loreRefBoard_rehomeThreads({ groups: list(local?.groups), rows: list(local?.rows) });
    return loreRefBoard_rehomeThreads({
        groups: merge(list(base.groups), list(local?.groups), list(current.groups)),
        rows: merge(list(base.rows), list(local?.rows), list(current.rows)),
    });
}

async function loreRefBoard_saveThreadsForTab(tabId, data, base = null) {
    const current = _loreRefBoard_getSetting("threadsData", {})?.[tabId] ?? null;
    if (!base || !current) {
        await _loreRefBoard_writeTabEntry("threadsData", tabId, loreRefBoard_mergeThreads(base, data, current));
        return true;
    }
    const change = loreRefBoard_boardDiff(JSON.parse(JSON.stringify(base)), JSON.parse(JSON.stringify(data)));
    await _loreRefBoard_landed(_loreRefBoard_change("threadsData", change ? { keys: { [tabId]: change } } : null));
    return true;
}

async function loreRefBoard_deleteThreadsDataForTab(tabId) {
    await _loreRefBoard_writeTabEntry("threadsData", tabId, null);
}

// Whole-blob threads-data write
async function loreRefBoard_setThreadsDataMap(map) {
    await _loreRefBoard_save("threadsData", (map && typeof map === "object") ? map : {});
}

// Relationship Types
async function loreRefBoard_loadRelationshipTypes() {
    const types = _loreRefBoard_getSetting("relationshipTypes", loreRefBoard_DEFAULT_RELATIONSHIP_TYPES);
    return Array.isArray(types) ? types : [];
}

async function loreRefBoard_saveRelationshipTypes(types) {
    await _loreRefBoard_save("relationshipTypes", Array.isArray(types) ? types : []);
    return true;
}

// Faction Standing Tiers
function loreRefBoard_getFactionStandingTiers() {
    const tiers = _loreRefBoard_getSetting("factionStandingTiers", loreRefBoard_DEFAULT_STANDING_TIERS);
    return Array.isArray(tiers) && tiers.length ? tiers : loreRefBoard_DEFAULT_STANDING_TIERS;
}

async function loreRefBoard_saveFactionStandingTiers(tiers) {
    await _loreRefBoard_save("factionStandingTiers", Array.isArray(tiers) ? tiers : []);
    return true;
}

// Faction Standing Panel collapse state, client-scoped per tab id
function loreRefBoard_getFactionStandingCollapsed() {
    const map = _loreRefBoard_getSetting("factionStandingCollapsed", {});
    return (map && typeof map === "object") ? map : {};
}

async function loreRefBoard_setFactionStandingCollapsed(map) {
    await game.settings.set(loreRefBoard_MODULE_SCOPE, "factionStandingCollapsed", (map && typeof map === "object") ? map : {});
    return true;
}

function loreRefBoard_getFactionLineNames() {
    return _loreRefBoard_getSetting("factionLineNames", true) !== false;
}

async function loreRefBoard_setFactionLineNames(shown) {
    await game.settings.set(loreRefBoard_MODULE_SCOPE, "factionLineNames", !!shown);
}

async function loreRefBoard_removeFactionStandingCollapsed(tabId) {
    const map = loreRefBoard_getFactionStandingCollapsed();
    if (!(tabId in map)) return;
    const updated = { ...map };
    delete updated[tabId];
    await game.settings.set(loreRefBoard_MODULE_SCOPE, "factionStandingCollapsed", updated);
}

const loreRefBoard_SWITCHBOARD_TYPES = ["Macro", "RollTable", "Playlist", "PlaylistSound", "Scene"];
const _loreRefBoard_SB_KEYS = { map: "switchboardMaps", pin: "switchboardPins", image: "switchboardImages" };
const _loreRefBoard_IMAGE_LINK_KEYS = ["imageJournals", "castLinks", "switchboardImages", "imageActors"];

function _loreRefBoard_readMap(key) {
    const data = _loreRefBoard_getSetting(key, {});
    return (data && typeof data === "object" && !Array.isArray(data)) ? data : {};
}

function loreRefBoard_normalizeButtons(list) {
    if (!Array.isArray(list)) return [];
    const ids = new Set();
    const out = [];
    list.forEach((b, i) => {
        if (!b || typeof b !== "object" || typeof b.uuid !== "string" || !b.uuid) return;
        if (!loreRefBoard_SWITCHBOARD_TYPES.includes(b.type)) return;
        let id = (typeof b.id === "string" && /^[\w-]{1,64}$/.test(b.id)) ? b.id : `b${i}`;
        while (ids.has(id)) id += "x";
        ids.add(id);
        const pack = b.uuid.startsWith("Compendium.") && typeof b.pack === "string" ? b.pack.slice(0, 200) : "";
        out.push({
            id,
            uuid: b.uuid,
            type: b.type,
            name: typeof b.name === "string" ? b.name : "",
            label: typeof b.label === "string" ? b.label : "",
            ask: b.ask === true,
            ...(pack ? { pack } : {}),
        });
    });
    return out;
}

function _loreRefBoard_scopeEntry(map, scope) {
    if (scope.kind === "image") return map[scope.pinId]?.[scope.src];
    return map[scope.kind === "map" ? scope.tabId : scope.pinId];
}

function loreRefBoard_getButtons(scope) {
    const key = _loreRefBoard_SB_KEYS[scope?.kind];
    if (!key) return [];
    return loreRefBoard_normalizeButtons(_loreRefBoard_scopeEntry(_loreRefBoard_readMap(key), scope));
}

async function loreRefBoard_saveButtons(scope, list) {
    const key = _loreRefBoard_SB_KEYS[scope?.kind];
    if (!key) return;
    const buttons = loreRefBoard_normalizeButtons(list);
    const map = { ..._loreRefBoard_readMap(key) };
    if (scope.kind === "image") {
        const pinMap = { ...(map[scope.pinId] ?? {}) };
        if (buttons.length) pinMap[scope.src] = buttons;
        else delete pinMap[scope.src];
        if (Object.keys(pinMap).length) map[scope.pinId] = pinMap;
        else delete map[scope.pinId];
    } else {
        const id = scope.kind === "map" ? scope.tabId : scope.pinId;
        if (buttons.length) map[id] = buttons;
        else delete map[id];
    }
    await _loreRefBoard_save(key, map);
}

function loreRefBoard_getImageActor(pinId, src) {
    const link = _loreRefBoard_readMap("imageActors")[pinId]?.[src];
    const uuid = typeof link === "string" ? link : link?.uuid;
    return (typeof uuid === "string" && uuid) ? uuid : null;
}

async function loreRefBoard_setImageActor(pinId, src, actor) {
    const map = { ..._loreRefBoard_readMap("imageActors") };
    const pinMap = { ...(map[pinId] ?? {}) };
    if (actor?.uuid) pinMap[src] = { uuid: actor.uuid, name: typeof actor.name === "string" ? actor.name : "" };
    else delete pinMap[src];
    if (Object.keys(pinMap).length) map[pinId] = pinMap;
    else delete map[pinId];
    await _loreRefBoard_save("imageActors", map);
}

async function _loreRefBoard_dropEntries(key, ids) {
    const map = _loreRefBoard_readMap(key);
    const gone = ids.filter(id => id in map);
    if (!gone.length) return;
    const next = { ...map };
    for (const id of gone) delete next[id];
    await _loreRefBoard_save(key, next);
}

async function loreRefBoard_clearPinSwitchboards(pinIds) {
    for (const key of ["switchboardPins", "switchboardImages", "imageActors"]) await _loreRefBoard_dropEntries(key, pinIds);
}

async function loreRefBoard_clearImagesData(pinId, srcs) {
    if (!srcs.length) return;
    for (const key of _loreRefBoard_IMAGE_LINK_KEYS) {
        const map = _loreRefBoard_readMap(key);
        const pinMap = map[pinId];
        if (!pinMap || typeof pinMap !== "object" || !srcs.some(src => src in pinMap)) continue;
        const left = { ...pinMap };
        for (const src of srcs) delete left[src];
        const next = { ...map };
        if (Object.keys(left).length) next[pinId] = left;
        else delete next[pinId];
        await _loreRefBoard_save(key, next);
    }
}

function loreRefBoard_pruneImageLinks(d) {
    const images = new Map();
    const pins = (d?.pins && typeof d.pins === "object") ? d.pins : {};
    for (const pin of Object.values(pins).flat()) {
        if (!pin?.id) continue;
        const srcs = images.get(pin.id) ?? new Set();
        for (const src of loreRefBoard_collectPinImages(pin)) srcs.add(src);
        images.set(pin.id, srcs);
    }
    const changed = [];
    for (const key of _loreRefBoard_IMAGE_LINK_KEYS) {
        const map = d[key];
        if (!map || typeof map !== "object") continue;
        let pruned = false;
        for (const [pinId, bySrc] of Object.entries(map)) {
            const kept = images.get(pinId);
            if (!kept || !bySrc || typeof bySrc !== "object") continue;
            const gone = Object.keys(bySrc).filter(src => !kept.has(src));
            if (!gone.length) continue;
            for (const src of gone) delete bySrc[src];
            if (!Object.keys(bySrc).length) delete map[pinId];
            pruned = true;
        }
        if (pruned) changed.push(key);
    }
    return changed;
}

async function loreRefBoard_tidyImageLinks() {
    if (game.user !== game.users.activeGM) return [];
    const changed = [];
    for (const key of _loreRefBoard_IMAGE_LINK_KEYS) {
        _loreRefBoard_initPinsCache();
        const d = { pins: _loreRefBoard_pinsWriteCache, [key]: foundry.utils.deepClone(_loreRefBoard_readMap(key)) };
        if (!loreRefBoard_pruneImageLinks(d).length) continue;
        await _loreRefBoard_save(key, d[key]);
        changed.push(key);
    }
    return changed;
}

async function loreRefBoard_deleteMapSwitchboard(tabId) {
    await _loreRefBoard_dropEntries("switchboardMaps", [tabId]);
    const open = _loreRefBoard_readMap("switchboardOpen");
    if (!(tabId in open)) return;
    const next = { ...open };
    delete next[tabId];
    await game.settings.set(loreRefBoard_MODULE_SCOPE, "switchboardOpen", next);
}

async function loreRefBoard_copyPinsData(pairs) {
    for (const key of ["switchboardPins", ..._loreRefBoard_IMAGE_LINK_KEYS]) {
        const map = _loreRefBoard_readMap(key);
        const next = { ...map };
        let changed = false;
        for (const [from, to] of pairs) {
            if (!(from in map)) continue;
            next[to] = foundry.utils.deepClone(map[from]);
            changed = true;
        }
        if (changed) await _loreRefBoard_save(key, next);
    }
}

async function loreRefBoard_setSwitchboardData(data) {
    for (const key of ["switchboardMaps", "switchboardPins", "switchboardImages", "imageActors"]) {
        const value = data?.[key];
        await _loreRefBoard_save(key, (value && typeof value === "object" && !Array.isArray(value)) ? value : {});
    }
}

function loreRefBoard_isMapSwitchboardOpen(tabId) {
    return _loreRefBoard_readMap("switchboardOpen")[tabId] === true;
}

async function loreRefBoard_setMapSwitchboardOpen(tabId, open) {
    const next = { ..._loreRefBoard_readMap("switchboardOpen") };
    if (open) next[tabId] = true;
    else delete next[tabId];
    await game.settings.set(loreRefBoard_MODULE_SCOPE, "switchboardOpen", next);
}

async function loreRefBoard_clearPinsData(pins) {
    const list = (Array.isArray(pins) ? pins : [pins]).filter(p => p?.id);
    if (!list.length) return;
    const images = list.flatMap(p => loreRefBoard_collectPinImages(p));
    if (images.length) await loreRefBoard_clearLoreForImages(images);
    for (const p of list) {
        await loreRefBoard_clearAllImageJournalLinksForPin(p.id);
        await loreRefBoard_clearCastLinksForPin(p.id);
    }
    await loreRefBoard_clearPinSwitchboards(list.map(p => p.id));
}

async function loreRefBoard_clearAllPinsForTab(tabId) {
    const pins = await loreRefBoard_loadPinsForTab(tabId);
    if (pins.length) await loreRefBoard_clearPinsData(pins);
    await loreRefBoard_deletePinsForTab(tabId);
}

// Clears every satellite store a tab owns and removes the tab.
async function loreRefBoard_deleteTab(tabId) {
    const tabs = await loreRefBoard_loadTabs();
    const tab = tabs.find(t => t.id === tabId);
    if (!tab) return tabs;
    await loreRefBoard_clearAllPinsForTab(tabId);
    await loreRefBoard_deleteMapSwitchboard(tabId);
    if (tab.type === "faction") {
        await loreRefBoard_deleteFactionDataForTab(tabId);
        await loreRefBoard_removeFactionStandingCollapsed(tabId);
    }
    if (tab.type === "threads") {
        await loreRefBoard_deleteThreadsDataForTab(tabId);
    }
    const remaining = (await loreRefBoard_loadTabs()).filter(t => t.id !== tabId);
    await loreRefBoard_saveTabs(remaining);
    return remaining;
}

export { loreRefBoard_sameData, loreRefBoard_setSwitchboardData, loreRefBoard_SWITCHBOARD_TYPES, loreRefBoard_clearImagesData, loreRefBoard_clearPinSwitchboards, loreRefBoard_clearPinsData, loreRefBoard_copyPinsData, loreRefBoard_pruneImageLinks, loreRefBoard_tidyImageLinks, loreRefBoard_deleteMapSwitchboard, loreRefBoard_getButtons, loreRefBoard_getImageActor, loreRefBoard_isMapSwitchboardOpen, loreRefBoard_normalizeButtons, loreRefBoard_saveButtons, loreRefBoard_setMapSwitchboardOpen, loreRefBoard_setImageActor, loreRefBoard_tabSeen, loreRefBoard_stripSeen, loreRefBoard_repairDuplicateCellIds, loreRefBoard_mergeThreads, loreRefBoard_rehomeThreads, _loreRefBoard_flushPins, _loreRefBoard_getSetting, _loreRefBoard_invalidatePinsCache, loreRefBoard_clearAllImageJournalLinksForPin, loreRefBoard_clearAllPinsForTab, loreRefBoard_clearCastLinkForImage, loreRefBoard_clearCastLinksForPin, loreRefBoard_clearImageJournalLink, loreRefBoard_clearLoreForImage, loreRefBoard_clearLoreForImages, loreRefBoard_collectPinImages, loreRefBoard_deleteCastEntry, loreRefBoard_deleteFactionDataForTab, loreRefBoard_deletePinsForTab, loreRefBoard_deleteTab, loreRefBoard_deleteThreadsDataForTab, loreRefBoard_getCastDirectoryCollapsed, loreRefBoard_getCastLinkForImage, loreRefBoard_getCastLinksMap, loreRefBoard_getFactionLineNames, loreRefBoard_getFactionStandingCollapsed, loreRefBoard_getFactionStandingTiers, loreRefBoard_getImageJournalMap, loreRefBoard_loadCastDataMap, loreRefBoard_loadFactionDataForTab, loreRefBoard_loadPinsForTab, loreRefBoard_loadRelationshipTypes, loreRefBoard_loadTabs, loreRefBoard_loadThreadsForTab, loreRefBoard_removeFactionStandingCollapsed, loreRefBoard_saveCastEntry, loreRefBoard_saveFactionDataForTab, loreRefBoard_saveFactionStandingTiers, loreRefBoard_saveImageJournalLink, loreRefBoard_saveLoreForImage, loreRefBoard_savePinsForTab, loreRefBoard_saveThreadsForTab, loreRefBoard_setCastDataMap, loreRefBoard_setCastDirectoryCollapsed, loreRefBoard_setCastLinkForImage, loreRefBoard_setCastLinksMap, loreRefBoard_setFactionDataMap, loreRefBoard_setFactionLineNames, loreRefBoard_setImageJournalMap, loreRefBoard_setImageLoreMap, loreRefBoard_setPinsMap, loreRefBoard_setThreadsDataMap, loreRefBoard_saveRelationshipTypes, loreRefBoard_saveTabs, loreRefBoard_setFactionStandingCollapsed };
