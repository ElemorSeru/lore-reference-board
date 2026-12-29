function loreRefBoard_filePickerImpl() {
    return foundry.applications?.apps?.FilePicker?.implementation ?? FilePicker;
}

function loreRefBoard_isLegacyTheme() {
    return (game.release?.generation ?? 13) < 13;
}

function loreRefBoard_textEditorImpl() {
    return foundry.applications?.ux?.TextEditor?.implementation ?? TextEditor;
}

function loreRefBoard_htmlSecretImpl() {
    return foundry.applications?.ux?.HTMLSecret ?? (typeof HTMLSecret === "undefined" ? null : HTMLSecret);
}

function loreRefBoard_getDragEventData(event) {
    return loreRefBoard_textEditorImpl().getDragEventData(event);
}

function loreRefBoard_openImagePopout(src, title = "") {
    const PopoutV2 = foundry.applications?.apps?.ImagePopout;
    if (PopoutV2) return new PopoutV2({ src, window: { title } }).render(true);
    return new ImagePopout(src, { title }).render(true);
}

// Cyclable images for a scene. Detect on the v14 levels collection
function loreRefBoard_getSceneImageList(scene) {
    if (!scene) return [];
    const L = k => game.i18n.localize(`lore-reference-board.SceneSelect.${k}`);
    const F = (k, d) => game.i18n.format(`lore-reference-board.SceneSelect.${k}`, d);
    const out = [];

    const levels = scene.levels;
    const levelArr = levels && typeof levels.size === "number" && levels.size > 0
        ? (Array.isArray(levels.contents) ? levels.contents : Array.from(levels))
        : null;

    if (levelArr && levelArr.length) {
        const multi = levelArr.length > 1;
        for (const lvl of levelArr) {
            const nm = lvl?.name ?? "";
            const bg = lvl?.background?.src ?? null;
            const fg = lvl?.foreground?.src ?? null;
            if (bg) out.push({ src: bg, label: multi ? F("LevelImageLabel", { level: nm, kind: L("Background") }) : L("Background"), level: nm, slot: "background" });
            if (fg) out.push({ src: fg, label: multi ? F("LevelImageLabel", { level: nm, kind: L("Foreground") }) : L("Foreground"), level: nm, slot: "foreground" });
        }
        return out;
    }

    const bg = scene.background?.src ?? null;
    const fg = (typeof scene.foreground === "string" ? scene.foreground : scene.foreground?.src) ?? null;
    if (bg) out.push({ src: bg, label: L("Background"), level: "", slot: "background" });
    if (fg) out.push({ src: fg, label: L("Foreground"), level: "", slot: "foreground" });
    return out;
}

// Read the first level's background on v14 and fall back to the flat background on v12/v13
function loreRefBoard_getSceneBackgroundSrc(scene) {
    if (!scene) return "";
    const levels = scene.levels;
    if (levels && typeof levels.size === "number" && levels.size > 0) {
        const arr = Array.isArray(levels.contents) ? levels.contents : Array.from(levels);
        for (const lvl of arr) {
            if (lvl?.background?.src) return lvl.background.src;
        }
        return "";
    }
    return scene.background?.src ?? "";
}

// v14 drops a flat background on create so give it a level
function loreRefBoard_sceneBackgroundData(src, name) {
    const levelId = CONFIG.Scene.documentClass?.metadata?.defaultLevelId;
    if (!levelId) return { background: { src } };
    return { levels: [{ _id: levelId, name, background: { src } }], initialLevel: levelId };
}

// Preview thumbnail for a scene: the stored thumb if present, else its background.
function loreRefBoard_getSceneThumb(scene) {
    if (!scene) return "";
    return scene.thumb || loreRefBoard_getSceneBackgroundSrc(scene);
}

function loreRefBoard_bindSceneControlButton(html, { name, title, icon, onPress }) {
    const rootEl = html instanceof HTMLElement ? html : html?.[0];
    if (!rootEl) return;

    let btn = rootEl.querySelector(`button.layer[data-control="${name}"]`)
        ?? rootEl.querySelector(`[data-control="${name}"]`);

    if (!btn) {
        const list = rootEl.querySelector("ol.main-controls") ?? rootEl.querySelector("ol");
        if (!list) return;
        const li = document.createElement("li");
        li.className = "scene-control";
        li.dataset.control = name;
        li.title = title;
        li.innerHTML = `<i class="${icon}"></i>`;
        list.appendChild(li);
        btn = li;
    }

    if (btn.dataset.lrbBound) return;
    btn.dataset.lrbBound = "1";
    btn.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        onPress();
    });
}

let loreRefBoard_usedWindow = null;

function loreRefBoard_watchWindows() {
    if (!foundry.applications.detached) return;
    const use = id => () => { loreRefBoard_usedWindow = id; };
    for (const type of ["pointerdown", "keydown"]) document.addEventListener(type, use(null), true);
    Hooks.on("openDetachedWindow", (id, win) => {
        for (const type of ["pointerdown", "keydown"]) win.document.addEventListener(type, use(id), true);
    });
    Hooks.on("closeDetachedWindow", id => {
        if (loreRefBoard_usedWindow === id) loreRefBoard_usedWindow = null;
    });
}

// v14 window moves rerun render with the same elements
function loreRefBoard_isMove(options) {
    return !options?.isFirstRender && !!(options?.window?.detach || options?.window?.attach);
}

// v14 opens new popups for unknown window ids
function loreRefBoard_besideUser() {
    const windowId = loreRefBoard_usedWindow;
    return foundry.applications.detached?.windows?.has(windowId) ? { window: { windowId } } : null;
}

const loreRefBoard_Dialog = {
    wait(config) {
        const where = loreRefBoard_besideUser();
        return foundry.applications.api.DialogV2.wait(where ? { renderOptions: where, ...config } : config);
    },
    confirm(config) {
        const where = loreRefBoard_besideUser();
        return foundry.applications.api.DialogV2.confirm(where ? { renderOptions: where, ...config } : config);
    }
};

function loreRefBoard_openWindow(app) {
    return app.render({ force: true, ...loreRefBoard_besideUser() });
}

// the picker's first render loses its requested window
async function loreRefBoard_openPicker(picker) {
    const where = loreRefBoard_besideUser();
    if (!where) return picker.render(true);
    await picker.browse(undefined, { render: false });
    return picker.render({ force: true, ...where });
}

function loreRefBoard_allDocuments() {
    const docs = [document];
    for (const entry of foundry.applications.detached?.windows?.values() ?? []) {
        const doc = entry?.window?.document;
        if (doc && !docs.includes(doc)) docs.push(doc);
    }
    return docs;
}

function loreRefBoard_dialogRoot(arg) {
    return arg instanceof HTMLElement ? arg : (arg?.element ?? null);
}

function loreRefBoard_pullUsers(scene, users) {
    if (!users.length) return;
    if (typeof scene.pullUsers === "function") return scene.pullUsers(users);
    for (const user of users) game.socket.emit("pullToScene", scene.id, user.id);
}

// v13 split a table result's text into name and description
function loreRefBoard_tableResultText(result) {
    if (result.description === undefined) return result.text ?? "";
    return result.name || result.description || "";
}

async function loreRefBoard_createMacroDialog(data) {
    const cls = CONFIG.Macro.documentClass;
    const where = loreRefBoard_besideUser();
    // v12's create form drops the given name
    const hook = Hooks.on("renderDialog", (_app, html) => {
        const input = (html?.[0] ?? html)?.querySelector?.('form#document-create input[name="name"]');
        if (input && !input.value && data.name) input.value = data.name;
    });
    try {
        return await (where ? cls.createDialog(data, {}, { renderOptions: where }, where) : cls.createDialog(data));
    } finally {
        Hooks.off("renderDialog", hook);
    }
}

function loreRefBoard_find(selector) {
    return foundry.applications.detached?.querySelector(selector) ?? document.querySelector(selector);
}

function loreRefBoard_byId(id) {
    return foundry.applications.detached?.querySelector(`#${CSS.escape(id)}`) ?? document.getElementById(id);
}

export { loreRefBoard_Dialog, loreRefBoard_allDocuments, loreRefBoard_createMacroDialog, loreRefBoard_dialogRoot, loreRefBoard_pullUsers, loreRefBoard_besideUser, loreRefBoard_bindSceneControlButton, loreRefBoard_byId, loreRefBoard_filePickerImpl, loreRefBoard_find, loreRefBoard_getDragEventData, loreRefBoard_getSceneBackgroundSrc, loreRefBoard_getSceneImageList, loreRefBoard_getSceneThumb, loreRefBoard_htmlSecretImpl, loreRefBoard_isLegacyTheme, loreRefBoard_isMove, loreRefBoard_openImagePopout, loreRefBoard_openPicker, loreRefBoard_openWindow, loreRefBoard_sceneBackgroundData, loreRefBoard_tableResultText, loreRefBoard_textEditorImpl, loreRefBoard_watchWindows };
