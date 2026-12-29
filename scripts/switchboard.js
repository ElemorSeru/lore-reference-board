import { loreRefBoard_Dialog, loreRefBoard_allDocuments, loreRefBoard_createMacroDialog, loreRefBoard_dialogRoot, loreRefBoard_getSceneThumb, loreRefBoard_pullUsers } from "./compat.js";
import { loreRefBoard_MODULE_SCOPE } from "./module-init.js";
import { loreRefBoard_SWITCHBOARD_TYPES, loreRefBoard_getButtons, loreRefBoard_getCastLinkForImage, loreRefBoard_getImageActor, loreRefBoard_loadCastDataMap, loreRefBoard_loadPinsForTab, loreRefBoard_loadTabs, loreRefBoard_saveButtons } from "./storage.js";
import { loreRefBoard_sbCanCopy, loreRefBoard_sbFindCopy, loreRefBoard_sbInPack, loreRefBoard_sbMakeCopy, loreRefBoard_sbNeedsCopy, loreRefBoard_sbPackDoc, loreRefBoard_sbPackLabel, loreRefBoard_sbPackRef, loreRefBoard_sbPackTarget, loreRefBoard_sbRetireCopy } from "./switchboard-packs.js";
import { loreRefBoard_decodeName, loreRefBoard_escapeHtml } from "./utils.js";

const loreRefBoard_SB_LOOK = {
    Macro: { icon: "fa-code", color: "#c870c8" },
    RollTable: { icon: "fa-table-list", color: "#d0a840" },
    Playlist: { icon: "fa-music", color: "#50c8c8" },
    PlaylistSound: { icon: "fa-file-audio", color: "#50c8c8" },
    Scene: { icon: "fa-map", color: "#5090d0" },
};

const _loreRefBoard_sbL = key => game.i18n.localize(`lore-reference-board.Switchboard.${key}`);
const _loreRefBoard_sbF = (key, data) => game.i18n.format(`lore-reference-board.Switchboard.${key}`, data);
const _loreRefBoard_sbEsc = loreRefBoard_escapeHtml;

function loreRefBoard_sbKey(scope) {
    return [scope.kind, scope.tabId ?? "", scope.pinId ?? "", scope.src ?? ""].map(encodeURIComponent).join("|");
}

// a compendium link gets a stand in so check packLink before using it as a document
function loreRefBoard_sbResolve(button) {
    if (!button?.uuid) return null;
    if (loreRefBoard_sbInPack(button.uuid)) return loreRefBoard_sbPackTarget(button);
    let doc = null;
    try { doc = fromUuidSync(button.uuid) ?? null; } catch { doc = null; }
    return doc?.documentName === button.type && !doc.pack ? doc : null;
}

function loreRefBoard_sbTypeLabel(type) {
    return _loreRefBoard_sbL(`Type.${type}`);
}

function loreRefBoard_sbName(button, doc = loreRefBoard_sbResolve(button)) {
    return button.label || doc?.name || button.name || loreRefBoard_sbTypeLabel(button.type);
}

function loreRefBoard_sbImage(button, doc) {
    if (!doc) return null;
    if (button.type === "Scene") return loreRefBoard_getSceneThumb(doc) || null;
    if (button.type === "Macro" || button.type === "RollTable") return doc.img || null;
    return null;
}

function loreRefBoard_sbState(button, doc) {
    if (!doc) return "missing";
    if ((button.type === "Playlist" || button.type === "PlaylistSound") && doc.playing) return "playing";
    if (button.type === "Scene" && doc.active) return "active";
    return button.ask ? "ask" : "idle";
}

function loreRefBoard_sbShortState(button, doc) {
    const state = loreRefBoard_sbState(button, doc);
    if (state === "missing") return _loreRefBoard_sbL("State.Missing");
    if (state === "playing") return _loreRefBoard_sbL("State.Playing");
    if (state === "active") return _loreRefBoard_sbL("State.Active");
    if (state === "ask") return _loreRefBoard_sbL("State.Asks");
    if (doc.away) return _loreRefBoard_sbL("State.Away");
    return loreRefBoard_sbTypeLabel(button.type);
}

function loreRefBoard_sbTooltip(button, doc) {
    const name = loreRefBoard_sbName(button, doc);
    const state = loreRefBoard_sbState(button, doc);
    if (state === "missing") return `${name}\n${_loreRefBoard_sbL("Tip.Missing")}`;
    const type = loreRefBoard_sbTypeLabel(button.type);
    let line = button.ask ? _loreRefBoard_sbF("State.TypeAsks", { type }) : type;
    if (state === "playing") line = _loreRefBoard_sbF("State.TypePlaying", { type });
    if (state === "active") line = _loreRefBoard_sbL(button.ask ? "State.ActiveAsks" : "State.Active");
    let action = { Macro: "Tip.Run", RollTable: "Tip.Roll", Playlist: "Tip.Play", PlaylistSound: "Tip.Play", Scene: "Tip.View" }[button.type];
    if (state === "playing") action = "Tip.Stop";
    if (button.type === "Scene" && button.ask) action = "Tip.Choose";
    let from = "";
    if (doc.packLink) from = `\n${doc.away ? _loreRefBoard_sbL("Tip.Away") : _loreRefBoard_sbF("Tip.Pack", { pack: loreRefBoard_sbPackLabel(button) })}`;
    return `${name}\n${line}${from}\n${_loreRefBoard_sbL(action)}`;
}

async function loreRefBoard_imageName(pinId, src) {
    const link = pinId ? loreRefBoard_getCastLinkForImage(pinId, src) : null;
    if (link?.active) {
        const entry = (await loreRefBoard_loadCastDataMap())[link.castId];
        if (entry?.name) return entry.name;
    }
    return loreRefBoard_decodeName(String(src).split("/").pop()).replace(/\.[^.]+$/, "");
}

async function loreRefBoard_sbDescribe(scope) {
    const tab = (await loreRefBoard_loadTabs()).find(t => t.id === scope.tabId) ?? null;
    const map = tab?.name ?? "";
    if (scope.kind === "map") return { where: map, map, pin: "", tab };
    const pinData = (await loreRefBoard_loadPinsForTab(scope.tabId)).find(p => p.id === scope.pinId) ?? null;
    const pin = pinData?.title || pinData?.gallery?.name || "";
    if (scope.kind === "pin") return { where: pin || _loreRefBoard_sbL("UntitledPin"), map, pin, pinData, tab };
    const name = await loreRefBoard_imageName(scope.pinId, scope.src);
    return { where: name, map, pin, pinData, name, tab };
}

function loreRefBoard_sbImageActor(pinId, src) {
    const uuid = loreRefBoard_getImageActor(pinId, src);
    if (!uuid || uuid.startsWith("Compendium.")) return null;
    let actor = null;
    try { actor = fromUuidSync(uuid) ?? null; } catch { actor = null; }
    return actor?.documentName === "Actor" ? actor : null;
}

async function loreRefBoard_sbMacroData(scope) {
    const info = await loreRefBoard_sbDescribe(scope);
    const image = scope.kind === "image";
    return {
        map: info.map || null,
        pin: scope.kind === "map" ? null : (info.pin || null),
        image: image ? scope.src : null,
        name: image ? info.name : null,
        actor: image ? loreRefBoard_sbImageActor(scope.pinId, scope.src) : null,
    };
}

const _loreRefBoard_sbViews = new Set();
let _loreRefBoard_sbQueued = false;

function loreRefBoard_sbAddView(view) {
    _loreRefBoard_sbViews.add(view);
    return view;
}

function loreRefBoard_sbRemoveView(view) {
    _loreRefBoard_sbViews.delete(view);
}

function loreRefBoard_sbChanged() {
    if (_loreRefBoard_sbQueued) return;
    _loreRefBoard_sbQueued = true;
    setTimeout(() => {
        _loreRefBoard_sbQueued = false;
        for (const view of [..._loreRefBoard_sbViews]) {
            if (!view.alive()) {
                _loreRefBoard_sbViews.delete(view);
                continue;
            }
            Promise.resolve().then(() => view.render()).catch(err => console.error("[lore-reference-board] switchboard redraw failed", err));
        }
    }, 30);
}

Hooks.once("init", () => {
    const keys = new Set(["switchboardMaps", "switchboardPins", "switchboardImages", "imageActors", "pins", "tabs", "castLinks", "castData"].map(k => `${loreRefBoard_MODULE_SCOPE}.${k}`));
    keys.add("core.compendiumConfiguration");
    const onSetting = setting => { if (keys.has(setting?.key)) loreRefBoard_sbChanged(); };
    Hooks.on("createSetting", onSetting);
    Hooks.on("updateSetting", onSetting);
    for (const type of ["Macro", "RollTable", "Playlist", "PlaylistSound", "Scene"]) {
        for (const action of ["create", "update", "delete"]) Hooks.on(`${action}${type}`, () => loreRefBoard_sbChanged());
    }
    Hooks.on("updateActor", (_actor, changes) => { if ("name" in changes || "img" in changes) loreRefBoard_sbChanged(); });
    Hooks.on("deleteActor", () => loreRefBoard_sbChanged());
    // a compendium created or deleted redraws its directory
    Hooks.on("renderCompendiumDirectory", () => loreRefBoard_sbChanged());
});

function _loreRefBoard_sbNodes(scope, id) {
    const sel = `[data-sb-key="${CSS.escape(loreRefBoard_sbKey(scope))}"][data-sb-id="${CSS.escape(id)}"]`;
    return loreRefBoard_allDocuments().flatMap(doc => [...doc.querySelectorAll(sel)]);
}

function loreRefBoard_sbFlash(scope, id, cls) {
    for (const node of _loreRefBoard_sbNodes(scope, id)) {
        node.classList.remove("is-done", "is-failed");
        void node.offsetWidth;
        node.classList.add(cls);
        setTimeout(() => node.classList.remove(cls), cls === "is-failed" ? 1200 : 700);
    }
}

const _loreRefBoard_sbRunning = new Set();

function loreRefBoard_sbIsRunning(scope, id) {
    return _loreRefBoard_sbRunning.has(`${loreRefBoard_sbKey(scope)}#${id}`);
}

function _loreRefBoard_sbSetRunning(scope, id, on) {
    const key = `${loreRefBoard_sbKey(scope)}#${id}`;
    if (on) _loreRefBoard_sbRunning.add(key);
    else _loreRefBoard_sbRunning.delete(key);
    for (const node of _loreRefBoard_sbNodes(scope, id)) loreRefBoard_sbShowRunning(node, on);
}

function loreRefBoard_sbShowRunning(node, on) {
    node.classList.toggle("is-running", on);
    const host = node.querySelector(".lrt-sb-thumb") ?? node;
    host.querySelectorAll(".lrt-sb-spin").forEach(s => s.remove());
    if (!on) return;
    const spin = node.ownerDocument.createElement("i");
    spin.className = "fas fa-spinner fa-spin lrt-sb-spin";
    host.append(spin);
}

async function _loreRefBoard_sbAsk(kind, name, { notes = [], asks = true, title = null } = {}) {
    const lines = asks ? [...notes, _loreRefBoard_sbL("Ask.Body")] : notes;
    const result = await loreRefBoard_Dialog.wait({
        window: { title: title ?? _loreRefBoard_sbF(`Ask.${kind}Title`, { name }) },
        classes: ["lore-rb-dialog", "lrt-sb-dialog"],
        position: { width: 400 },
        content: lines.map(line => `<p>${_loreRefBoard_sbEsc(line)}</p>`).join(""),
        buttons: [
            { action: "ok", label: _loreRefBoard_sbL(`${notes.length ? "Copy" : "Ask"}.${kind}`), default: true, callback: () => "ok" },
            { action: "cancel", label: game.i18n.localize("lore-reference-board.Common.Cancel") },
        ],
        rejectClose: false,
    });
    return result === "ok";
}

function _loreRefBoard_sbPlayersOnline() {
    return game.users.filter(u => u.active && !u.isSelf && !u.isGM);
}

async function loreRefBoard_sbSceneChoice(scene, name, notes = []) {
    const active = !!scene.active;
    const others = _loreRefBoard_sbPlayersOnline().length;
    let body = _loreRefBoard_sbL("Scene.BodyAlone");
    if (active) body = _loreRefBoard_sbL(others ? "Scene.BodyActive" : "Scene.BodyActiveAlone");
    else if (others === 1) body = _loreRefBoard_sbL("Scene.BodyOne");
    else if (others > 1) body = _loreRefBoard_sbF("Scene.BodyMany", { count: others });
    const off = { pull: others ? null : _loreRefBoard_sbL("Scene.NobodyOnline"), activate: active ? _loreRefBoard_sbL("Scene.AlreadyActive") : null };
    const tips = { view: _loreRefBoard_sbL("Scene.ViewTip"), pull: _loreRefBoard_sbL("Scene.PullTip"), activate: _loreRefBoard_sbL("Scene.ActivateTip") };
    const result = await loreRefBoard_Dialog.wait({
        window: { title: _loreRefBoard_sbF("Scene.Title", { name }) },
        classes: ["lore-rb-dialog", "lrt-sb-dialog", "lrt-sb-scene-dialog"],
        position: { width: 540 },
        content: [...notes, body].map(line => `<p>${_loreRefBoard_sbEsc(line)}</p>`).join(""),
        buttons: [
            { action: "view", icon: "fas fa-eye", label: _loreRefBoard_sbL("Scene.View"), default: true, callback: () => "view" },
            { action: "pull", icon: "fas fa-diamond-turn-right", label: _loreRefBoard_sbL("Scene.Pull"), callback: () => "pull" },
            { action: "activate", icon: "fas fa-bullseye", label: _loreRefBoard_sbL("Scene.Activate"), callback: () => "activate" },
            { action: "cancel", label: game.i18n.localize("lore-reference-board.Common.Cancel"), callback: () => "cancel" },
        ],
        rejectClose: false,
        render: (_event, arg) => {
            const root = loreRefBoard_dialogRoot(arg);
            for (const action of ["view", "pull", "activate"]) {
                const btn = root?.querySelector(`button[data-action="${action}"]`);
                if (!btn) continue;
                btn.title = off[action] ?? tips[action];
                if (off[action]) btn.disabled = true;
            }
        },
    });
    return ["view", "pull", "activate"].includes(result) ? result : null;
}

async function _loreRefBoard_sbTry(scope, button, name, failKey, work) {
    try {
        await work();
        return true;
    } catch (err) {
        console.error(`[lore-reference-board] switchboard button "${name}" failed:`, err);
        loreRefBoard_sbFlash(scope, button.id, "is-failed");
        ui.notifications.error(_loreRefBoard_sbF(failKey, { name: _loreRefBoard_sbEsc(name) }));
        return false;
    }
}

function _loreRefBoard_sbSayMissing(scope, button, name) {
    loreRefBoard_sbFlash(scope, button.id, "is-failed");
    ui.notifications.warn(_loreRefBoard_sbF("Missing", { name: _loreRefBoard_sbEsc(name) }));
    return false;
}

function _loreRefBoard_sbStillThere(scope, button, name) {
    return !!loreRefBoard_sbResolve(button) || _loreRefBoard_sbSayMissing(scope, button, name);
}

async function _loreRefBoard_sbRun(scope, button, doc, name, decided = null) {
    const asked = async kind => !!decided || !button.ask || ((await _loreRefBoard_sbAsk(kind, name)) && _loreRefBoard_sbStillThere(scope, button, name));
    if (button.type === "Macro") {
        if (!(await asked("Run"))) return false;
        _loreRefBoard_sbSetRunning(scope, button.id, true);
        try {
            const data = await loreRefBoard_sbMacroData(scope);
            return await _loreRefBoard_sbTry(scope, button, name, "MacroFailed", () => doc.execute({ switchboard: data }));
        } finally {
            _loreRefBoard_sbSetRunning(scope, button.id, false);
        }
    }
    if (button.type === "RollTable") {
        if (!(await asked("Roll"))) return false;
        return _loreRefBoard_sbTry(scope, button, name, "TableFailed", () => doc.draw());
    }
    if (button.type === "Playlist" || button.type === "PlaylistSound") {
        const stop = !!doc.playing;
        if (!(await asked(stop ? "Stop" : "Play"))) return false;
        return _loreRefBoard_sbTry(scope, button, name, "PlaylistFailed", () => {
            if (button.type === "Playlist") return stop ? doc.stopAll() : doc.playAll();
            return stop ? doc.parent.stopSound(doc) : doc.parent.playSound(doc);
        });
    }
    const how = decided ?? (button.ask ? await loreRefBoard_sbSceneChoice(doc, name) : "view");
    if (!how || (!decided && button.ask && !_loreRefBoard_sbStillThere(scope, button, name))) return false;
    return _loreRefBoard_sbTry(scope, button, name, "SceneFailed", async () => {
        if (how === "activate") return doc.activate();
        if (how === "pull") await loreRefBoard_pullUsers(doc, _loreRefBoard_sbPlayersOnline());
        if (!doc.isView) await doc.view();
    });
}

async function _loreRefBoard_sbLoading(scope, button, work) {
    _loreRefBoard_sbSetRunning(scope, button.id, true);
    try {
        return await work();
    } finally {
        _loreRefBoard_sbSetRunning(scope, button.id, false);
    }
}

function _loreRefBoard_sbCopyNote(button, source) {
    if (button.type === "Scene") return _loreRefBoard_sbL("Copy.Scene");
    if (button.type === "Playlist") return _loreRefBoard_sbL("Copy.Playlist");
    if (button.type === "PlaylistSound") return _loreRefBoard_sbF("Copy.PlaylistSound", { playlist: source.name });
    return _loreRefBoard_sbL(source.replacement ? "Copy.Table" : "Copy.TableOnce");
}

async function _loreRefBoard_sbAskCopy(button, source, name, stale) {
    if (stale) {
        const again = { name, playlist: stale.name };
        const ok = await _loreRefBoard_sbAsk("Play", name, { notes: [_loreRefBoard_sbF("Copy.AgainBody", again)], asks: button.ask, title: _loreRefBoard_sbF("Copy.AgainTitle", again) });
        return ok ? "Play" : null;
    }
    const notes = [_loreRefBoard_sbCopyNote(button, source), _loreRefBoard_sbL("Copy.After")];
    if (button.type === "Scene") return loreRefBoard_sbSceneChoice(source, name, notes);
    const kind = button.type === "RollTable" ? "Roll" : "Play";
    return (await _loreRefBoard_sbAsk(kind, name, { notes, asks: button.ask })) ? kind : null;
}

const _loreRefBoard_sbToldAway = new Set();

async function _loreRefBoard_sbRunPack(scope, button, target, name) {
    const ref = loreRefBoard_sbPackRef(button);
    const part = copy => button.type === "PlaylistSound" ? copy.sounds.get(ref.soundId) ?? null : copy;
    if (target.away) {
        const done = await _loreRefBoard_sbRun(scope, button, part(target.copy), name);
        if (done && !_loreRefBoard_sbToldAway.has(button.uuid)) {
            _loreRefBoard_sbToldAway.add(button.uuid);
            ui.notifications.info(_loreRefBoard_sbF("UsedCopy", { name: _loreRefBoard_sbEsc(name) }));
        }
        return done;
    }
    const source = await _loreRefBoard_sbLoading(scope, button, () => loreRefBoard_sbPackDoc(ref));
    if (!source || (ref.soundId && !source.sounds.has(ref.soundId))) return _loreRefBoard_sbSayMissing(scope, button, name);
    if (!loreRefBoard_sbNeedsCopy(source)) return _loreRefBoard_sbRun(scope, button, source, name);

    let copy = loreRefBoard_sbFindCopy(ref);
    if (copy && part(copy)) return _loreRefBoard_sbRun(scope, button, part(copy), name);
    if (!loreRefBoard_sbCanCopy(ref)) {
        loreRefBoard_sbFlash(scope, button.id, "is-failed");
        ui.notifications.warn(_loreRefBoard_sbF("CopyNotAllowed", { name: _loreRefBoard_sbEsc(name) }));
        return false;
    }
    const decided = await _loreRefBoard_sbAskCopy(button, source, name, copy);
    if (!decided || !_loreRefBoard_sbStillThere(scope, button, name)) return false;
    // another GM may have made it while the question was open
    const old = loreRefBoard_sbFindCopy(ref);
    copy = old && part(old) ? old : await _loreRefBoard_sbLoading(scope, button, async () => {
        try {
            if (old) await loreRefBoard_sbRetireCopy(old);
            return await loreRefBoard_sbMakeCopy(ref, source);
        } catch (err) {
            console.error(`[lore-reference-board] copying "${name}" into the world failed:`, err);
            return null;
        }
    });
    if (!copy || !part(copy)) {
        loreRefBoard_sbFlash(scope, button.id, "is-failed");
        ui.notifications.error(_loreRefBoard_sbF("CopyFailed", { name: _loreRefBoard_sbEsc(name) }));
        return false;
    }
    return _loreRefBoard_sbRun(scope, button, part(copy), name, decided);
}

const _loreRefBoard_sbBusy = new Set();

async function loreRefBoard_sbPress(scope, buttonId) {
    const button = loreRefBoard_getButtons(scope).find(b => b.id === buttonId);
    if (!button) return;
    const busy = `${loreRefBoard_sbKey(scope)}#${button.id}`;
    if (_loreRefBoard_sbBusy.has(busy)) return;
    const doc = loreRefBoard_sbResolve(button);
    const name = loreRefBoard_sbName(button, doc);
    if (!doc) {
        _loreRefBoard_sbSayMissing(scope, button, name);
        return;
    }
    _loreRefBoard_sbBusy.add(busy);
    try {
        const run = doc.packLink ? _loreRefBoard_sbRunPack : _loreRefBoard_sbRun;
        if (await run(scope, button, doc, name)) loreRefBoard_sbFlash(scope, button.id, "is-done");
    } finally {
        _loreRefBoard_sbBusy.delete(busy);
    }
}

async function loreRefBoard_sbDocFromDrop(data) {
    if (!data || typeof data !== "object" || !loreRefBoard_SWITCHBOARD_TYPES.includes(data.type)) return { error: "kind" };
    if (typeof data.uuid !== "string" || !data.uuid) return { error: "kind" };
    let doc = null;
    try { doc = await fromUuid(data.uuid); } catch { doc = null; }
    if (!doc) return { error: "missing" };
    if (doc.documentName !== data.type) return { error: "kind" };
    return { doc };
}

function loreRefBoard_sbDropWarning(result) {
    if (result.error === "missing") return _loreRefBoard_sbL("DropMissing");
    return _loreRefBoard_sbL("WrongKind");
}

async function loreRefBoard_sbAddButton(scope, { uuid, type, name, label = "", ask = type === "Scene", pack = "" }, { at = null, announce = false } = {}) {
    const where = (await loreRefBoard_sbDescribe(scope)).where;
    // read the list after the await so a second drop isn't lost
    const list = loreRefBoard_getButtons(scope);
    const there = list.find(b => b.uuid === uuid);
    if (there) {
        ui.notifications.info(_loreRefBoard_sbF("Already", { name: _loreRefBoard_sbEsc(loreRefBoard_sbName(there)), where: _loreRefBoard_sbEsc(where) }));
        loreRefBoard_sbFlash(scope, there.id, "is-done");
        return null;
    }
    const button = { id: foundry.utils.randomID(), uuid, type, name: name ?? "", label, ask, ...(pack ? { pack } : {}) };
    const index = (Number.isInteger(at) && at >= 0 && at <= list.length) ? at : list.length;
    list.splice(index, 0, button);
    await loreRefBoard_saveButtons(scope, list);
    loreRefBoard_sbChanged();
    if (announce) ui.notifications.info(_loreRefBoard_sbF("Added", { name: _loreRefBoard_sbEsc(loreRefBoard_sbName(button)), where: _loreRefBoard_sbEsc(where) }));
    setTimeout(() => loreRefBoard_sbFlash(scope, button.id, "is-done"), 60);
    return button;
}

function loreRefBoard_sbLinkTo(doc) {
    const pack = (doc.parent ?? doc).compendium;
    return { uuid: doc.uuid, type: doc.documentName, name: doc.name, pack: pack?.title ?? "" };
}

async function loreRefBoard_sbAddDoc(scope, doc, options) {
    return loreRefBoard_sbAddButton(scope, loreRefBoard_sbLinkTo(doc), options);
}

async function loreRefBoard_sbDrop(scope, data, { at = null, announce = false } = {}) {
    const from = data?.lrbSwitchboard;
    if (from && from.key === loreRefBoard_sbKey(scope)) return loreRefBoard_sbMove(scope, from.id, at);
    if (from) {
        const source = loreRefBoard_getButtons(from.scope).find(b => b.id === from.id);
        if (source) return loreRefBoard_sbAddButton(scope, source, { at, announce });
    }
    const result = await loreRefBoard_sbDocFromDrop(data);
    if (result.error) {
        ui.notifications.warn(loreRefBoard_sbDropWarning(result));
        return null;
    }
    return loreRefBoard_sbAddDoc(scope, result.doc, { at, announce });
}

async function loreRefBoard_sbMove(scope, buttonId, at) {
    const list = loreRefBoard_getButtons(scope);
    const from = list.findIndex(b => b.id === buttonId);
    if (from === -1 || !Number.isInteger(at)) return null;
    const to = at > from ? at - 1 : at;
    if (to === from) return null;
    const [moved] = list.splice(from, 1);
    list.splice(Math.max(0, Math.min(list.length, to)), 0, moved);
    await loreRefBoard_saveButtons(scope, list);
    loreRefBoard_sbChanged();
    return moved;
}

async function loreRefBoard_sbRemove(scope, buttonId) {
    const button = loreRefBoard_getButtons(scope).find(b => b.id === buttonId);
    if (!button) return false;
    const doc = loreRefBoard_sbResolve(button);
    const name = loreRefBoard_sbName(button, doc);
    const where = (await loreRefBoard_sbDescribe(scope)).where;
    let kept = doc ? `<p>${_loreRefBoard_sbEsc(_loreRefBoard_sbL(`Remove.Kept${button.type}`))}</p>` : "";
    if (doc?.copy) kept += `<p>${_loreRefBoard_sbEsc(_loreRefBoard_sbL("Remove.KeptCopy"))}</p>`;
    const result = await loreRefBoard_Dialog.wait({
        window: { title: _loreRefBoard_sbL("Remove.Title") },
        classes: ["lore-rb-dialog", "lrt-sb-dialog"],
        position: { width: 400 },
        content: `<p>${_loreRefBoard_sbEsc(_loreRefBoard_sbF("Remove.Body", { name, where }))}</p>${kept}`,
        buttons: [
            { action: "remove", label: _loreRefBoard_sbL("Remove.Confirm"), callback: () => "remove" },
            { action: "cancel", label: game.i18n.localize("lore-reference-board.Common.Cancel"), default: true },
        ],
        rejectClose: false,
    });
    if (result !== "remove") return false;
    const list = loreRefBoard_getButtons(scope);
    const index = list.findIndex(b => b.id === buttonId);
    if (index === -1) return false;
    list.splice(index, 1);
    await loreRefBoard_saveButtons(scope, list);
    loreRefBoard_sbChanged();
    return true;
}

async function loreRefBoard_sbNewMacro(scope, name = "") {
    const command = `// ${_loreRefBoard_sbL("MacroStarter")}\nconst sb = scope.switchboard;\n`;
    let macro = null;
    try {
        macro = await loreRefBoard_createMacroDialog({ name, type: "script", command });
    } catch (err) {
        console.error("[lore-reference-board] creating a macro failed:", err);
        ui.notifications.error(_loreRefBoard_sbL("NewMacroFailed"));
        return null;
    }
    if (!macro?.uuid) return null;
    return loreRefBoard_sbAddDoc(scope, macro);
}

export {
    loreRefBoard_SB_LOOK,
    loreRefBoard_imageName,
    loreRefBoard_sbAddButton,
    loreRefBoard_sbAddDoc,
    loreRefBoard_sbAddView,
    loreRefBoard_sbChanged,
    loreRefBoard_sbDescribe,
    loreRefBoard_sbDocFromDrop,
    loreRefBoard_sbDrop,
    loreRefBoard_sbDropWarning,
    loreRefBoard_sbFlash,
    loreRefBoard_sbImage,
    loreRefBoard_sbIsRunning,
    loreRefBoard_sbKey,
    loreRefBoard_sbLinkTo,
    loreRefBoard_sbMacroData,
    loreRefBoard_sbMove,
    loreRefBoard_sbName,
    loreRefBoard_sbNewMacro,
    loreRefBoard_sbImageActor,
    loreRefBoard_sbPress,
    loreRefBoard_sbRemove,
    loreRefBoard_sbRemoveView,
    loreRefBoard_sbResolve,
    loreRefBoard_sbSceneChoice,
    loreRefBoard_sbShortState,
    loreRefBoard_sbShowRunning,
    loreRefBoard_sbState,
    loreRefBoard_sbTooltip,
    loreRefBoard_sbTypeLabel,
};
