import { loreRefBoard_Dialog, loreRefBoard_allDocuments, loreRefBoard_dialogRoot, loreRefBoard_getDragEventData, loreRefBoard_getSceneThumb, loreRefBoard_openWindow, loreRefBoard_tableResultText, loreRefBoard_textEditorImpl } from "./compat.js";
import { loreRefBoard_SWITCHBOARD_TYPES, loreRefBoard_collectPinImages, loreRefBoard_getButtons, loreRefBoard_isMapSwitchboardOpen, loreRefBoard_saveButtons, loreRefBoard_setMapSwitchboardOpen, loreRefBoard_setImageActor } from "./storage.js";
import { loreRefBoard_SB_LOOK, loreRefBoard_sbAddButton, loreRefBoard_sbAddView, loreRefBoard_sbChanged, loreRefBoard_sbDescribe, loreRefBoard_sbDocFromDrop, loreRefBoard_sbDrop, loreRefBoard_sbDropWarning, loreRefBoard_sbImage, loreRefBoard_sbIsRunning, loreRefBoard_sbKey, loreRefBoard_sbLinkTo, loreRefBoard_sbName, loreRefBoard_sbNewMacro, loreRefBoard_sbImageActor, loreRefBoard_sbPress, loreRefBoard_sbRemove, loreRefBoard_sbRemoveView, loreRefBoard_sbResolve, loreRefBoard_sbShortState, loreRefBoard_sbShowRunning, loreRefBoard_sbState, loreRefBoard_sbTooltip, loreRefBoard_sbTypeLabel } from "./switchboard.js";
import { loreRefBoard_sbInPack, loreRefBoard_sbNeedsCopy, loreRefBoard_sbOrigin, loreRefBoard_sbPackEntries, loreRefBoard_sbPackLabel, loreRefBoard_sbPackProblem, loreRefBoard_sbPackRef, loreRefBoard_sbPackSounds, loreRefBoard_sbPacks } from "./switchboard-packs.js";
import { loreRefBoard_escapeHtml, loreRefBoard_isSvgIcon, loreRefBoard_pinIconUrl } from "./utils.js";
import { loreRefBoard_enrichedLine } from "./journal-helpers.js";

const _loreRefBoard_sbuL = key => game.i18n.localize(`lore-reference-board.Switchboard.${key}`);
const _loreRefBoard_sbuF = (key, data) => game.i18n.format(`lore-reference-board.Switchboard.${key}`, data);

function _loreRefBoard_sbEl(doc, tag, cls, text) {
    const node = doc.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
}

function _loreRefBoard_sbIcon(doc, cls) {
    return _loreRefBoard_sbEl(doc, "i", `fas ${cls}`);
}

// thumbnails and icons can point at deleted files
function _loreRefBoard_sbFallback(img, icon) {
    img.addEventListener("error", () => img.replaceWith(_loreRefBoard_sbIcon(img.ownerDocument, `${icon} lrt-sb-icon`)), { once: true });
    return img;
}

function _loreRefBoard_sbCarries(event) {
    return !!event.dataTransfer?.types?.includes("text/plain");
}

function _loreRefBoard_sbCount(count) {
    if (!count) return _loreRefBoard_sbuL("Strip.Empty");
    return count === 1 ? _loreRefBoard_sbuL("Strip.CountOne") : _loreRefBoard_sbuF("Strip.CountMany", { count });
}

function _loreRefBoard_sbFace(doc, node, button, target) {
    const look = loreRefBoard_SB_LOOK[button.type];
    node.style.setProperty("--lrt-type-c", look.color);
    const src = loreRefBoard_sbImage(button, target);
    if (src) {
        const img = _loreRefBoard_sbFallback(_loreRefBoard_sbEl(doc, "img"), look.icon);
        img.src = src;
        img.alt = "";
        img.draggable = false;
        node.append(img);
    } else node.append(_loreRefBoard_sbIcon(doc, `${look.icon} lrt-sb-icon`));
}

function _loreRefBoard_sbStateClasses(node, state, target) {
    node.classList.toggle("is-missing", state === "missing");
    node.classList.toggle("is-away", !!target?.away);
    node.classList.toggle("is-playing", state === "playing");
    node.classList.toggle("is-active", state === "active");
}

function _loreRefBoard_sbDragStart(event, scope, button, node) {
    const key = loreRefBoard_sbKey(scope);
    event.dataTransfer.setData("text/plain", JSON.stringify({ type: button.type, uuid: button.uuid, lrbSwitchboard: { key, id: button.id, scope } }));
    event.dataTransfer.effectAllowed = "copyMove";
    setTimeout(() => node.classList.add("is-dragging"), 0);
    node.addEventListener("dragend", () => node.classList.remove("is-dragging"), { once: true });
}

function loreRefBoard_sbSquare(doc, scope, button) {
    const target = loreRefBoard_sbResolve(button);
    const state = loreRefBoard_sbState(button, target);
    const node = _loreRefBoard_sbEl(doc, "button", "lrt-sb-btn");
    node.type = "button";
    node.dataset.sbKey = loreRefBoard_sbKey(scope);
    node.dataset.sbId = button.id;
    node.draggable = true;
    node.title = loreRefBoard_sbTooltip(button, target);
    node.setAttribute("aria-label", loreRefBoard_sbName(button, target));
    _loreRefBoard_sbFace(doc, node, button, target);
    const marks = { missing: "fa-link-slash", playing: "fa-volume-high", active: "fa-bullseye", ask: "fa-hand" };
    if (marks[state]) {
        const mark = _loreRefBoard_sbEl(doc, "span", `lrt-sb-mark is-${state}`);
        mark.append(_loreRefBoard_sbIcon(doc, marks[state]));
        node.append(mark);
    }
    _loreRefBoard_sbStateClasses(node, state, target);
    if (loreRefBoard_sbIsRunning(scope, button.id)) loreRefBoard_sbShowRunning(node, true);
    node.addEventListener("click", event => {
        event.preventDefault();
        loreRefBoard_sbPress(scope, button.id);
    });
    node.addEventListener("contextmenu", event => {
        event.preventDefault();
        event.stopPropagation();
        loreRefBoard_sbButtonMenu({ x: event.clientX, y: event.clientY, doc }, scope, button.id);
    });
    node.addEventListener("dragstart", event => _loreRefBoard_sbDragStart(event, scope, button, node));
    return node;
}

function loreRefBoard_sbSquares(doc, scope) {
    const list = _loreRefBoard_sbEl(doc, "div", "lrt-sb-list");
    for (const button of loreRefBoard_getButtons(scope)) list.append(loreRefBoard_sbSquare(doc, scope, button));
    const add = _loreRefBoard_sbEl(doc, "button", "lrt-sb-add");
    add.type = "button";
    add.title = `${_loreRefBoard_sbuL("Menu.Add")}\n${_loreRefBoard_sbuL("Strip.AddHint")}`;
    add.setAttribute("aria-label", _loreRefBoard_sbuL("Menu.Add"));
    add.append(_loreRefBoard_sbIcon(doc, "fa-plus"));
    add.addEventListener("click", event => {
        event.preventDefault();
        loreRefBoard_sbOpenPicker(add, scope);
    });
    list.append(add);
    return list;
}

function loreRefBoard_sbBindDrop(zone, getScope, itemSel, { vertical = false, onDropped = null } = {}) {
    if (zone.dataset.sbDrop) return;
    zone.dataset.sbDrop = "1";
    const clear = () => zone.querySelectorAll(".drop-before, .drop-after").forEach(n => n.classList.remove("drop-before", "drop-after"));
    const marker = event => {
        clear();
        const item = event.target.closest?.(itemSel);
        if (!item || !zone.contains(item)) return null;
        const r = item.getBoundingClientRect();
        const after = vertical ? event.clientY > r.top + r.height / 2 : event.clientX > r.left + r.width / 2;
        item.classList.add(after ? "drop-after" : "drop-before");
        return { id: item.dataset.sbId, after };
    };
    zone.addEventListener("dragover", event => {
        if (!_loreRefBoard_sbCarries(event)) return;
        event.preventDefault();
        zone.classList.add("is-drop");
        marker(event);
    });
    zone.addEventListener("dragleave", event => {
        if (zone.contains(event.relatedTarget)) return;
        zone.classList.remove("is-drop");
        clear();
    });
    zone.addEventListener("drop", async event => {
        if (!_loreRefBoard_sbCarries(event)) return;
        event.preventDefault();
        event.stopPropagation();
        const spot = marker(event);
        zone.classList.remove("is-drop");
        clear();
        const scope = getScope();
        if (!scope) return;
        let at = null;
        if (spot) {
            const index = loreRefBoard_getButtons(scope).findIndex(b => b.id === spot.id);
            if (index !== -1) at = index + (spot.after ? 1 : 0);
        }
        const done = await loreRefBoard_sbDrop(scope, loreRefBoard_getDragEventData(event), { at });
        onDropped?.(done);
    });
}

function _loreRefBoard_sbPulse(node) {
    node.classList.remove("lrt-sb-added");
    void node.offsetWidth;
    node.classList.add("lrt-sb-added");
    setTimeout(() => node.classList.remove("lrt-sb-added"), 900);
}

function loreRefBoard_sbDropTarget(node, getScope, { when = () => true, onAdded = null } = {}) {
    node.addEventListener("dragover", event => {
        if (!when() || !_loreRefBoard_sbCarries(event)) return;
        event.preventDefault();
        node.classList.add("is-drop");
    });
    node.addEventListener("dragleave", event => {
        if (!node.contains(event.relatedTarget)) node.classList.remove("is-drop");
    });
    node.addEventListener("drop", async event => {
        if (!when() || !_loreRefBoard_sbCarries(event)) return;
        event.preventDefault();
        event.stopPropagation();
        node.classList.remove("is-drop");
        const scope = getScope();
        if (!scope) return;
        const added = await loreRefBoard_sbDrop(scope, loreRefBoard_getDragEventData(event), { announce: true });
        if (!added) return;
        if (node.isConnected) _loreRefBoard_sbPulse(node);
        onAdded?.(added);
    });
}

let _loreRefBoard_sbMenu = null;
let _loreRefBoard_sbPop = null;
let _loreRefBoard_sbPicker = null;
let _loreRefBoard_sbCtx = null;
let _loreRefBoard_sbCloseOnRelease = false;
let _loreRefBoard_sbBefore = new WeakSet();

function _loreRefBoard_sbSnapshot() {
    _loreRefBoard_sbBefore = new WeakSet(loreRefBoard_allDocuments().flatMap(doc => [...doc.querySelectorAll(".application, .app")]));
}

function _loreRefBoard_sbTopZ(doc) {
    let top = 100;
    for (const win of doc.querySelectorAll(".application, .app")) {
        const z = Number.parseInt(doc.defaultView.getComputedStyle(win).zIndex, 10);
        if (Number.isFinite(z)) top = Math.max(top, z);
    }
    return top + 1;
}

function _loreRefBoard_sbOurs(target) {
    return [_loreRefBoard_sbMenu, _loreRefBoard_sbPop, _loreRefBoard_sbPicker, _loreRefBoard_sbCtx].some(f => f?.el.contains(target));
}

function _loreRefBoard_sbOnPointerDown(event) {
    _loreRefBoard_sbCloseOnRelease = false;
    const target = event.target;
    if (_loreRefBoard_sbCtx && !_loreRefBoard_sbCtx.el.contains(target)) loreRefBoard_sbCloseCtx();
    if (_loreRefBoard_sbPicker && !_loreRefBoard_sbPicker.el.contains(target) && !_loreRefBoard_sbPicker.anchor.contains(target)) loreRefBoard_sbClosePicker();
    if (!_loreRefBoard_sbMenu && !_loreRefBoard_sbPop) return;
    if (_loreRefBoard_sbOurs(target)) return;
    if (_loreRefBoard_sbPop?.anchor?.contains(target)) return;
    const win = target.closest?.(".application, .app");
    if (win && !_loreRefBoard_sbBefore.has(win)) return;
    _loreRefBoard_sbCloseOnRelease = true;
}

function _loreRefBoard_sbOnPointerUp() {
    if (!_loreRefBoard_sbCloseOnRelease) return;
    _loreRefBoard_sbCloseOnRelease = false;
    loreRefBoard_sbCloseMenu();
    loreRefBoard_sbClosePop();
}

function _loreRefBoard_sbOnKeyDown(event) {
    if (event.key !== "Escape") return;
    if (!_loreRefBoard_sbMenu && !_loreRefBoard_sbPop && !_loreRefBoard_sbPicker && !_loreRefBoard_sbCtx) return;
    const win = event.target.closest?.(".application, .app");
    if (win && !_loreRefBoard_sbBefore.has(win) && !_loreRefBoard_sbOurs(event.target)) return;
    event.preventDefault();
    event.stopPropagation();
    if (_loreRefBoard_sbCtx) loreRefBoard_sbCloseCtx();
    else if (_loreRefBoard_sbPicker) loreRefBoard_sbClosePicker();
    else {
        loreRefBoard_sbCloseMenu();
        loreRefBoard_sbClosePop();
    }
}

function _loreRefBoard_sbListen(doc) {
    if (doc.lrbSwitchboardListening) return;
    doc.lrbSwitchboardListening = true;
    doc.addEventListener("pointerdown", _loreRefBoard_sbOnPointerDown, true);
    doc.addEventListener("pointerup", _loreRefBoard_sbOnPointerUp, true);
    doc.addEventListener("dragstart", () => { _loreRefBoard_sbCloseOnRelease = false; }, true);
    doc.addEventListener("keydown", _loreRefBoard_sbOnKeyDown, true);
}

Hooks.once("ready", () => _loreRefBoard_sbListen(document));
Hooks.on("openDetachedWindow", (_id, win) => _loreRefBoard_sbListen(win.document));

function _loreRefBoard_sbPlace(card, view, rect) {
    const w = card.offsetWidth;
    const h = card.offsetHeight;
    card.style.left = `${Math.round(Math.max(6, Math.min(view.innerWidth - w - 6, rect.left)))}px`;
    card.style.top = `${Math.round(Math.max(6, Math.min(view.innerHeight - h - 6, rect.top)))}px`;
}

function _loreRefBoard_sbFollow(floating, place) {
    const view = floating.el.ownerDocument.defaultView;
    const step = () => {
        if (!floating.el.isConnected) return;
        const anchor = floating.anchor;
        if (anchor) {
            if (!anchor.isConnected) {
                const next = floating.reanchor?.();
                if (!next || next.ownerDocument !== floating.el.ownerDocument) return floating.close();
                floating.anchor = next;
                next.classList.add("is-menu-open");
            }
            if (!floating.anchor.getClientRects().length) return floating.close();
        }
        place();
        view.requestAnimationFrame(step);
    };
    view.requestAnimationFrame(step);
}

function _loreRefBoard_sbMenuItem(doc, iconCls, label, run, cls = "") {
    const row = _loreRefBoard_sbEl(doc, "div", `lrb-dropdown-option ${cls}`.trim());
    row.setAttribute("role", "menuitem");
    row.tabIndex = -1;
    row.append(_loreRefBoard_sbIcon(doc, iconCls), _loreRefBoard_sbEl(doc, "span", "", label));
    row.addEventListener("click", run);
    return row;
}

function _loreRefBoard_sbMenuRow(doc, scope, button) {
    const target = loreRefBoard_sbResolve(button);
    const row = _loreRefBoard_sbEl(doc, "div", "lrb-dropdown-option lrt-sb-row");
    row.setAttribute("role", "menuitem");
    row.tabIndex = -1;
    row.dataset.sbKey = loreRefBoard_sbKey(scope);
    row.dataset.sbId = button.id;
    row.draggable = true;
    row.title = loreRefBoard_sbTooltip(button, target);
    _loreRefBoard_sbStateClasses(row, loreRefBoard_sbState(button, target), target);
    const thumb = _loreRefBoard_sbEl(doc, "span", "lrt-sb-thumb");
    _loreRefBoard_sbFace(doc, thumb, button, target);
    const more = _loreRefBoard_sbEl(doc, "button", "lrt-sb-row-more");
    more.type = "button";
    more.title = _loreRefBoard_sbuL("Menu.More");
    more.setAttribute("aria-label", _loreRefBoard_sbuL("Menu.More"));
    more.append(_loreRefBoard_sbIcon(doc, "fa-ellipsis-vertical"));
    more.addEventListener("click", event => {
        event.stopPropagation();
        const r = more.getBoundingClientRect();
        loreRefBoard_sbButtonMenu({ x: r.left, y: r.bottom, doc }, scope, button.id);
    });
    row.append(thumb, _loreRefBoard_sbEl(doc, "span", "lrt-sb-row-name", loreRefBoard_sbName(button, target)), _loreRefBoard_sbEl(doc, "span", "lrt-sb-row-sub", loreRefBoard_sbShortState(button, target)), more);
    if (loreRefBoard_sbIsRunning(scope, button.id)) loreRefBoard_sbShowRunning(row, true);
    row.addEventListener("click", () => loreRefBoard_sbPress(scope, button.id));
    row.addEventListener("contextmenu", event => {
        event.preventDefault();
        event.stopPropagation();
        loreRefBoard_sbButtonMenu({ x: event.clientX, y: event.clientY, doc }, scope, button.id);
    });
    row.addEventListener("dragstart", event => _loreRefBoard_sbDragStart(event, scope, button, row));
    return row;
}

function _loreRefBoard_sbHeadIcon(doc, scope, info) {
    const box = _loreRefBoard_sbEl(doc, "span", "lrt-sb-menu-head-icon");
    if (scope.kind === "map") {
        box.append(_loreRefBoard_sbIcon(doc, "fa-image"));
        box.classList.add("is-map");
    } else if (scope.kind === "image") {
        const img = _loreRefBoard_sbEl(doc, "img");
        img.src = scope.src;
        img.alt = "";
        box.append(img);
    } else {
        const icon = info.pinData?.icon;
        box.style.color = info.pinData?.color || "#e74c3c";
        if (loreRefBoard_isSvgIcon(icon)) {
            const mask = _loreRefBoard_sbEl(doc, "span", "lrt-sb-menu-head-mask");
            const url = `url("${encodeURI(loreRefBoard_pinIconUrl(icon))}")`;
            mask.style.maskImage = url;
            mask.style.webkitMaskImage = url;
            box.append(mask);
        } else box.append(_loreRefBoard_sbEl(doc, "i", /^fa[\w -]*$/.test(String(icon ?? "")) ? icon : "fas fa-location-dot"));
    }
    return box;
}

function _loreRefBoard_sbGone(scope, info) {
    if (scope.kind === "map") return !info.tab;
    if (!info.pinData) return true;
    return scope.kind === "image" && !loreRefBoard_collectPinImages(info.pinData).includes(scope.src);
}

async function _loreRefBoard_sbRenderMenu(menu) {
    if (_loreRefBoard_sbMenu !== menu) return;
    const info = await loreRefBoard_sbDescribe(menu.scope);
    if (_loreRefBoard_sbMenu !== menu) return;
    if (_loreRefBoard_sbGone(menu.scope, info)) return loreRefBoard_sbCloseMenu();
    const doc = menu.doc;
    const card = menu.el;
    const focused = doc.activeElement && card.contains(doc.activeElement) ? doc.activeElement : null;
    const focusId = focused?.dataset?.sbId ?? null;
    const focusAction = focused?.dataset?.sbAction ?? null;

    const head = _loreRefBoard_sbEl(doc, "div", "lrt-sb-menu-head");
    const close = _loreRefBoard_sbEl(doc, "button", "lrt-sb-menu-close");
    close.type = "button";
    close.title = game.i18n.localize("lore-reference-board.Common.Close");
    close.setAttribute("aria-label", close.title);
    close.append(_loreRefBoard_sbIcon(doc, "fa-xmark"));
    close.addEventListener("click", () => loreRefBoard_sbCloseMenu());
    const kind = { map: "Menu.KindTab", pin: "Menu.KindPin", image: "Menu.KindImage" }[menu.scope.kind];
    head.append(_loreRefBoard_sbHeadIcon(doc, menu.scope, info), _loreRefBoard_sbEl(doc, "span", "lrt-sb-menu-title", info.where), _loreRefBoard_sbEl(doc, "span", "lrt-sb-menu-kind", _loreRefBoard_sbuL(kind)), close);

    const group = _loreRefBoard_sbEl(doc, "div", "lrb-dropdown-group");
    group.append(_loreRefBoard_sbIcon(doc, "fa-bolt"), doc.createTextNode(_loreRefBoard_sbuL("Menu.Switchboard")));
    const items = [head, group];
    const buttons = loreRefBoard_getButtons(menu.scope);
    if (!buttons.length) items.push(_loreRefBoard_sbEl(doc, "div", "lrt-sb-menu-empty", _loreRefBoard_sbuL("Menu.Empty")));
    for (const button of buttons) items.push(_loreRefBoard_sbMenuRow(doc, menu.scope, button));
    const add = _loreRefBoard_sbMenuItem(doc, "fa-plus", _loreRefBoard_sbuL("Menu.Add"), () => loreRefBoard_sbOpenPicker(add, menu.scope), "lrt-sb-row-add");
    add.dataset.sbAction = "add";
    items.push(add);
    const actions = menu.actions?.() ?? [];
    if (actions.length) items.push(_loreRefBoard_sbEl(doc, "div", "lrt-sb-menu-sep"));
    for (const action of actions) {
        const row = _loreRefBoard_sbMenuItem(doc, action.icon, action.label, () => {
            loreRefBoard_sbCloseMenu();
            action.run();
        }, `lrt-sb-action${action.danger ? " is-danger" : ""}`);
        row.dataset.sbAction = action.id;
        items.push(row);
    }
    card.replaceChildren(...items);
    menu.place();
    const again = focusId ? card.querySelector(`.lrt-sb-row[data-sb-id="${CSS.escape(focusId)}"]`)
        : focusAction ? card.querySelector(`[data-sb-action="${CSS.escape(focusAction)}"]`) : null;
    if (again) again.focus({ preventScroll: true });
    else if (focused) card.focus({ preventScroll: true });
}

function _loreRefBoard_sbMenuKeys(event) {
    const card = event.currentTarget;
    const items = [...card.querySelectorAll('[role="menuitem"]')];
    if (!items.length) return;
    const at = items.indexOf(card.ownerDocument.activeElement);
    const moves = { ArrowDown: at + 1, ArrowUp: at === -1 ? items.length - 1 : at - 1, Home: 0, End: items.length - 1 };
    if (event.key in moves) {
        event.preventDefault();
        items[(moves[event.key] + items.length) % items.length].focus();
    } else if ((event.key === "Enter" || event.key === " ") && at !== -1) {
        event.preventDefault();
        items[at].click();
    }
}

function loreRefBoard_sbOpenMenu(scope, { anchor = null, point = null, below = false, actions = null, reanchor = null } = {}) {
    loreRefBoard_sbCloseAll();
    const doc = anchor?.ownerDocument ?? point?.doc ?? document;
    _loreRefBoard_sbListen(doc);
    const card = _loreRefBoard_sbEl(doc, "div", "lrb-dropdown lrt-sb-floating lrt-sb-menu");
    card.setAttribute("role", "menu");
    card.tabIndex = -1;
    card.style.zIndex = String(_loreRefBoard_sbTopZ(doc));
    doc.body.append(card);
    _loreRefBoard_sbSnapshot();
    _loreRefBoard_sbCloseOnRelease = false;
    const view = doc.defaultView;
    const menu = { el: card, doc, scope, anchor, point, actions, reanchor, close: () => loreRefBoard_sbCloseMenu() };
    menu.place = () => {
        const w = card.offsetWidth;
        let left;
        let top;
        if (menu.anchor) {
            const r = menu.anchor.getBoundingClientRect();
            if (below) {
                left = r.left;
                top = r.bottom + 4;
            } else {
                left = r.right + 12;
                top = r.top - 10;
                if (left + w > view.innerWidth - 6) left = r.left - w - 12;
            }
        } else {
            left = menu.point.x + 4;
            top = menu.point.y - 4;
            if (left + w > view.innerWidth - 6) left = menu.point.x - w - 4;
        }
        _loreRefBoard_sbPlace(card, view, { left, top });
    };
    _loreRefBoard_sbMenu = menu;
    anchor?.classList.add("is-menu-open");
    loreRefBoard_sbBindDrop(card, () => menu.scope, ".lrt-sb-row", { vertical: true });
    card.addEventListener("keydown", _loreRefBoard_sbMenuKeys);
    menu.view = loreRefBoard_sbAddView({ alive: () => card.isConnected, render: () => _loreRefBoard_sbRenderMenu(menu) });
    _loreRefBoard_sbRenderMenu(menu).then(() => {
        if (_loreRefBoard_sbMenu !== menu) return;
        if (!card.contains(doc.activeElement)) card.focus({ preventScroll: true });
        _loreRefBoard_sbFollow(menu, menu.place);
    });
    return menu;
}

function loreRefBoard_sbCloseMenu() {
    const menu = _loreRefBoard_sbMenu;
    if (!menu) return;
    _loreRefBoard_sbMenu = null;
    loreRefBoard_sbRemoveView(menu.view);
    menu.anchor?.classList.remove("is-menu-open");
    menu.el.remove();
    loreRefBoard_sbClosePicker();
    loreRefBoard_sbCloseCtx();
}

function loreRefBoard_sbMenuOpenFor(scope) {
    return !!_loreRefBoard_sbMenu && loreRefBoard_sbKey(_loreRefBoard_sbMenu.scope) === loreRefBoard_sbKey(scope);
}

function loreRefBoard_sbTogglePop(bolt, scope, reanchor) {
    if (_loreRefBoard_sbPop && loreRefBoard_sbKey(_loreRefBoard_sbPop.scope) === loreRefBoard_sbKey(scope)) {
        loreRefBoard_sbClosePop();
        return;
    }
    loreRefBoard_sbCloseAll();
    const doc = bolt.ownerDocument;
    _loreRefBoard_sbListen(doc);
    const card = _loreRefBoard_sbEl(doc, "div", "lrb-dropdown lrt-sb-floating lrt-sb-pop");
    card.style.zIndex = String(_loreRefBoard_sbTopZ(doc));
    doc.body.append(card);
    _loreRefBoard_sbSnapshot();
    _loreRefBoard_sbCloseOnRelease = false;
    const view = doc.defaultView;
    const pop = { el: card, scope, anchor: bolt, reanchor, close: () => loreRefBoard_sbClosePop() };
    pop.place = () => {
        const r = pop.anchor.getBoundingClientRect();
        _loreRefBoard_sbPlace(card, view, { left: r.left, top: r.bottom + 4 });
    };
    const render = () => {
        const group = _loreRefBoard_sbEl(doc, "div", "lrb-dropdown-group");
        group.append(_loreRefBoard_sbIcon(doc, "fa-bolt"), doc.createTextNode(_loreRefBoard_sbuL("Menu.Switchboard")));
        const body = _loreRefBoard_sbEl(doc, "div", "lrt-sb-strip lrt-sb-pop-body");
        body.append(loreRefBoard_sbSquares(doc, scope));
        card.replaceChildren(group, body);
        pop.place();
    };
    _loreRefBoard_sbPop = pop;
    loreRefBoard_sbBindDrop(card, () => scope, ".lrt-sb-btn");
    pop.view = loreRefBoard_sbAddView({ alive: () => card.isConnected, render });
    render();
    loreRefBoard_sbChanged();
    _loreRefBoard_sbFollow(pop, pop.place);
}

function loreRefBoard_sbClosePop() {
    const pop = _loreRefBoard_sbPop;
    if (!pop) return;
    _loreRefBoard_sbPop = null;
    loreRefBoard_sbRemoveView(pop.view);
    pop.el.remove();
    loreRefBoard_sbClosePicker();
    loreRefBoard_sbCloseCtx();
    loreRefBoard_sbChanged();
}

function loreRefBoard_sbPopOpenFor(scope) {
    return !!_loreRefBoard_sbPop && loreRefBoard_sbKey(_loreRefBoard_sbPop.scope) === loreRefBoard_sbKey(scope);
}

function loreRefBoard_sbCloseAll() {
    loreRefBoard_sbCloseCtx();
    loreRefBoard_sbClosePicker();
    loreRefBoard_sbCloseMenu();
    loreRefBoard_sbClosePop();
}

function loreRefBoard_sbButtonMenu(point, scope, buttonId) {
    loreRefBoard_sbCloseCtx();
    loreRefBoard_sbClosePicker();
    const button = loreRefBoard_getButtons(scope).find(b => b.id === buttonId);
    if (!button) return;
    const doc = point.doc ?? document;
    _loreRefBoard_sbListen(doc);
    const target = loreRefBoard_sbResolve(button);
    const items = [{ icon: "fa-pen-to-square", label: _loreRefBoard_sbuL("Menu.EditButton"), run: () => loreRefBoard_sbEditButton(scope, buttonId) }];
    if (button.type === "Macro" && target && !target.packLink) items.push({ icon: "fa-code", label: _loreRefBoard_sbuL("Menu.EditMacro"), run: () => loreRefBoard_openWindow(target.sheet) });
    items.push({ icon: "fa-trash", label: _loreRefBoard_sbuL("Menu.RemoveButton"), danger: true, run: () => loreRefBoard_sbRemove(scope, buttonId) });
    const card = _loreRefBoard_sbEl(doc, "div", "lrb-dropdown lrt-sb-floating lrt-sb-ctx");
    card.setAttribute("role", "menu");
    card.tabIndex = -1;
    for (const item of items) {
        card.append(_loreRefBoard_sbMenuItem(doc, item.icon, item.label, () => {
            loreRefBoard_sbCloseCtx();
            item.run();
        }, item.danger ? "is-danger" : ""));
    }
    card.addEventListener("keydown", _loreRefBoard_sbMenuKeys);
    card.style.zIndex = String(_loreRefBoard_sbTopZ(doc) + 2);
    doc.body.append(card);
    _loreRefBoard_sbPlace(card, doc.defaultView, { left: point.x + 2, top: point.y + 2 });
    _loreRefBoard_sbCtx = { el: card };
    card.focus({ preventScroll: true });
}

function loreRefBoard_sbCloseCtx() {
    if (!_loreRefBoard_sbCtx) return;
    _loreRefBoard_sbCtx.el.remove();
    _loreRefBoard_sbCtx = null;
}

const _loreRefBoard_SB_PICKER_CAP = 100;

function _loreRefBoard_sbWorldRows() {
    const sounds = [...game.playlists].flatMap(p => [...p.sounds]);
    return [...game.macros, ...game.tables, ...game.playlists, ...sounds, ...game.scenes].map(target => ({
        ...loreRefBoard_sbLinkTo(target),
        image: loreRefBoard_sbImage({ type: target.documentName }, target),
        note: target.documentName === "PlaylistSound" ? target.parent?.name ?? "" : "",
    }));
}

function _loreRefBoard_sbPackRows(pack) {
    return loreRefBoard_sbPackEntries(pack).map(entry => ({
        uuid: entry.uuid,
        type: entry.type,
        name: entry.name,
        pack: pack.title,
        packId: pack.collection,
        image: (entry.type === "Scene" ? entry.thumb : entry.img) || null,
        note: pack.title,
    }));
}

function _loreRefBoard_sbOriginal(target) {
    const uuid = loreRefBoard_sbOrigin(target);
    const ref = uuid ? loreRefBoard_sbPackRef({ uuid, type: target.documentName }) : null;
    if (!ref || loreRefBoard_sbPackProblem(ref)) return null;
    return { uuid, type: target.documentName, name: ref.pack.index.get(ref.id).name ?? target.name, pack: ref.pack.title };
}

async function _loreRefBoard_sbPreviewBody(doc, target, choose) {
    const el = (tag, cls, text) => _loreRefBoard_sbEl(doc, tag, cls, text);
    const body = el("div", "lrt-sb-preview-body");
    const rich = async html => {
        if (!html) return;
        const box = el("div", "lrt-sb-preview-text");
        box.innerHTML = await loreRefBoard_textEditorImpl().enrichHTML(html, { secrets: target.isOwner, relativeTo: target });
        body.append(box);
    };
    if (target.documentName === "Macro") body.append(el("pre", "lrt-sb-preview-code", target.command ?? ""));
    if (target.documentName === "Scene") {
        const src = loreRefBoard_getSceneThumb(target);
        if (src) {
            const img = el("img", "lrt-sb-preview-thumb");
            img.addEventListener("error", () => img.remove(), { once: true });
            img.src = src;
            img.alt = "";
            body.append(img);
        }
    }
    if (target.documentName === "PlaylistSound") {
        body.append(el("p", "lrt-sb-preview-line", _loreRefBoard_sbuF("Picker.InPlaylist", { playlist: target.parent?.name ?? "" })));
        await rich(target.description);
    }
    if (target.documentName === "RollTable") {
        await rich(target.description);
        const how = el("p", "lrt-sb-preview-line");
        if (target.formula) how.append(el("code", "", target.formula), " ");
        how.append(_loreRefBoard_sbuL(target.replacement ? "Picker.TableRepeat" : "Picker.TableOnce"));
        body.append(how);
        const results = [...target.results].sort((a, b) => (a.range?.[0] ?? 0) - (b.range?.[0] ?? 0));
        const list = el("ul", "lrt-sb-preview-list");
        for (const result of results.slice(0, 12)) {
            const [lo, hi] = result.range ?? [];
            const item = el("li");
            const text = el("span");
            text.innerHTML = await loreRefBoard_enrichedLine(loreRefBoard_tableResultText(result), result, target.isOwner);
            item.append(el("span", "lrt-sb-preview-range", lo === hi ? String(lo ?? "") : `${lo}-${hi}`), text);
            list.append(item);
        }
        body.append(list);
        if (results.length > 12) body.append(el("p", "lrt-sb-preview-line", _loreRefBoard_sbuF("Picker.MoreResults", { count: results.length - 12 })));
    }
    if (target.documentName === "Playlist") {
        await rich(target.description);
        const sounds = [...target.sounds].sort((a, b) => a.name.localeCompare(b.name, game.i18n.lang));
        const look = loreRefBoard_SB_LOOK.PlaylistSound;
        if (sounds.length) {
            const head = el("div", "lrb-dropdown-group");
            head.style.setProperty("--lrb-dd-tone", look.color);
            head.append(_loreRefBoard_sbIcon(doc, look.icon), _loreRefBoard_sbuL("Picker.Group.PlaylistSound"));
            body.append(head);
        }
        for (const sound of sounds) {
            const row = el("div", "lrb-dropdown-option");
            row.setAttribute("role", "option");
            row.tabIndex = 0;
            row.style.setProperty("--lrt-type-c", look.color);
            row.append(_loreRefBoard_sbIcon(doc, `${look.icon} lrt-sb-icon`), el("span", "lrt-sb-picker-name", sound.name));
            row.addEventListener("click", () => choose(loreRefBoard_sbLinkTo(sound)));
            row.addEventListener("keydown", event => { if (event.key === "Enter") row.click(); });
            body.append(row);
        }
    }
    return body;
}

function loreRefBoard_sbOpenPicker(anchor, scope, { onPick = null, show = null } = {}) {
    if (_loreRefBoard_sbPicker?.anchor === anchor) {
        loreRefBoard_sbClosePicker();
        return;
    }
    loreRefBoard_sbClosePicker();
    loreRefBoard_sbCloseCtx();
    const doc = anchor.ownerDocument;
    const view = doc.defaultView;
    _loreRefBoard_sbListen(doc);
    const el = (tag, cls, text) => _loreRefBoard_sbEl(doc, tag, cls, text);
    const byName = (a, b) => a.name.localeCompare(b.name, game.i18n.lang);
    const number = n => n.toLocaleString(game.i18n.lang);
    const card = el("div", "lrb-dropdown lrt-sb-floating lrt-sb-picker");
    const picker = { el: card, anchor };
    const rows = { world: _loreRefBoard_sbWorldRows().sort(byName), packs: null };
    let tab = "world";
    let loading = 0;
    let listTop = 0;
    let shown = null;

    const place = () => {
        const r = anchor.getBoundingClientRect();
        const w = card.offsetWidth;
        const h = card.offsetHeight;
        const frame = onPick ? anchor.closest(".application")?.getBoundingClientRect() : null;
        if (frame && frame.right + 8 + w <= view.innerWidth - 6) return _loreRefBoard_sbPlace(card, view, { left: frame.right + 8, top: frame.top });
        if (frame && frame.left - 8 - w >= 6) return _loreRefBoard_sbPlace(card, view, { left: frame.left - 8 - w, top: frame.top });
        _loreRefBoard_sbPlace(card, view, { left: r.left, top: r.top - h - 6 > 6 ? r.top - h - 6 : r.bottom + 6 });
    };
    const there = () => new Set(onPick ? [] : loreRefBoard_getButtons(scope).map(b => b.uuid));
    const pick = link => {
        loreRefBoard_sbClosePicker();
        if (onPick) onPick({ uuid: link.uuid, type: link.type, name: link.name, pack: link.pack ?? "" });
        else loreRefBoard_sbAddButton(scope, link);
    };

    const tabs = el("div", "lrt-sb-picker-tabs");
    tabs.setAttribute("role", "tablist");
    const tabButtons = ["world", "packs"].map(id => {
        const button = el("button", "lrt-sb-picker-tab", _loreRefBoard_sbuL(id === "world" ? "Picker.TabWorld" : "Picker.TabPacks"));
        button.type = "button";
        button.dataset.tab = id;
        button.setAttribute("role", "tab");
        button.addEventListener("click", () => setTab(id));
        button.addEventListener("keydown", event => {
            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
            event.preventDefault();
            const other = id === "world" ? "packs" : "world";
            setTab(other);
            tabButtons.find(b => b.dataset.tab === other).focus();
        });
        tabs.append(button);
        return button;
    });

    const browse = el("div", "lrt-sb-picker-browse");
    const search = el("div", "lrt-sb-picker-search");
    const input = el("input");
    input.type = "search";
    input.placeholder = _loreRefBoard_sbuL("Picker.Search");
    input.setAttribute("aria-label", input.placeholder);
    search.append(input);
    const filters = el("div", "lrt-sb-picker-filters");
    const select = (label, options) => {
        const node = el("select");
        node.setAttribute("aria-label", label);
        for (const [value, text] of options) node.append(Object.assign(el("option", "", text), { value }));
        node.addEventListener("change", () => {
            list.scrollTop = 0;
            draw();
        });
        filters.append(node);
        return node;
    };
    const packSelect = select(_loreRefBoard_sbuL("Picker.Pack"), [["all", _loreRefBoard_sbuL("Picker.AllPacks")]]);
    const typeSelect = select(_loreRefBoard_sbuL("Picker.Type"), [["all", _loreRefBoard_sbuL("Picker.AllTypes")], ...loreRefBoard_SWITCHBOARD_TYPES.map(type => [type, _loreRefBoard_sbuL(`Picker.Group.${type}`)])]);
    const list = el("div", "lrt-sb-picker-list");
    list.setAttribute("role", "listbox");
    const foot = el("div", "lrt-sb-picker-foot");
    browse.append(search, filters, list, foot);
    const pane = el("div", "lrt-sb-picker-preview");
    pane.hidden = true;

    const create = el("div", "lrb-dropdown-option lrt-sb-new");
    create.setAttribute("role", "option");
    create.tabIndex = -1;
    const createLabel = el("span", "", _loreRefBoard_sbuL("Picker.NewMacro"));
    create.append(_loreRefBoard_sbIcon(doc, "fa-plus lrt-sb-icon"), createLabel);
    create.addEventListener("click", () => {
        const name = input.value.trim();
        loreRefBoard_sbClosePicker();
        loreRefBoard_sbNewMacro(scope, name);
    });

    const rowNode = (entry, added) => {
        const look = loreRefBoard_SB_LOOK[entry.type];
        const row = el("div", "lrb-dropdown-option");
        row.setAttribute("role", "option");
        row.tabIndex = -1;
        row.dataset.uuid = entry.uuid;
        row.style.setProperty("--lrt-type-c", look.color);
        if (entry.image) {
            const img = _loreRefBoard_sbFallback(el("img"), look.icon);
            img.src = entry.image;
            img.alt = "";
            img.loading = "lazy";
            row.append(img);
        } else row.append(_loreRefBoard_sbIcon(doc, `${look.icon} lrt-sb-icon`));
        row.append(el("span", "lrt-sb-picker-name", entry.name));
        const note = entry.packId && entry.type !== "PlaylistSound" && packSelect.value !== "all" ? "" : entry.note;
        row.classList.toggle("is-there", added);
        row.append(el("span", "lrb-dropdown-note", added ? _loreRefBoard_sbuL("Picker.Added") : note));
        const eye = el("button", "lrt-sb-picker-eye");
        eye.type = "button";
        eye.tabIndex = -1;
        eye.title = _loreRefBoard_sbuL("Picker.Preview");
        eye.setAttribute("aria-label", eye.title);
        eye.append(_loreRefBoard_sbIcon(doc, "fa-eye"));
        eye.addEventListener("click", event => {
            event.stopPropagation();
            preview(entry);
        });
        row.append(eye);
        row.addEventListener("click", () => pick(entry));
        return row;
    };

    const draw = () => {
        const q = input.value.trim().toLowerCase();
        const added = there();
        const focused = list.contains(doc.activeElement) ? doc.activeElement.dataset.uuid : null;
        const found = (rows[tab] ?? []).filter(e => (typeSelect.value === "all" || e.type === typeSelect.value)
            && (tab === "world" || packSelect.value === "all" || e.packId === packSelect.value)
            && (!q || `${e.name} ${e.note}`.toLowerCase().includes(q)));
        const nodes = tab === "world" && !onPick ? [create] : [];
        let drawn = 0;
        for (const type of loreRefBoard_SWITCHBOARD_TYPES) {
            const own = found.filter(e => e.type === type);
            if (!own.length) continue;
            const look = loreRefBoard_SB_LOOK[type];
            const head = el("div", "lrb-dropdown-group");
            head.style.setProperty("--lrb-dd-tone", look.color);
            head.append(_loreRefBoard_sbIcon(doc, look.icon), _loreRefBoard_sbuL(`Picker.Group.${type}`));
            const some = tab === "packs" ? own.slice(0, _loreRefBoard_SB_PICKER_CAP) : own;
            head.append(el("span", "lrb-dropdown-count", some.length < own.length ? _loreRefBoard_sbuF("Picker.GroupCount", { shown: number(some.length), total: number(own.length) }) : number(own.length)));
            const section = el("div", "lrb-dropdown-section");
            section.append(head, ...some.map(entry => rowNode(entry, added.has(entry.uuid))));
            nodes.push(section);
            drawn += some.length;
        }
        if (!found.length && !loading && (q || tab === "packs")) nodes.push(el("div", "lrt-sb-picker-empty", _loreRefBoard_sbuL("Picker.Nothing")));
        list.replaceChildren(...nodes);
        createLabel.textContent = q ? _loreRefBoard_sbuF("Picker.NewMacroNamed", { name: input.value.trim() }) : _loreRefBoard_sbuL("Picker.NewMacro");
        foot.textContent = "";
        if (loading) foot.textContent = game.i18n.localize("lore-reference-board.Common.Loading");
        else if (drawn < found.length) foot.textContent = _loreRefBoard_sbuF("Picker.More", { shown: number(drawn), total: number(found.length) });
        if (focused) list.querySelector(`[data-uuid="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
    };

    const loadPacks = async () => {
        const packs = loreRefBoard_sbPacks();
        rows.packs = packs.flatMap(_loreRefBoard_sbPackRows).sort(byName);
        for (const pack of packs) packSelect.append(Object.assign(el("option", "", pack.title), { value: pack.collection }));
        const music = packs.filter(pack => pack.documentName === "Playlist");
        loading = music.length;
        for (const pack of music) {
            try {
                const sounds = await loreRefBoard_sbPackSounds(pack);
                rows.packs.push(...sounds.map(sound => ({ ...sound, pack: pack.title, packId: pack.collection, image: null })));
                rows.packs.sort(byName);
            } catch (err) {
                console.error(`[lore-reference-board] reading the sounds in ${pack.collection} failed:`, err);
            }
            loading--;
            if (_loreRefBoard_sbPicker !== picker) return;
            if (pane.hidden) draw();
        }
    };

    const setTab = id => {
        tab = id;
        for (const button of tabButtons) {
            const on = button.dataset.tab === id;
            button.classList.toggle("active", on);
            button.setAttribute("aria-selected", String(on));
            button.tabIndex = on ? 0 : -1;
        }
        packSelect.hidden = id !== "packs";
        if (id === "packs" && !rows.packs) loadPacks();
        list.scrollTop = 0;
        draw();
    };

    const back = uuid => {
        shown = null;
        pane.hidden = true;
        browse.hidden = false;
        draw();
        list.scrollTop = listTop;
        const row = uuid ? list.querySelector(`[data-uuid="${CSS.escape(uuid)}"]`) : null;
        (row ?? input).focus({ preventScroll: true });
        place();
    };

    const preview = async entry => {
        const token = shown = {};
        if (!browse.hidden) listTop = list.scrollTop;
        browse.hidden = true;
        pane.hidden = false;
        const leave = el("button", "lrt-sb-picker-back");
        leave.type = "button";
        leave.append(_loreRefBoard_sbIcon(doc, "fa-chevron-left"), _loreRefBoard_sbuL("Picker.Back"));
        leave.addEventListener("click", () => back(entry.uuid));
        const type = loreRefBoard_sbTypeLabel(entry.type);
        const sub = entry.pack ? _loreRefBoard_sbuF("Edit.FromPack", { type, pack: entry.pack }) : type;
        const head = el("div", "lrt-sb-preview-head");
        head.append(el("span", "lrt-sb-preview-name", entry.name), el("span", "lrt-sb-preview-sub", sub));
        let body = el("div", "lrt-sb-preview-body");
        body.append(el("p", "lrt-sb-picker-empty", game.i18n.localize("lore-reference-board.Common.Loading")));
        const foot = el("div", "lrt-sb-preview-foot");
        pane.replaceChildren(leave, head, body, foot);
        place();
        leave.focus({ preventScroll: true });

        let target = null;
        try { target = await fromUuid(entry.uuid); } catch { target = null; }
        const stale = () => _loreRefBoard_sbPicker !== picker || shown !== token;
        if (stale()) return;
        if (target?.documentName !== entry.type) {
            body.replaceChildren(el("p", "lrt-sb-picker-empty", _loreRefBoard_sbuL("Picker.Gone")));
            return;
        }
        const filled = await _loreRefBoard_sbPreviewBody(doc, target, pick);
        if (stale()) return;
        body.replaceWith(filled);
        body = filled;

        const link = { uuid: entry.uuid, type: entry.type, name: target.name, pack: entry.pack ?? "" };
        const original = link.pack ? null : _loreRefBoard_sbOriginal(target);
        const copies = loreRefBoard_sbNeedsCopy(target.documentName === "PlaylistSound" ? target.parent : target);
        const hint = el("p", "lrt-sb-preview-hint");
        const use = el("button", "lrt-sb-preview-use");
        use.type = "button";
        let swap = null;
        const chosen = () => swap?.checked ? original : link;
        const sync = () => {
            const added = there().has(chosen().uuid);
            use.disabled = added;
            use.textContent = _loreRefBoard_sbuL(added ? "Picker.Added" : onPick ? "Picker.Use" : "Picker.Add");
            hint.textContent = "";
            if (chosen().pack) hint.textContent = _loreRefBoard_sbuL(copies ? "Picker.HintCopy" : "Picker.HintPack");
            else if (original) hint.textContent = _loreRefBoard_sbuL("Picker.HintWorld");
            hint.hidden = !hint.textContent;
        };
        if (original) {
            const label = el("label", "lrt-sb-preview-original");
            swap = el("input");
            swap.type = "checkbox";
            swap.addEventListener("change", sync);
            label.append(swap, el("span", "", _loreRefBoard_sbuF("Picker.Original", { pack: original.pack })));
            foot.append(label);
        }
        use.addEventListener("click", () => pick(chosen()));
        foot.append(hint, use);
        sync();
        place();
    };

    card.addEventListener("keydown", event => {
        if (!pane.hidden) return;
        const options = [...list.querySelectorAll('[role="option"]')];
        const at = options.indexOf(doc.activeElement);
        if (event.target !== input && at === -1) return;
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            const next = event.key === "ArrowDown" ? at + 1 : at - 1;
            if (next < 0) input.focus();
            else options[Math.min(next, options.length - 1)]?.focus();
        } else if (event.key === "ArrowRight" && at !== -1 && options[at].dataset.uuid) {
            event.preventDefault();
            options[at].querySelector(".lrt-sb-picker-eye").click();
        } else if (event.key === "Enter") {
            event.preventDefault();
            const pickAt = at === -1 ? (options.find(o => o.dataset.uuid) ?? options[0]) : options[at];
            pickAt?.click();
        }
    });
    input.addEventListener("input", () => {
        list.scrollTop = 0;
        draw();
    });

    card.append(tabs, browse, pane);
    card.style.zIndex = String(_loreRefBoard_sbTopZ(doc) + 1);
    doc.body.append(card);
    anchor.classList.add("is-open");
    _loreRefBoard_sbPicker = picker;
    setTab(show && loreRefBoard_sbInPack(show.uuid) ? "packs" : "world");
    place();
    if (show) preview(show);
    else input.focus({ preventScroll: true });
}

function loreRefBoard_sbClosePicker() {
    const picker = _loreRefBoard_sbPicker;
    if (!picker) return;
    _loreRefBoard_sbPicker = null;
    picker.anchor.classList.remove("is-open");
    picker.el.remove();
}

function _loreRefBoard_sbLinkHtml(link) {
    const esc = loreRefBoard_escapeHtml;
    const target = loreRefBoard_sbResolve(link);
    const ref = loreRefBoard_sbPackRef(link);
    const look = loreRefBoard_SB_LOOK[link.type];
    const img = loreRefBoard_sbImage(link, target);
    const face = img ? `<img src="${esc(img)}" alt="">` : `<i class="fas ${look.icon} lrt-sb-icon"></i>`;
    const type = loreRefBoard_sbTypeLabel(link.type);
    const pack = loreRefBoard_sbPackLabel(link, ref);
    const problem = ref ? loreRefBoard_sbPackProblem(ref) : null;
    const subs = [];
    if (problem) subs.push(_loreRefBoard_sbuF(`Edit.${problem}`, { pack }));
    else if (target) subs.push(ref ? _loreRefBoard_sbuF("Edit.FromPack", { type, pack }) : type);
    if (target?.away) subs.push(_loreRefBoard_sbuL("Edit.UsingCopy"));
    if (!target) subs.push(_loreRefBoard_sbuL("Edit.Missing"));
    const edit = target && !target.packLink && link.type === "Macro"
        ? `<button type="button" class="lrt-sb-link-edit"><i class="fas fa-code"></i> ${esc(_loreRefBoard_sbuL("Menu.EditMacro"))}</button>` : "";
    return `<span class="lrt-sb-thumb" style="--lrt-type-c:${look.color}">${face}</span>
        <span class="lrt-sb-link-text"><span class="lrt-sb-link-name">${esc(target?.name ?? link.name ?? "")}</span>${subs.map(sub => `<span class="lrt-sb-link-sub">${esc(sub)}</span>`).join("")}</span>${edit}`;
}

async function loreRefBoard_sbEditButton(scope, buttonId) {
    const esc = loreRefBoard_escapeHtml;
    const button = loreRefBoard_getButtons(scope).find(b => b.id === buttonId);
    if (!button) return;
    let link = { uuid: button.uuid, type: button.type, name: button.name, pack: button.pack ?? "" };
    let root = null;
    const uid = foundry.utils.randomID();
    const content = `<div class="lrt-sb-form">
        <div>
          <label class="lrt-sb-label" for="lrt-sb-name-${uid}">${esc(_loreRefBoard_sbuL("Edit.Name"))}</label>
          <input type="text" id="lrt-sb-name-${uid}" name="sbLabel" value="${esc(button.label)}" />
        </div>
        <div>
          <span class="lrt-sb-label">${esc(_loreRefBoard_sbuL("Edit.LinkedTo"))}</span>
          <div class="lrt-sb-link" id="lrt-sb-link-${uid}"></div>
          <div class="lrt-sb-link-tools">
            <button type="button" class="lrt-sb-link-change"><i class="fas fa-right-left"></i> ${esc(_loreRefBoard_sbuL("Edit.Change"))}</button>
            <button type="button" class="lrt-sb-link-preview"><i class="fas fa-eye"></i> ${esc(_loreRefBoard_sbuL("Picker.Preview"))}</button>
          </div>
          <p class="lrt-sb-hint">${esc(_loreRefBoard_sbuL("Edit.LinkHint"))}</p>
        </div>
        <div class="lrt-sb-check">
          <input type="checkbox" id="lrt-sb-ask-${uid}" name="sbAsk"${button.ask ? " checked" : ""} />
          <div>
            <label class="lrt-sb-label" for="lrt-sb-ask-${uid}">${esc(_loreRefBoard_sbuL("Edit.AskFirst"))}</label>
            <p class="lrt-sb-hint">${esc(_loreRefBoard_sbuL("Edit.AskHint"))}</p>
          </div>
        </div>
      </div>`;
    const result = await loreRefBoard_Dialog.wait({
        window: { title: _loreRefBoard_sbuL("Edit.Title") },
        classes: ["lore-rb-dialog", "lrt-sb-dialog"],
        position: { width: 440 },
        content,
        buttons: [
            {
                action: "save",
                label: game.i18n.localize("lore-reference-board.Common.Save"),
                default: true,
                callback: (_event, btn) => {
                    const form = btn.closest("dialog")?.querySelector("form")?.elements;
                    return { action: "save", label: (form?.sbLabel?.value ?? "").trim(), ask: !!form?.sbAsk?.checked };
                },
            },
            { action: "cancel", label: game.i18n.localize("lore-reference-board.Common.Cancel"), callback: () => "cancel" },
            { action: "remove", label: _loreRefBoard_sbuL("Edit.Remove"), callback: () => ({ action: "remove" }) },
        ],
        rejectClose: false,
        render: (_event, arg) => {
            root = loreRefBoard_dialogRoot(arg);
            const zone = root?.querySelector(`#lrt-sb-link-${uid}`);
            if (!zone || zone.dataset.lrbBound) return;
            zone.dataset.lrbBound = "1";
            const change = root.querySelector(".lrt-sb-link-change");
            const look = root.querySelector(".lrt-sb-link-preview");
            const paint = () => {
                const target = loreRefBoard_sbResolve(link);
                zone.classList.toggle("is-missing", !target);
                zone.classList.toggle("is-away", !!target?.away);
                zone.innerHTML = _loreRefBoard_sbLinkHtml(link);
                const face = zone.querySelector(".lrt-sb-thumb img");
                if (face) _loreRefBoard_sbFallback(face, loreRefBoard_SB_LOOK[link.type].icon);
                zone.querySelector(".lrt-sb-link-edit")?.addEventListener("click", () => {
                    const macro = loreRefBoard_sbResolve(link);
                    if (macro) loreRefBoard_openWindow(macro.sheet);
                });
                look.disabled = !target || !!target.away;
                const label = zone.closest("form")?.elements?.sbLabel;
                if (label) label.placeholder = target?.name ?? link.name ?? "";
            };
            const relink = next => {
                link = next;
                paint();
            };
            paint();
            change.addEventListener("click", () => loreRefBoard_sbOpenPicker(change, scope, { onPick: relink }));
            look.addEventListener("click", () => loreRefBoard_sbOpenPicker(look, scope, { onPick: relink, show: link }));
            let depth = 0;
            zone.addEventListener("dragenter", ev => { ev.preventDefault(); depth++; zone.classList.add("is-drop"); });
            zone.addEventListener("dragleave", () => { depth = Math.max(0, depth - 1); if (!depth) zone.classList.remove("is-drop"); });
            zone.addEventListener("dragover", ev => ev.preventDefault());
            zone.addEventListener("drop", async ev => {
                ev.preventDefault();
                depth = 0;
                zone.classList.remove("is-drop");
                const found = await loreRefBoard_sbDocFromDrop(loreRefBoard_getDragEventData(ev));
                if (found.error) {
                    ui.notifications.warn(loreRefBoard_sbDropWarning(found));
                    return;
                }
                relink(loreRefBoard_sbLinkTo(found.doc));
            });
        },
    });
    if (root && _loreRefBoard_sbPicker && root.contains(_loreRefBoard_sbPicker.anchor)) loreRefBoard_sbClosePicker();
    if (result?.action === "remove") {
        await loreRefBoard_sbRemove(scope, buttonId);
        return;
    }
    if (result?.action !== "save") return;
    const list = loreRefBoard_getButtons(scope);
    const index = list.findIndex(b => b.id === buttonId);
    if (index === -1) {
        ui.notifications.warn(_loreRefBoard_sbuL("ButtonGone"));
        return;
    }
    const clash = list.find(b => b.id !== buttonId && b.uuid === link.uuid);
    if (clash) {
        const where = (await loreRefBoard_sbDescribe(scope)).where;
        ui.notifications.info(_loreRefBoard_sbuF("Already", { name: esc(loreRefBoard_sbName(clash)), where: esc(where) }));
        link = { uuid: list[index].uuid, type: list[index].type, name: list[index].name, pack: list[index].pack ?? "" };
    }
    list[index] = { ...list[index], ...link, label: result.label, ask: result.ask };
    await loreRefBoard_saveButtons(scope, list);
    loreRefBoard_sbChanged();
}

function loreRefBoard_sbMountMapStrip(app, root, tab) {
    const viewport = root.querySelector(".lr-map-viewport");
    if (!viewport) return;
    const doc = viewport.ownerDocument;
    viewport.querySelector(":scope > .lrt-sb-strip")?.remove();
    const scope = { kind: "map", tabId: tab.id };
    const strip = _loreRefBoard_sbEl(doc, "div", "lrt-sb-strip lrt-sb-map");
    viewport.append(strip);
    let closing = null;
    const open = async on => {
        clearTimeout(closing);
        await loreRefBoard_setMapSwitchboardOpen(tab.id, on);
        render();
    };
    const bolt = folded => {
        const count = loreRefBoard_getButtons(scope).length;
        const node = _loreRefBoard_sbEl(doc, "button", "lrt-sb-bolt");
        node.type = "button";
        if (!folded) node.append(_loreRefBoard_sbIcon(doc, "fa-chevron-left lrt-sb-fold"));
        node.append(_loreRefBoard_sbIcon(doc, "fa-bolt lrt-sb-bolt-icon"));
        if (folded && count) node.append(_loreRefBoard_sbEl(doc, "span", "lrt-sb-count", String(count)));
        node.title = folded ? `${_loreRefBoard_sbuF("Strip.Title", { name: tab.name ?? "" })}\n${_loreRefBoard_sbCount(count)}` : _loreRefBoard_sbuL("Strip.Fold");
        node.setAttribute("aria-label", node.title.split("\n")[0]);
        node.setAttribute("aria-expanded", String(!folded));
        node.addEventListener("click", event => {
            event.preventDefault();
            if (folded) return open(true);
            strip.classList.remove("is-opening");
            if (doc.body.classList.contains("lrb-calm")) return open(false);
            strip.classList.add("is-closing");
            closing = setTimeout(() => open(false), 150);
        });
        return node;
    };
    const render = () => {
        const folded = !loreRefBoard_isMapSwitchboardOpen(tab.id);
        if (strip.classList.contains("is-folded") && !folded) strip.classList.add("is-opening");
        if (!strip.classList.contains("is-closing") || folded) strip.classList.remove("is-closing");
        strip.classList.toggle("is-folded", folded);
        strip.replaceChildren(bolt(folded));
        if (!folded) strip.append(loreRefBoard_sbSquares(doc, scope));
    };
    strip.classList.add("is-folded");
    strip.addEventListener("animationend", () => strip.classList.remove("is-opening"));
    loreRefBoard_sbBindDrop(strip, () => scope, ".lrt-sb-btn", { onDropped: added => { if (added && !loreRefBoard_isMapSwitchboardOpen(tab.id)) open(true); } });
    const view = loreRefBoard_sbAddView({ alive: () => strip.isConnected, render });
    app.onTeardown(() => loreRefBoard_sbRemoveView(view), app._renderGen);
    render();
}

function loreRefBoard_sbPinBadge(pinEl, pinId) {
    pinEl.querySelector(":scope > .lrt-pin-sb")?.remove();
    const count = loreRefBoard_getButtons({ kind: "pin", pinId }).length;
    if (!count) return;
    const badge = _loreRefBoard_sbEl(pinEl.ownerDocument, "span", "lrt-pin-sb", String(count));
    pinEl.append(badge);
}

function loreRefBoard_sbWatchPinBadges(app, root) {
    const wrap = root.querySelector("#lr-map-wrap");
    if (!wrap) return;
    const view = loreRefBoard_sbAddView({
        alive: () => wrap.isConnected,
        render: () => { for (const pin of wrap.querySelectorAll(".lr-pin[data-pinid]")) loreRefBoard_sbPinBadge(pin, pin.dataset.pinid); },
    });
    app.onTeardown(() => loreRefBoard_sbRemoveView(view), app._renderGen);
}

function loreRefBoard_sbMountGallery(app, root, { pinId, tabId, pinName = () => "", imageActions }) {
    const doc = root.ownerDocument;
    const scope = { kind: "pin", tabId, pinId };
    const addFolder = root.querySelector("#pg-add-folder");
    if (addFolder) {
        root.querySelector(".lrt-sb-gallery-btn")?.remove();
        const bolt = _loreRefBoard_sbEl(doc, "button", "pg-icon-btn lrt-sb-gallery-btn");
        bolt.type = "button";
        addFolder.after(bolt);
        bolt.addEventListener("click", event => {
            event.preventDefault();
            loreRefBoard_sbTogglePop(bolt, scope, () => app.element?.querySelector(".lrt-sb-gallery-btn") ?? null);
        });
        loreRefBoard_sbDropTarget(bolt, () => scope, {
            onAdded: () => { if (!loreRefBoard_sbPopOpenFor(scope)) loreRefBoard_sbTogglePop(bolt, scope, () => app.element?.querySelector(".lrt-sb-gallery-btn") ?? null); },
        });
        const draw = () => {
            const count = loreRefBoard_getButtons(scope).length;
            const open = loreRefBoard_sbPopOpenFor(scope);
            bolt.classList.toggle("active", open);
            bolt.replaceChildren(_loreRefBoard_sbIcon(doc, "fa-bolt"));
            if (!open && count) bolt.append(_loreRefBoard_sbEl(doc, "span", "lrt-sb-count", String(count)));
            const name = pinName();
            const title = name ? _loreRefBoard_sbuF("Strip.Title", { name }) : _loreRefBoard_sbuL("Strip.PinTitle");
            bolt.title = open ? _loreRefBoard_sbuL("Strip.Close") : `${title}\n${_loreRefBoard_sbCount(count)}`;
            bolt.setAttribute("aria-label", bolt.title.split("\n")[0]);
            bolt.setAttribute("aria-expanded", String(open));
        };
        draw();
        loreRefBoard_sbAddView({ alive: () => bolt.isConnected, render: draw });
    }

    const thumbs = () => [...root.querySelectorAll(".pg-thumb[data-src]")];
    const badges = () => {
        for (const img of thumbs()) {
            const src = img.dataset.src;
            const wrap = img.closest(".pg-thumb-wrap");
            const count = loreRefBoard_getButtons({ kind: "image", tabId, pinId, src }).length;
            wrap?.querySelector(":scope > .pg-thumb-sb")?.remove();
            img.title = `${src}\n${count ? (count === 1 ? _loreRefBoard_sbuL("Thumb.TipOne") : _loreRefBoard_sbuF("Thumb.TipMany", { count })) : _loreRefBoard_sbuL("Thumb.Tip")}`;
            if (!count || !wrap) continue;
            const badge = _loreRefBoard_sbEl(doc, "span", "pg-thumb-sb");
            badge.append(_loreRefBoard_sbIcon(doc, "fa-bolt"), _loreRefBoard_sbEl(doc, "span", "", String(count)));
            wrap.append(badge);
        }
    };
    for (const img of thumbs()) {
        img.addEventListener("contextmenu", event => {
            event.preventDefault();
            event.stopPropagation();
            const src = img.dataset.src;
            const folderId = img.closest(".pg-folder-section")?.dataset.folderid ?? null;
            loreRefBoard_sbOpenMenu({ kind: "image", tabId, pinId, src }, {
                point: { x: event.clientX, y: event.clientY, doc },
                actions: () => imageActions(src, folderId),
            });
        });
    }
    badges();
    const content = root.querySelector(".pg-split") ?? root;
    loreRefBoard_sbAddView({ alive: () => content.isConnected, render: badges });
}

function loreRefBoard_sbMountViewer(root, { pinId, tabId, src }) {
    const meta = root.querySelector(".piv-meta");
    if (!meta || !pinId) return;
    const doc = root.ownerDocument;
    const scope = { kind: "image", tabId, pinId, src };
    root.querySelectorAll(".piv-actor-row, .piv-sb").forEach(n => n.remove());
    const actorRow = _loreRefBoard_sbEl(doc, "div", "piv-meta-row piv-actor-row");
    meta.append(actorRow);
    const sb = _loreRefBoard_sbEl(doc, "div", "piv-sb lrt-sb-strip");
    meta.after(sb);
    loreRefBoard_sbBindDrop(sb, () => scope, ".lrt-sb-btn");

    let depth = 0;
    actorRow.addEventListener("dragenter", event => {
        if (!_loreRefBoard_sbCarries(event)) return;
        depth++;
        actorRow.classList.add("is-drop");
    });
    actorRow.addEventListener("dragleave", () => {
        depth = Math.max(0, depth - 1);
        if (!depth) actorRow.classList.remove("is-drop");
    });
    actorRow.addEventListener("dragover", event => { if (_loreRefBoard_sbCarries(event)) event.preventDefault(); });
    actorRow.addEventListener("drop", async event => {
        event.preventDefault();
        event.stopPropagation();
        depth = 0;
        actorRow.classList.remove("is-drop");
        const data = loreRefBoard_getDragEventData(event);
        if (data?.type !== "Actor" || typeof data.uuid !== "string") {
            ui.notifications.warn(_loreRefBoard_sbuL("Viewer.ActorOnly"));
            return;
        }
        let actor = null;
        try { actor = await fromUuid(data.uuid); } catch { actor = null; }
        if (!actor) return;
        if (actor.pack) {
            ui.notifications.warn(_loreRefBoard_sbuF("FromCompendium", { name: loreRefBoard_escapeHtml(actor.name) }));
            return;
        }
        await loreRefBoard_setImageActor(pinId, src, actor);
        loreRefBoard_sbChanged();
    });

    const render = () => {
        const label = _loreRefBoard_sbEl(doc, "span", "piv-meta-label", _loreRefBoard_sbuL("Viewer.Switchboard"));
        sb.replaceChildren(label, loreRefBoard_sbSquares(doc, scope));
        const value = _loreRefBoard_sbEl(doc, "span", "piv-meta-value piv-actor-value");
        const actor = loreRefBoard_sbImageActor(pinId, src);
        if (actor) {
            const img = _loreRefBoard_sbEl(doc, "img");
            img.src = actor.img || "icons/svg/mystery-man.svg";
            img.alt = "";
            const unlink = _loreRefBoard_sbEl(doc, "button", "piv-actor-unlink");
            unlink.type = "button";
            unlink.title = _loreRefBoard_sbuL("Viewer.Unlink");
            unlink.setAttribute("aria-label", unlink.title);
            unlink.append(_loreRefBoard_sbIcon(doc, "fa-link-slash"));
            unlink.addEventListener("click", async () => {
                await loreRefBoard_setImageActor(pinId, src, null);
                loreRefBoard_sbChanged();
            });
            value.append(img, _loreRefBoard_sbEl(doc, "span", "piv-actor-name", actor.name), unlink);
            actorRow.title = `${actor.name}\n${_loreRefBoard_sbuL("Viewer.ActorTip")}`;
        } else {
            value.append(_loreRefBoard_sbEl(doc, "span", "piv-actor-none", _loreRefBoard_sbuL("Viewer.ActorNone")));
            actorRow.removeAttribute("title");
        }
        actorRow.replaceChildren(_loreRefBoard_sbEl(doc, "span", "piv-meta-label", _loreRefBoard_sbuL("Viewer.Actor")), value);
    };
    render();
    loreRefBoard_sbAddView({ alive: () => sb.isConnected, render });
}

export {
    loreRefBoard_sbBindDrop,
    loreRefBoard_sbButtonMenu,
    loreRefBoard_sbCloseAll,
    loreRefBoard_sbCloseMenu,
    loreRefBoard_sbClosePop,
    loreRefBoard_sbDropTarget,
    loreRefBoard_sbMenuOpenFor,
    loreRefBoard_sbMountGallery,
    loreRefBoard_sbMountMapStrip,
    loreRefBoard_sbMountViewer,
    loreRefBoard_sbOpenMenu,
    loreRefBoard_sbOpenPicker,
    loreRefBoard_sbPinBadge,
    loreRefBoard_sbPopOpenFor,
    loreRefBoard_sbSquares,
    loreRefBoard_sbWatchPinBadges,
};
