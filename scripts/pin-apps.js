import { loreRefBoard_castTypingIn, loreRefBoard_loadCastGenerator, loreRefBoard_renderCastCard, loreRefBoard_resumeCastTyping, loreRefBoard_wireCastCardEvents } from "./cast-card.js";
import { loreRefBoard_Dialog, loreRefBoard_isMove, loreRefBoard_openWindow, loreRefBoard_sceneBackgroundData } from "./compat.js";
import { loreRefBoard_MODULE_ICON } from "./module-init.js";
import { loreRefBoard_enrichJournalPage, loreRefBoard_getJournalPages, loreRefBoard_refreshJournalPage, loreRefBoard_wirePageNav, loreRefBoard_resolveJournalRef } from "./journal-helpers.js";
import { loreRefBoard_getActiveNpcGenerator } from "./npc-generators.js";
import { loreRefBoard_clearImageJournalLink, loreRefBoard_clearLoreForImage, loreRefBoard_getCastLinkForImage, loreRefBoard_getImageJournalMap, loreRefBoard_loadCastDataMap, loreRefBoard_saveCastEntry, loreRefBoard_saveImageJournalLink, loreRefBoard_saveLoreForImage, loreRefBoard_setCastLinkForImage, loreRefBoard_setImageActor } from "./storage.js";
import { loreRefBoard_imageName, loreRefBoard_sbChanged } from "./switchboard.js";
import { loreRefBoard_sbMountViewer } from "./switchboard-ui.js";
import { loreRefBoard_decodeName, loreRefBoard_escapeHtml, loreRefBoard_keepScroll, loreRefBoard_showImageToPlayers } from "./utils.js";

var { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const loreRefBoard_PIV_BASE_WIDTH = 520;
const loreRefBoard_PIV_CAST_PANEL_WIDTH = 320;

async function _loreRefBoard_createBlankActor(src, defaultName) {
    const uid = foundry.utils.randomID();
    let result;
    try {
        result = await loreRefBoard_Dialog.wait({
            window: { title: game.i18n.localize("lore-reference-board.ImageViewer.CreateTokenTitle") },
            classes: ["lore-rb-dialog"],
            content: `<form>
                    <div style="padding:6px 0">
                        <label style="display:block;margin-bottom:4px;font-weight:bold">${game.i18n.localize("lore-reference-board.ImageViewer.ActorNameLabel")}</label>
                        <input id="piv-actor-${uid}" type="text"
                               value="${loreRefBoard_escapeHtml(defaultName)}" style="width:100%" autofocus />
                    </div>
                </form>`,
            buttons: [
                {
                    action: "ok",
                    label: game.i18n.localize("lore-reference-board.Common.Create"),
                    default: true,
                    callback: (_ev, btn) => btn.closest("dialog")?.querySelector(`#piv-actor-${uid}`)?.value ?? defaultName,
                },
                { action: "cancel", label: game.i18n.localize("lore-reference-board.Common.Cancel") },
            ],
            rejectClose: true,
        });
    } catch { return null; }
    if (result === "cancel" || !result) return null;

    const name = result.trim() || defaultName;
    const types = game.documentTypes?.Actor ?? [];
    const type = types.includes("npc") ? "npc"
               : types.includes("character") ? "character"
               : (types[0] ?? "npc");

    return Actor.create({
        name,
        type,
        img: src,
        prototypeToken: { name, texture: { src } },
    });
}

async function loreRefBoard_createTokenForImage({ pinId = null, src }) {
    const defaultName = pinId
        ? await loreRefBoard_imageName(pinId, src)
        : loreRefBoard_decodeName(src.split("/").pop()).replace(/\.[^.]+$/, "");
    const link = async actor => {
        if (!pinId) return;
        await loreRefBoard_setImageActor(pinId, src, actor);
        loreRefBoard_sbChanged();
    };

    const generator = loreRefBoard_getActiveNpcGenerator();
    if (generator) {
        let mode;
        try {
            mode = await loreRefBoard_Dialog.wait({
                window: { title: game.i18n.localize("lore-reference-board.ImageViewer.CreateTokenTitle") },
                classes: ["lore-rb-dialog"],
                position: { width: 480 },
                content: `<p style="margin:0 0 14px">${game.i18n.format("lore-reference-board.ImageViewer.GeneratorPrompt", { module: generator.label })}</p>`,
                buttons: [
                    { action: "generated", label: game.i18n.localize("lore-reference-board.ImageViewer.GeneratorGenerated"), default: true, callback: () => "generated" },
                    { action: "blank", label: game.i18n.localize("lore-reference-board.ImageViewer.GeneratorBlank"), callback: () => "blank" },
                    { action: "cancel", label: game.i18n.localize("lore-reference-board.Common.Cancel") },
                ],
                rejectClose: true,
            });
        } catch { return null; }
        if (mode === "cancel") return null;

        if (mode === "generated") {
            console.log(`[lore-reference-board] Generating with ${generator.label}`);
            const made = await generator.adapter(generator.module, { name: defaultName, img: src, tokenImg: src });
            const actor = Array.isArray(made) ? (made[0] ?? null) : null;
            if (!actor) return null;
            await link(actor);
            if (pinId) ui.notifications.info(game.i18n.format("lore-reference-board.Switchboard.Linked", { name: loreRefBoard_escapeHtml(actor.name) }));
            return actor;
        }
    }

    const actor = await _loreRefBoard_createBlankActor(src, defaultName);
    if (!actor) return null;
    await link(actor);
    ui.notifications.info(game.i18n.format(pinId ? "lore-reference-board.Switchboard.CreatedLinked" : "lore-reference-board.ImageViewer.CreatedActor", { name: loreRefBoard_escapeHtml(actor.name) }));
    return actor;
}

class LoreRefBoardPinImageViewer extends HandlebarsApplicationMixin(ApplicationV2) {

    constructor({ src, folderName, folderPath, pinId, tabId }, options = {}) {
        options.id = options.id ?? `lore-image-viewer-${foundry.utils.randomID()}`;

        const castLink = pinId ? loreRefBoard_getCastLinkForImage(pinId, src) : null;
        const castActiveInitially = !!castLink?.active;
        options.position = {
            ...(options.position ?? {}),
            width: options.position?.width ?? (castActiveInitially
                ? loreRefBoard_PIV_BASE_WIDTH + loreRefBoard_PIV_CAST_PANEL_WIDTH
                : loreRefBoard_PIV_BASE_WIDTH),
        };

        super(options);
        this._src = src;
        this._folderName = folderName ?? "";
        this._folderPath = folderPath ?? "";
        this._pinId = pinId ?? null;
        this._tabId = tabId ?? null;
        this._castShowBack = false;
        this._castPlace = {};
        this._widthBeforeCastPanel = castActiveInitially ? loreRefBoard_PIV_BASE_WIDTH : null;
    }

    _setCastPanelOpen(open) {
        if (open) {
            if (this._widthBeforeCastPanel != null) return;
            this._widthBeforeCastPanel = this.position.width;
            this.setPosition({ width: this.position.width + loreRefBoard_PIV_CAST_PANEL_WIDTH });
        } else {
            if (this._widthBeforeCastPanel == null) return;
            this.setPosition({ width: this._widthBeforeCastPanel });
            this._widthBeforeCastPanel = null;
        }
    }

    async _refreshCastViews() {
        const gallery = foundry.applications.instances.get("lore-reference-board-gallery");
        if (gallery?.rendered && gallery._pin?.id === this._pinId) await gallery.render();
        const directory = foundry.applications.instances.get("lore-reference-board-cast-directory");
        if (directory?.rendered) await directory.render();
    }

    get title() { return this._folderName || game.i18n.localize("lore-reference-board.ImageViewer.WindowTitle"); }

    static DEFAULT_OPTIONS = {
        classes: ["lore-rb-window", "themed", "theme-dark"],
        window: { icon: loreRefBoard_MODULE_ICON, resizable: true },
        position: { width: 520, height: 660 },
    };

    static PARTS = {
        main: { template: "modules/lore-reference-board/templates/pin-image-viewer.html" },
    };

    async _prepareContext(_options = {}) {
        const fileName = loreRefBoard_decodeName(this._src.split("/").pop());
        const locationFolder = loreRefBoard_decodeName(this._src.includes("/")
            ? this._src.substring(0, this._src.lastIndexOf("/"))
            : this._src);

        let castActive = false;
        let castEntry = null;
        this._castId = null;
        if (this._pinId) {
            const link = loreRefBoard_getCastLinkForImage(this._pinId, this._src);
            if (link?.active) {
                const map = await loreRefBoard_loadCastDataMap();
                castEntry = map[link.castId] ?? null;
                castActive = !!castEntry;
                if (castActive) this._castId = link.castId;
            }
        }
        if (!castActive) this._castShowBack = false;

        if (castActive) await loreRefBoard_loadCastGenerator();
        const castCardHtml = castActive ? loreRefBoard_renderCastCard(castEntry, { showBack: this._castShowBack, castId: this._castId }) : "";

        return { src: this._src, fileName, locationFolder, castActive, castEntry, castCardHtml };
    }

    _preSyncPartState(partId, newElement, priorElement, state) {
        super._preSyncPartState(partId, newElement, priorElement, state);
        state.castTyping = loreRefBoard_castTypingIn(priorElement);
    }

    _syncPartState(partId, newElement, priorElement, state) {
        super._syncPartState(partId, newElement, priorElement, state);
        loreRefBoard_resumeCastTyping(newElement, state.castTyping);
    }

    _onDetach(from, to) {
        super._onDetach?.(from, to);
        this.render();
    }

    _onAttach(from, to) {
        super._onAttach?.(from, to);
        this.render();
    }

    async _onRender(context, options) {
        if (loreRefBoard_isMove(options)) return;
        const html = $(this.element);

        // Resolve image dimensions asynchronously
        const img = new Image();
        img.onload = () => {
            html.find(".piv-dimensions").text(`${img.naturalWidth} x ${img.naturalHeight}`);
        };
        img.onerror = () => {
            html.find(".piv-dimensions").text(game.i18n.localize("lore-reference-board.ImageViewer.DimensionsUnknown"));
        };
        img.src = this._src;

        // Right-click on the preview image context menu
        html.find(".piv-preview").on("contextmenu", (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            this._showContextMenu(ev.clientX, ev.clientY);
        });

        // Footer buttons.
        html.find(".piv-btn-lore").on("click", () => this._openLore());
        html.find(".piv-btn-clipboard").on("click", () => this._copyUrl());
        html.find(".piv-btn-token").on("click", () => this._createToken());
        html.find(".piv-btn-scene").on("click", async (ev) => {
            const button = ev.currentTarget;
            button.disabled = true;
            try { await this._createScene(); } finally { button.disabled = false; }
        });

        // Cast toggle
        html.find(".piv-cast-toggle").on("click", () => this._onToggleCast());

        loreRefBoard_sbMountViewer(this.element, { pinId: this._pinId, tabId: this._tabId, src: this._src });

        if (context.castActive && this._castId) {
            const hostEl = html.find(".piv-cast-card-host")[0];
            loreRefBoard_wireCastCardEvents(hostEl, this._castId, {
                onChange: async () => { await this.render(); await this._refreshCastViews(); },
                onEdit: () => this._refreshCastViews(),
                onFlip: () => { this._castShowBack = !this._castShowBack; this.render(); },
            });
            loreRefBoard_keepScroll(html.find(".piv-cast-panel")[0], this._castPlace);
        }
    }

    async _onToggleCast() {
        if (!this._pinId) {
            ui.notifications.warn(game.i18n.localize("lore-reference-board.Cast.NoPinWarning"));
            return;
        }

        const link = loreRefBoard_getCastLinkForImage(this._pinId, this._src);

        if (link?.active) {
            await loreRefBoard_setCastLinkForImage(this._pinId, this._src, link.castId, false);
            this._setCastPanelOpen(false);
            await this.render();
            await this._refreshCastViews();
            return;
        }

        if (link && !link.active && (link.castId in await loreRefBoard_loadCastDataMap())) {
            // resync to the existing linked card
            await loreRefBoard_setCastLinkForImage(this._pinId, this._src, link.castId, true);
            this._setCastPanelOpen(true);
            await this.render();
            await this._refreshCastViews();
            return;
        }

        const castId = foundry.utils.randomID();
        const fileName = loreRefBoard_decodeName(this._src.split("/").pop()).replace(/\.[^.]+$/, "");
        const entry = {
            id: castId,
            name: fileName,
            role: "",
            quote: "",
            quirks: [],
            voice: "",
            hook: "",
            portrait: null,
            secret: "",
            want: "",
            notes: "",
            species: "any",
            namingStyle: "any",
            previousGeneration: null,
            originLabel: this._folderName ? `${this._folderName} / ${fileName}` : fileName,
            sort: 0,
            createdAt: Date.now(),
        };
        await loreRefBoard_saveCastEntry(castId, entry);
        await loreRefBoard_setCastLinkForImage(this._pinId, this._src, castId, true);
        this._setCastPanelOpen(true);
        await this.render();
        await this._refreshCastViews();
    }

    // Context Menu
    _showContextMenu(x, y) {
        $(".piv-ctx-menu").remove();

        const menu = $(`
            <ul class="piv-ctx-menu">
                <li class="piv-ctx-show"><i class="fas fa-eye"></i> ${game.i18n.localize("lore-reference-board.ImageViewer.CtxMenuShowPlayers")}</li>
                <li class="piv-ctx-chat"><i class="fas fa-comments"></i> ${game.i18n.localize("lore-reference-board.ImageViewer.CtxMenuSendToChat")}</li>
                <li class="piv-ctx-divider"></li>
                <li class="piv-ctx-copy"><i class="fas fa-link"></i> ${game.i18n.localize("lore-reference-board.ImageViewer.CtxMenuCopyUrl")}</li>
            </ul>
        `);

        const page = this.element.ownerDocument;
        $(page.body).append(menu);
        const mw = menu.outerWidth();
        const mh = menu.outerHeight();
        const vw = page.defaultView.innerWidth;
        const vh = page.defaultView.innerHeight;
        menu.css({
            left: Math.min(x, vw - mw - 4) + "px",
            top: Math.min(y, vh - mh - 4) + "px",
        });

        menu.find(".piv-ctx-show").on("click", () => { menu.remove(); this._showToPlayers(); });
        menu.find(".piv-ctx-chat").on("click", () => { menu.remove(); this._sendToChat(); });
        menu.find(".piv-ctx-copy").on("click", () => { menu.remove(); this._copyUrl(); });

        const dismiss = (ev) => {
            if (!$(ev.target).closest(".piv-ctx-menu").length) {
                menu.remove();
                $(page).off("mousedown", dismiss);
            }
        };
        setTimeout(() => $(page).on("mousedown", dismiss), 0);
    }

    // Actions
    _openLore() {
        loreRefBoard_openWindow(new LoreRefBoardPinLoreApp({
            src: this._src,
            imageName: loreRefBoard_decodeName(this._src.split("/").pop()).replace(/\.[^.]+$/, ""),
            pinId: this._pinId,
            tabId: this._tabId,
        }));
    }

    _copyUrl() {
        navigator.clipboard.writeText(this._src)
            .then(() => ui.notifications.info(game.i18n.localize("lore-reference-board.ImageViewer.CopiedToClipboard")))
            .catch(() => {
                const page = this.element?.ownerDocument ?? document;
                const ta = page.createElement("textarea");
                ta.value = this._src;
                ta.style.position = "fixed";
                ta.style.opacity = "0";
                page.body.appendChild(ta);
                ta.select();
                page.execCommand("copy");
                page.body.removeChild(ta);
                ui.notifications.info(game.i18n.localize("lore-reference-board.ImageViewer.CopiedToClipboard"));
            });
    }

    _showToPlayers() {
        loreRefBoard_showImageToPlayers(this._src);
    }

    _sendToChat() {
        const fileName = loreRefBoard_decodeName(this._src.split("/").pop());
        ChatMessage.create({
            content: `<figure style="margin:0;text-align:center">
                <img src="${this._src}" alt="${loreRefBoard_escapeHtml(fileName)}"
                     style="max-width:100%;border-radius:4px" />
                <figcaption style="font-size:11px;color:#aaa;margin-top:4px">
                    ${loreRefBoard_escapeHtml(fileName)}
                </figcaption>
            </figure>`,
        });
    }

    _createToken() {
        return loreRefBoard_createTokenForImage({ pinId: this._pinId, src: this._src });
    }

    async _createScene() {
        const fileName = loreRefBoard_decodeName(this._src.split("/").pop());
        const sceneName = fileName.replace(/\.[^.]+$/, "");

        const img = new Image();
        img.src = this._src;
        await new Promise((resolve) => {
            img.onload = resolve;
            img.onerror = resolve;
        });
        const width = img.naturalWidth || 2000;
        const height = img.naturalHeight || 2000;

        try {
            await Scene.create({
                name: sceneName,
                ...loreRefBoard_sceneBackgroundData(this._src, sceneName),
                width,
                height,
                grid: { type: 1, size: 100 },
                padding: 0.1,
                navigation: true,
            });
        } catch (err) {
            console.error("[lore-reference-board] creating the scene failed:", err);
            ui.notifications.error(game.i18n.localize("lore-reference-board.ImageViewer.CreateSceneFailed"));
            return;
        }
        ui.notifications.info(game.i18n.format("lore-reference-board.ImageViewer.CreatedScene", { name: sceneName }));
    }
}


// Pin's Lore
class LoreRefBoardPinLoreApp extends HandlebarsApplicationMixin(ApplicationV2) {

    constructor({ src, imageName, pinId, tabId }, options = {}) {
        options.id = options.id ?? `lore-pin-lore-${foundry.utils.randomID()}`;
        super(options);
        this._src = src;
        this._imageName = imageName ?? loreRefBoard_decodeName(src.split("/").pop()).replace(/\.[^.]+$/, "");
        this._pinId = pinId ?? null;
        this._tabId = tabId ?? null;
        this._journalId = undefined;
        this._journalPlace = {};
        this._updateHookId = null;
    }

    get title() { return this._imageName || game.i18n.localize("lore-reference-board.Lore.WindowTitle"); }

    static DEFAULT_OPTIONS = {
        classes: ["lore-rb-window", "themed", "theme-dark"],
        window: { icon: loreRefBoard_MODULE_ICON, resizable: true },
        position: { width: 560, height: 520 },
    };

    static PARTS = {
        main: { template: "modules/lore-reference-board/templates/pin-lore.html" },
    };

    async _prepareContext(_options = {}) {
        if (this._journalId === undefined) {
            const map = loreRefBoard_getImageJournalMap();
            this._journalId = (this._pinId ? map[this._pinId]?.[this._src] : null) ?? null;
        }

        if (!this._journalId) return { linked: false };

        const entry = await loreRefBoard_resolveJournalRef(this._journalId);

        if (!entry) {
            // broken link: bind the unlinked drop zone so a new journal can link
            this._journalId = null;
            return { linked: false, brokenJournal: true };
        }

        const pages = loreRefBoard_getJournalPages(entry);
        const firstPage = pages[0] ?? null;
        const enrichedContent = await loreRefBoard_enrichJournalPage(firstPage, entry);

        return {
            linked: true,
            journalName: entry.name,
            enrichedContent,
        };
    }

    _onDetach(from, to) {
        super._onDetach?.(from, to);
        this.render();
    }

    _onAttach(from, to) {
        super._onAttach?.(from, to);
        this.render();
    }

    async _onRender(context, options) {
        if (loreRefBoard_isMove(options)) return;
        const html = $(this.element);

        if (this._journalId) {
            // Linked state
            html.find(".plr-btn-edit").on("click", () => this._openJournalSheet());
            html.find(".plr-btn-unlink").on("click", () => this._unlink());
            // Inject page nav above the content div for multi-page journals
            const contentEl = html.find(".plr-content")[0];
            loreRefBoard_wirePageNav(contentEl, this._journalId, this._journalPlace);
        } else {
            // Unlinked state
            const appEl = this.element;
            let dragDepth = 0;

            appEl.addEventListener("dragenter", (ev) => {
                ev.preventDefault();
                dragDepth++;
                appEl.classList.add("plr-drop-active");
            });
            appEl.addEventListener("dragleave", () => {
                dragDepth = Math.max(0, dragDepth - 1);
                if (dragDepth === 0) appEl.classList.remove("plr-drop-active");
            });
            appEl.addEventListener("dragover", (ev) => {
                ev.preventDefault();
                ev.dataTransfer.dropEffect = "link";
            });
            appEl.addEventListener("drop", async (ev) => {
                ev.preventDefault();
                dragDepth = 0;
                appEl.classList.remove("plr-drop-active");
                await this._onDrop(ev);
            });

            html.find(".plr-btn-create").on("click", () => this._createNewJournal());
        }

        await this._registerUpdateHook();
    }

    async _persistLink() {
        if (this._pinId) {
            if (this._journalId) {
                await loreRefBoard_saveImageJournalLink(this._pinId, this._src, this._journalId);
            } else {
                await loreRefBoard_clearImageJournalLink(this._pinId, this._src);
            }
        } else {
            if (this._journalId) {
                await loreRefBoard_saveLoreForImage(this._src, this._journalId);
            } else {
                await loreRefBoard_clearLoreForImage(this._src);
            }
        }
    }

    // Live update hook
    async _registerUpdateHook() {
        if (this._updateHookId !== null) {
            Hooks.off("updateJournalEntryPage", this._updateHookId);
            this._updateHookId = null;
        }
        if (!this._journalId) return;

        const entry = await loreRefBoard_resolveJournalRef(this._journalId);
        if (!entry) return;
        const watchedUuid = entry.uuid;
        this._updateHookId = Hooks.on("updateJournalEntryPage", (page, changes) => {
            if (page.parent?.uuid !== watchedUuid) return;
            if (!loreRefBoard_refreshJournalPage(this.element?.querySelector(".plr-content"), page, changes)) this.render();
        });
    }

    // Lifecycle cleanup
    async close(options) {
        if (this._updateHookId !== null) {
            Hooks.off("updateJournalEntryPage", this._updateHookId);
            this._updateHookId = null;
        }
        return super.close(options);
    }

    // Drop handling
    async _onDrop(ev) {
        let data;
        try {
            data = JSON.parse(ev.dataTransfer.getData("text/plain"));
        } catch {
            ui.notifications.warn(game.i18n.localize("lore-reference-board.Lore.DropReadFail"));
            return;
        }

        let journalId = null;

        if (data.type === "JournalEntry") {
            const entry = await fromUuid(data.uuid ?? "").catch(() => null);
            journalId = entry?.uuid ?? null;
        } else if (data.type === "JournalEntryPage") {
            const page = await fromUuid(data.uuid ?? "").catch(() => null);
            journalId = page?.parent?.uuid ?? null;
        }

        if (!journalId) {
            ui.notifications.warn(game.i18n.localize("lore-reference-board.Lore.DropWarn"));
            return;
        }

        this._journalId = journalId;
        try {
            await this._persistLink();
        } catch (err) {
            console.error("LoreReferenceBoard | failed to save journal link on drop:", err);
            ui.notifications.error(game.i18n.localize("lore-reference-board.Lore.SaveLinkFail"));
        }
        await this.render();
    }

    // Actions
    async _createNewJournal() {
        const uid = foundry.utils.randomID();
        const inputId = `plr-name-${uid}`;
        const defaultName = this._imageName;

        let chosenName;
        try {
            chosenName = await loreRefBoard_Dialog.wait({
                window: { title: game.i18n.localize("lore-reference-board.Lore.NameEntryTitle") },
                classes: ["lore-rb-dialog"],
                content: `<form>
                        <div style="padding:6px 0">
                            <label style="display:block;margin-bottom:4px;font-weight:bold">${game.i18n.localize("lore-reference-board.Lore.JournalEntryName")}</label>
                            <input id="${inputId}" name="${inputId}" type="text"
                                   value="${loreRefBoard_escapeHtml(defaultName)}"
                                   style="width:100%" autofocus />
                        </div>
                    </form>`,
                buttons: [
                    {
                        action: "create",
                        label: game.i18n.localize("lore-reference-board.Common.Create"),
                        default: true,
                        callback: (_ev, btn) => btn.closest("dialog")?.querySelector(`#${inputId}`)?.value?.trim() || defaultName,
                    },
                    { action: "cancel", label: game.i18n.localize("lore-reference-board.Common.Cancel") },
                ],
                rejectClose: true,
            });
        } catch { return; }
        if (chosenName === "cancel") return;

        const entry = await JournalEntry.create({
            name: chosenName,
            pages: [{
                name: chosenName,
                type: "text",
                text: {
                    content: "",
                    format: CONST.JOURNAL_ENTRY_PAGE_FORMATS.HTML,
                },
            }],
        });
        if (!entry) return;

        this._journalId = entry.uuid;
        await this._persistLink();
        await this.render();
        entry.sheet.render(true);
    }

    async _openJournalSheet() {
        const entry = await loreRefBoard_resolveJournalRef(this._journalId);
        if (entry) {
            entry.sheet.render(true);
        } else {
            ui.notifications.warn(game.i18n.localize("lore-reference-board.Lore.JournalNotFound"));
        }
    }

    async _unlink() {
        const confirmed = await loreRefBoard_Dialog.confirm({
            classes: ["lore-rb-dialog"],
            position: { width: 400 },
            window: { title: game.i18n.localize("lore-reference-board.Lore.UnlinkTitle") },
            content: game.i18n.localize("lore-reference-board.Lore.UnlinkContent"),
            rejectClose: false,
        });
        if (!confirmed) return;

        this._journalId = null;
        try {
            await this._persistLink();
        } catch (err) {
            console.error("LoreReferenceBoard | failed to clear journal link on unlink:", err);
        }
        await this.render();
    }
}

export { LoreRefBoardPinImageViewer, loreRefBoard_createTokenForImage };
