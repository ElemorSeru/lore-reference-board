import { loreRefBoard_bindSceneControlButton } from "./compat.js";
import { LoreRefBoardCastDirectoryApp } from "./cast-directory-app.js";
import { _loreRefBoard_export, _loreRefBoard_import } from "./import-export.js";
import { LoreRefBoardApp } from "./lrb-app.js";
import { loreRefBoard_MODULE_ICON, loreRefBoard_MODULE_SCOPE } from "./module-init.js";
import { loreRefBoard_escapeHtml } from "./utils.js";
import { _loreRefBoard_invalidatePinsCache, loreRefBoard_loadTabs, loreRefBoard_repairDuplicateCellIds, loreRefBoard_stripSeen, loreRefBoard_tabSeen, loreRefBoard_tidyImageLinks } from "./storage.js";

let _loreRefBoard_resyncTimer = null;
let _loreRefBoard_resyncFull = false;
let _loreRefBoard_resyncPins = false;

Hooks.on("renderSettingsConfig", (_app, html) => {
    if (!game.user?.isGM) return;

    const L = key => game.i18n.localize(`lore-reference-board.ImportExport.${key}`);

    const maxTabRowsInput = $(html).find(`[name="${loreRefBoard_MODULE_SCOPE}.maxTabRows"]`);
    if (!maxTabRowsInput.length) return;
    const maxTabRowsRow = maxTabRowsInput.closest(".form-group");
    if (!maxTabRowsRow.length) return;

    const $row = $(`
        <div class="form-group lrb-ie-row">
            <div class="lrb-ie-left">
                <label>${L("MenuLabel")}</label>
                <p class="notes">${L("MenuHint")}</p>
            </div>
            <div class="lrb-ie-right">
                <button type="button" class="lrb-ie-export-btn">
                    <i class="fas fa-file-export"></i> ${L("BtnExport")}
                </button>
                <button type="button" class="lrb-ie-import-btn">
                    <i class="fas fa-file-import"></i> ${L("BtnImport")}
                </button>
            </div>
        </div>
    `);

    $row.find(".lrb-ie-export-btn").on("click", (ev) => {
        ev.preventDefault();
        _loreRefBoard_export();
    });

    $row.find(".lrb-ie-import-btn").on("click", (ev) => {
        ev.preventDefault();
        _loreRefBoard_import();
    });

    const $resetRow = $(`
        <div class="form-group lrb-ie-row">
            <div class="lrb-ie-left">
                <label>${L("WindowPosLabel")}</label>
                <p class="notes">${L("ResetPosHint")}</p>
            </div>
            <div class="lrb-ie-right">
                <button type="button" class="lrb-reset-pos-btn">
                    <i class="fas fa-undo"></i> ${L("BtnResetPos")}
                </button>
            </div>
        </div>
    `);

    $resetRow.find(".lrb-reset-pos-btn").on("click", async (ev) => {
        ev.preventDefault();
        try {
            await game.settings.set(loreRefBoard_MODULE_SCOPE, "windowPos", {});
            const board = game.loreReferenceBoardAppInstance;
            if (board?.rendered) {
                board._skipPosSave = true;
                await board.close();
            }
            ui.notifications.info(L("ResetPosSuccess"));
        } catch { }
    });

    maxTabRowsRow.after($row);
    $row.after($resetRow);
});


// closing the old sameid window can affect the reopened one
let _loreRefBoard_reopen = false;
let _loreRefBoard_waiting = null;

function _loreRefBoard_toggleBoard() {
    const closing = LoreRefBoardApp.closing;
    if (closing) {
        _loreRefBoard_reopen = !_loreRefBoard_reopen;
        if (_loreRefBoard_waiting === closing) return;
        _loreRefBoard_waiting = closing;
        closing.catch(err => console.warn("[lore-reference-board] closing the board failed", err)).finally(() => {
            if (_loreRefBoard_waiting !== closing) return;
            _loreRefBoard_waiting = null;
            if (!_loreRefBoard_reopen) return;
            _loreRefBoard_reopen = false;
            _loreRefBoard_toggleBoard();
        });
        return;
    }
    const inst = game.loreReferenceBoardAppInstance;
    if (inst && inst.rendered) {
        _loreRefBoard_reopen = false;
        inst.close();
        return;
    }
    game.loreReferenceBoardAppInstance = new LoreRefBoardApp();
    game.loreReferenceBoardAppInstance.render(true);
}

Hooks.once("init", () => {
    game.keybindings.register(loreRefBoard_MODULE_SCOPE, "toggleBoard", {
        name: "lore-reference-board.Keybindings.ToggleBoard.Name",
        hint: "lore-reference-board.Keybindings.ToggleBoard.Hint",
        editable: [{ key: "KeyB", modifiers: ["Control"] }],
        onDown: () => {
            const allowed = !!game?.user?.isGM || game?.user?.role === CONST.USER_ROLES.ASSISTANT;
            if (!allowed) return false;
            _loreRefBoard_toggleBoard();
            return true;
        },
        precedence: CONST.KEYBINDING_PRECEDENCE?.NORMAL ?? 0,
    });

    game.keybindings.register(loreRefBoard_MODULE_SCOPE, "openCastDirectory", {
        name: "lore-reference-board.Keybindings.OpenCastDirectory.Name",
        hint: "lore-reference-board.Keybindings.OpenCastDirectory.Hint",
        editable: [],
        onDown: () => {
            const allowed = !!game?.user?.isGM || game?.user?.role === CONST.USER_ROLES.ASSISTANT;
            if (!allowed) return false;
            LoreRefBoardCastDirectoryApp.open();
            return true;
        },
        precedence: CONST.KEYBINDING_PRECEDENCE?.NORMAL ?? 0,
    });
});

Hooks.on("renderSceneControls", (_app, html) => {
    const allowed = !!game?.user?.isGM || game?.user?.role === CONST.USER_ROLES.ASSISTANT;
    if (!allowed) return;
    loreRefBoard_bindSceneControlButton(html, {
        name: loreRefBoard_MODULE_SCOPE,
        title: game.i18n.localize("lore-reference-board.App.Title"),
        icon: loreRefBoard_MODULE_ICON,
        onPress: _loreRefBoard_toggleBoard,
    });
});

Hooks.on("getSceneControlButtons", (controls) => {
    const allowed = !!game?.user?.isGM || game?.user?.role === CONST.USER_ROLES.ASSISTANT;
    if (!allowed) return;

    // v12 passes an array
    if (Array.isArray(controls)) return;

    controls[loreRefBoard_MODULE_SCOPE] = {
        name: loreRefBoard_MODULE_SCOPE,
        title: game.i18n.localize(`${loreRefBoard_MODULE_SCOPE}.App.Title`),
        icon: loreRefBoard_MODULE_ICON,
        visible: true,
        button: true,
        order: Object.keys(controls).length + 1,
        onChange: (event, active) => {
            if (active) canvas.tokens?.activate?.();
        },
        onToolChange: () => {},
        tools: {
            "main-window": {
                name: "main-window",
                title: game.i18n.localize(`${loreRefBoard_MODULE_SCOPE}.App.Title`),
                icon: "fas fa-images",
                button: true,
                order: 1,
                onChange: () => _loreRefBoard_toggleBoard(),
            },
        },
        activeTool: "main-window",
    };
});

const _loreRefBoard_rootOf = board => (board.element instanceof HTMLElement ? board.element : board.element?.[0] ?? board.element);

function _loreRefBoard_typingIn(root) {
    const field = root?.ownerDocument?.activeElement;
    return field?.matches?.("input, textarea, select, [contenteditable='true']") && root?.contains(field) ? field : null;
}

function _loreRefBoard_keepView(board) {
    const pz = board._faction?.panzoom;
    if (pz) board._faction.keepView = { pan: pz.getPan(), scale: pz.getScale() };
    if (board._panzoom) board._mapKeep = { tab: board.activeTab, pan: board._panzoom.getPan(), scale: board._panzoom.getScale(), at: Date.now() };
}

function _loreRefBoard_refreshShared(type) {
    const board = game.loreReferenceBoardAppInstance;
    if (!board?.rendered || board._cachedCurrentTab?.type !== type) return;
    const root = _loreRefBoard_rootOf(board);
    const typing = _loreRefBoard_typingIn(root);
    if (typing) {
        typing.addEventListener("focusout", () => setTimeout(() => _loreRefBoard_refreshShared(type), 0), { once: true });
        return;
    }
    if (board._pinDrag?.active) return;
    _loreRefBoard_keepView(board);
    board.render().catch(() => {});
}

async function _loreRefBoard_resync() {
    const b = game.loreReferenceBoardAppInstance;
    if (!b?.rendered || b._pinDrag?.active) return;
    const full = _loreRefBoard_resyncFull, pins = _loreRefBoard_resyncPins;
    _loreRefBoard_resyncFull = _loreRefBoard_resyncPins = false;
    if (full) {
        const tabs = await loreRefBoard_loadTabs();
        const current = tabs.find(t => t.id === b.activeTab) ?? null;
        if (loreRefBoard_tabSeen(current) !== b._tabSeen || loreRefBoard_stripSeen(tabs) !== b._stripSeen) {
            const root = _loreRefBoard_rootOf(b);
            const typing = _loreRefBoard_typingIn(root);
            if (typing) {
                _loreRefBoard_resyncFull = true;
                typing.addEventListener("focusout", () => setTimeout(() => _loreRefBoard_resync().catch(() => {}), 0), { once: true });
                return;
            }
            if (current) _loreRefBoard_keepView(b);
            b.render().catch(() => {});
            return;
        }
    }
    if (pins && b._cachedCurrentTab?.type === "image") b.renderPins(b._htmlRef).catch(() => {});
}

// Tier 1: Changes on a shared board data, refresh so layer edits and pin changes appear live instead of on next open.
function _loreRefBoard_onSharedSetting(setting) {
    const key = setting?.key ?? "";
    const isPins = key === `${loreRefBoard_MODULE_SCOPE}.pins`;
    const isTabs = key === `${loreRefBoard_MODULE_SCOPE}.tabs`;
    if (key === `${loreRefBoard_MODULE_SCOPE}.threadsData`) _loreRefBoard_refreshShared("threads");
    if (key === `${loreRefBoard_MODULE_SCOPE}.factionBoardData`) _loreRefBoard_refreshShared("faction");
    if (!isPins && !isTabs) return;
    if (isPins) { _loreRefBoard_invalidatePinsCache(); _loreRefBoard_resyncPins = true; }
    if (isTabs) _loreRefBoard_resyncFull = true;
    const board = game.loreReferenceBoardAppInstance;
    if (!board?.rendered || board._pinDrag?.active) return;
    clearTimeout(_loreRefBoard_resyncTimer);
    _loreRefBoard_resyncTimer = setTimeout(() => _loreRefBoard_resync().catch(() => {}), 150);
}

Hooks.on("createSetting", _loreRefBoard_onSharedSetting);
Hooks.on("updateSetting", _loreRefBoard_onSharedSetting);

// Tier 2: Show GM level users a heads-up toast when someone deletes a pin layer.
Hooks.once("ready", () => {
    loreRefBoard_repairDuplicateCellIds().catch(err => console.error("[lore-reference-board] cell id repair failed:", err));
    loreRefBoard_tidyImageLinks().catch(err => console.error("[lore-reference-board] image link clean up failed:", err));
    game.socket?.on(`module.${loreRefBoard_MODULE_SCOPE}`, (data, senderId) => {
        if (data?.t !== "layerDeleted") return;
        const allowed = !!game?.user?.isGM || game?.user?.role === CONST.USER_ROLES.ASSISTANT;
        if (!allowed) return;
        // socket messages can come from anyone and v12 toasts interpret HTML
        const sender = game.users.get(senderId);
        if (!sender?.isGM) return;
        ui.notifications.info(game.i18n.format("lore-reference-board.Layers.RemoteDeleted", {
            by: loreRefBoard_escapeHtml(sender.name ?? ""),
            layer: loreRefBoard_escapeHtml(data.layer ?? ""),
            tab: loreRefBoard_escapeHtml(data.tab ?? ""),
        }));
    });
});

console.log("[lore-reference-board] Load Complete");
