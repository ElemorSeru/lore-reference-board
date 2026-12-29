import { loreRefBoard_Dialog, loreRefBoard_byId, loreRefBoard_filePickerImpl, loreRefBoard_isMove, loreRefBoard_openPicker, loreRefBoard_openWindow } from "./compat.js";
import { loreRefBoard_enrichJournalPage, loreRefBoard_getJournalPages, loreRefBoard_refreshJournalPage, loreRefBoard_wirePageNav, loreRefBoard_resolveJournalRef } from "./journal-helpers.js";
import { LoreRefBoardPinImageViewer, loreRefBoard_createTokenForImage } from "./pin-apps.js";
import { loreRefBoard_sbClosePop, loreRefBoard_sbMountGallery, loreRefBoard_sbPopOpenFor } from "./switchboard-ui.js";
import { loreRefBoard_setupThreadsView } from "./lrb-tab-threads.js";
import { loreRefBoard_clearLoreForImage, loreRefBoard_clearLoreForImages, loreRefBoard_clearImagesData, loreRefBoard_mergeThreads, loreRefBoard_getCastLinksMap, loreRefBoard_getImageJournalMap, loreRefBoard_loadCastDataMap, loreRefBoard_loadPinsForTab, loreRefBoard_sameData, loreRefBoard_savePinsForTab } from "./storage.js";
import { loreRefBoard_afterDialogRender, loreRefBoard_attachDialogValidation, loreRefBoard_escapeHtml, loreRefBoard_keepScroll, loreRefBoard_pickImagePath } from "./utils.js";
import { loreRefBoard_MODULE_ICON, loreRefBoard_MODULE_SCOPE } from "./module-init.js";

var { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

class LoreRefBoardPinGalleryApp extends HandlebarsApplicationMixin(ApplicationV2) {
    constructor({ pin, tabId, boardApp }, options = {}) {
        super(options);
        this._pin = pin;
        this._tabId = tabId;
        this._boardApp = boardApp;
        this._gallery = LoreRefBoardPinGalleryApp._cloneGallery(pin);
        this._journalId = undefined;
        this._journalPlace = {};
        this._threadsPlace = {};
        this._updateHookId = null;
        this._pinsHookId = null;
        this._pinsCreateHookId = null;
    }

    async _pinsChanged() {
        if (!this.rendered) return;
        const pins = await loreRefBoard_loadPinsForTab(this._tabId);
        const pin = pins.find(p => p.id === this._pin.id);
        if (!pin) return this.close();
        const changed = !loreRefBoard_sameData(pin.threads, this._pin.threads);
        this._pin = pin;
        if (changed) this._refreshThreads();
    }

    _refreshThreads() {
        const host = this._threadsHost;
        if (!host?.pane?.isConnected) return;
        const field = host.pane.ownerDocument.activeElement;
        const typing = field?.matches?.("input, textarea, select, [contenteditable='true']") && host.pane.contains(field);
        if (typing) {
            field.addEventListener("focusout", () => setTimeout(() => this._refreshThreads(), 0), { once: true });
            return;
        }
        host.requestRender().catch(() => {});
    }

    static _cloneGallery(pin) {
        const g = pin.gallery ?? {};
        return {
            name: g.name ?? pin.title ?? "",
            folders: (g.folders ?? []).map(f => ({
                id: f.id ?? foundry.utils.randomID(),
                name: f.name ?? "",
                path: f.path ?? "",
                images: Array.isArray(f.images) ? [...f.images] : [],
            })),
        };
    }

    static DEFAULT_OPTIONS = {
        id: "lore-reference-board-gallery",
        classes: ["lore-rb-window", "themed", "theme-dark"],
        window: { title: "lore-reference-board.Gallery.WindowTitle", icon: loreRefBoard_MODULE_ICON, resizable: true },
        position: { width: 960, height: 600 },
    };

    static PARTS = {
        main: { template: "modules/lore-reference-board/templates/pin-gallery.html" },
    };

    async _prepareContext(_options = {}) {
        // Gallery (left pane)
        this._folderOk ??= new Map();
        for (const f of this._gallery.folders) {
            if (!f.path || this._folderOk.has(f.path)) continue;
            let ok = false;
            const FP = loreRefBoard_filePickerImpl();
            try { await FP.browse("data", f.path); ok = true; } catch { }
            // core Foundry assets
            if (!ok) { try { await FP.browse("public", f.path); ok = true; } catch { } }
            this._folderOk.set(f.path, ok);
        }
        const journalMap = loreRefBoard_getImageJournalMap()[this._pin.id] ?? {};
        const imgJournalOk = new Map();
        for (const jid of new Set(Object.values(journalMap).filter(Boolean))) {
            const resolved = await loreRefBoard_resolveJournalRef(jid);
            imgJournalOk.set(jid, !!resolved);
        }
        const castLinksForPin = loreRefBoard_getCastLinksMap()[this._pin.id] ?? {};
        const castDataMap = await loreRefBoard_loadCastDataMap();
        const galleryCtx = {
            galleryName: this._gallery.name,
            folders: this._gallery.folders.map(f => ({
                ...f,
                missing: !!f.path && this._folderOk.get(f.path) === false,
                images: (f.images ?? []).map(src => {
                    const castLink = castLinksForPin[src];
                    const castActive = !!castLink?.active;
                    const castEntry = castActive ? castDataMap[castLink.castId] : null;
                    return {
                        src,
                        brokenJournal: !!journalMap[src] && imgJournalOk.get(journalMap[src]) === false,
                        castActive,
                        castName: castEntry?.name || "",
                    };
                }),
            })),
        };

        // Pin journal (right pane)
        if (this._journalId === undefined) {
            this._journalId = this._pin.journal || null;
        }

        let journalLinked = false;
        let journalName = "";
        let journalContent = "";

        let brokenJournal = false;
        if (this._journalId) {
            const entry = await loreRefBoard_resolveJournalRef(this._journalId);
            if (entry) {
                journalLinked = true;
                journalName = entry.name;
                // Render the first page (sorted order);
                const pages = loreRefBoard_getJournalPages(entry);
                const firstPage = pages[0] ?? null;
                journalContent = await loreRefBoard_enrichJournalPage(firstPage, entry);
            } else {
                // broken link: bind the unlinked drop zone so a new journal can be linked
                brokenJournal = true;
                this._journalId = null;
            }
        }

        return {
            ...galleryCtx,
            journalLinked,
            brokenJournal,
            journalName,
            journalContent,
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

        const pgBody = html.find(".pg-body")[0];
        if (pgBody) {
            if (this._galleryScrollTop) pgBody.scrollTop = this._galleryScrollTop;
            pgBody.addEventListener("scroll", () => {
                this._galleryScrollTop = pgBody.scrollTop;
            }, { passive: true });
        }

        // Folder name (top field)
        html.find("#pg-name").on("input", ev => {
            this._gallery.name = ev.target.value;
        });

        // Add folder button
        html.find("#pg-add-folder").on("click", async () => {
            const name = await LoreRefBoardPinGalleryApp._promptText(game.i18n.localize("lore-reference-board.Gallery.NewFolderTitle"), game.i18n.localize("lore-reference-board.Gallery.FolderNamePrompt"));
            if (!name) return;
            const folderPick = await LoreRefBoardPinGalleryApp._promptFolderPath();

            const newFolder = {
                id: foundry.utils.randomID(),
                name: name.trim(),
                path: folderPick?.path ?? "",
                source: folderPick?.source ?? "data",
                images: [],
            };

            if (newFolder.path) {
                const IMAGE_EXT = /\.(apng|avif|bmp|gif|jpe?g|png|svg|tiff?|webp)$/i;
                try {
                    const browseResult = await loreRefBoard_filePickerImpl().browse(newFolder.source, newFolder.path);
                    const imgs = (browseResult.files ?? []).filter(f => IMAGE_EXT.test(f));
                    newFolder.images = imgs;
                    if (imgs.length) {
                        ui.notifications.info(
                            imgs.length === 1
                                ? game.i18n.format("lore-reference-board.Gallery.ImportedSingle", { path: newFolder.path })
                                : game.i18n.format("lore-reference-board.Gallery.ImportedMany", { count: imgs.length, path: newFolder.path })
                        );
                    } else {
                        ui.notifications.warn(game.i18n.format("lore-reference-board.Gallery.NoImagesFound", { path: newFolder.path }));
                    }
                } catch (err) {
                    ui.notifications.warn(
                        game.i18n.format("lore-reference-board.Gallery.ImportNewFolderFailed", { path: newFolder.path })
                    );
                    console.error("[lore-reference-board] FilePicker.browse failed on new folder", err);
                }
            }

            this._gallery.folders.push(newFolder);
            await this._save();
            await this.render();
        });

        // Per-folder rename/delete
        html.find(".pg-folder-rename").on("click", async ev => {
            const folderId = $(ev.currentTarget).closest(".pg-folder-section").data("folderid");
            const folder = this._gallery.folders.find(f => f.id === folderId);
            if (!folder) return;

            const result = await LoreRefBoardPinGalleryApp._promptFolderRename(folder);
            if (!result) return;

            if (result.action === "delete") {
                const imgCount = folder.images.length;
                const confirmed = await loreRefBoard_Dialog.confirm({
                    classes: ["lore-rb-dialog"],
                    position: { width: 400 },
                    window: { title: game.i18n.localize("lore-reference-board.Gallery.DeleteFolder") },
                    content: game.i18n.format("lore-reference-board.Gallery.DeleteFolderContent", { name: loreRefBoard_escapeHtml(folder.name), count: imgCount }),
                    rejectClose: false,
                });
                if (!confirmed) return;

                await loreRefBoard_clearLoreForImages(folder.images ?? []);
                this._gallery.folders = this._gallery.folders.filter(f => f.id !== folderId);
                await this._clearRemovedImages(folder.images ?? []);
                await this._save();
                await this.render();
                return;
            }

            if (result.action === "save" && result.name) {
                folder.name = result.name;
                await this._save();
                await this.render();
            }
        });

        // Per-folder path edit
        html.find(".pg-folder-path").on("click", async ev => {
            const folderId = $(ev.currentTarget).closest(".pg-folder-section").data("folderid");
            const folder = this._gallery.folders.find(f => f.id === folderId);
            if (!folder) return;
            const picked = await LoreRefBoardPinGalleryApp._pickFolder(folder.path, folder.source);
            if (picked === null) return;
            folder.path = picked.path;
            folder.source = picked.source;
            await this._save();
            await this.render();
        });

        // Add single image to folder
        html.find(".pg-folder-add-images").on("click", async ev => {
            const folderId = $(ev.currentTarget).closest(".pg-folder-section").data("folderid");
            const folder = this._gallery.folders.find(f => f.id === folderId);
            if (!folder) return;
            const path = await loreRefBoard_pickImagePath(folder.path || "modules/");
            if (!path) return;
            if (!folder.images.includes(path)) folder.images.push(path);
            await this._save();
            await this.render();
        });

        // Import all images from the folder's path
        html.find(".pg-folder-import").on("click", async ev => {
            const folderId = $(ev.currentTarget).closest(".pg-folder-section").data("folderid");
            const folder = this._gallery.folders.find(f => f.id === folderId);
            if (!folder) return;

            const picked = await LoreRefBoardPinGalleryApp._pickFolder(folder.path, folder.source);
            if (!picked) return;
            folder.path = picked.path;
            folder.source = picked.source;
            const importPath = picked.path;
            const importSource = picked.source;

            let browseResult;
            try {
                browseResult = await loreRefBoard_filePickerImpl().browse(importSource, importPath);
            } catch (err) {
                ui.notifications.error(
                    game.i18n.format("lore-reference-board.Gallery.ImportFailed", { path: importPath })
                );
                console.error(`[lore-reference-board] FilePicker.browse failed`, err);
                return;
            }

            const IMAGE_EXT = /\.(apng|avif|bmp|gif|jpe?g|png|svg|tiff?|webp)$/i;
            const newImages = (browseResult.files ?? []).filter(f => IMAGE_EXT.test(f));

            if (!newImages.length) {
                ui.notifications.warn(game.i18n.format("lore-reference-board.Gallery.NoImagesFound", { path: importPath }));
                return;
            }

            let added = 0;
            for (const img of newImages) {
                if (!folder.images.includes(img)) {
                    folder.images.push(img);
                    added++;
                }
            }

            ui.notifications.info(
                added === 0
                    ? game.i18n.format("lore-reference-board.Gallery.ImportedAlready", { path: importPath })
                    : added === 1
                        ? game.i18n.format("lore-reference-board.Gallery.ImportedSingle", { path: importPath })
                        : game.i18n.format("lore-reference-board.Gallery.ImportedMany", { count: added, path: importPath })
            );

            await this._save();
            await this.render();
        });

        // Click thumbnail to open the custom image viewer
        html.find(".pg-thumb").on("click", ev => {
            this._openViewer(ev.currentTarget.dataset.src, $(ev.currentTarget).closest(".pg-folder-section").data("folderid"));
        });
        loreRefBoard_sbMountGallery(this, this.element, {
            pinId: this._pin.id,
            tabId: this._tabId,
            pinName: () => this._gallery.name || this._pin.title || "",
            imageActions: (src, folderId) => this._imageActions(src, folderId),
        });

        // Save Name button in header
        html.find("#pg-save-name").on("click", async () => {
            await this._save();
        });

        // Pin journal pane (right column)
        const journalCol = html.find(".pg-journal-col")[0];
        if (this._journalId) {
            html.find(".pgj-btn-edit").on("click", () => this._openPinJournalSheet());
            html.find(".pgj-btn-unlink").on("click", () => this._unlinkPinJournal());
            const contentEl = html.find(".pgj-content")[0];
            loreRefBoard_wirePageNav(contentEl, this._journalId, this._journalPlace);
        } else if (journalCol) {
            let dragDepth = 0;
            journalCol.addEventListener("dragenter", (ev) => {
                ev.preventDefault();
                dragDepth++;
                journalCol.classList.add("pgj-drop-active");
            });
            journalCol.addEventListener("dragleave", () => {
                dragDepth = Math.max(0, dragDepth - 1);
                if (dragDepth === 0) journalCol.classList.remove("pgj-drop-active");
            });
            journalCol.addEventListener("dragover", (ev) => {
                ev.preventDefault();
                ev.dataTransfer.dropEffect = "link";
            });
            journalCol.addEventListener("drop", async (ev) => {
                ev.preventDefault();
                dragDepth = 0;
                journalCol.classList.remove("pgj-drop-active");
                await this._onPinJournalDrop(ev);
            });

            html.find(".pgj-btn-create").on("click", () => this._createPinJournal());
        }

        // Register live-update so the journal pane refreshes when the entry is edited
        await this._registerPinJournalUpdateHook();

        // Right pane view toggle for Journal and Threads
        this._rightView = this._rightView ?? "journal";
        const rootEl = this.element;
        const rightTabs = rootEl.querySelectorAll(".pg-right-toggle .lr-tab");
        const applyRightView = () => {
            const rightEl = rootEl.querySelector(".pg-right");
            if (!rightEl) return;
            rightEl.classList.toggle("pg-right--journal", this._rightView === "journal");
            rightEl.classList.toggle("pg-right--threads", this._rightView === "threads");
            rightTabs.forEach(b => b.classList.toggle("active", b.dataset.view === this._rightView));
        };
        applyRightView();
        rightTabs.forEach(b => {
            b.onclick = () => {
                this._rightView = b.dataset.view;
                applyRightView();
            };
        });

        const threadsPane = html.find(".pg-threads-pane")[0];
        if (threadsPane) {
            const host = {
                pane: threadsPane,
                state: this,
                place: this._threadsPlace,
                load: () => this._loadPinThreads(),
                save: (data, base) => this._savePinThreads(data, base),
            };
            host.requestRender = () => loreRefBoard_setupThreadsView(host);
            this._threadsHost = host;
            if (this._pinsHookId === null) {
                const onPins = setting => {
                    if (setting?.key === `${loreRefBoard_MODULE_SCOPE}.pins`) this._pinsChanged().catch(() => {});
                };
                this._pinsHookId = Hooks.on("updateSetting", onPins);
                this._pinsCreateHookId = Hooks.on("createSetting", onPins);
            }
            await loreRefBoard_setupThreadsView(host);
        }
    }

    _openViewer(src, folderId) {
        const folder = this._gallery.folders.find(f => f.id === folderId);
        loreRefBoard_openWindow(new LoreRefBoardPinImageViewer({
            src,
            folderName: folder?.name ?? this._gallery.name,
            folderPath: folder?.path ?? "",
            pinId: this._pin.id,
            tabId: this._tabId,
        }));
    }

    async _removeImage(src, folderId) {
        const folder = this._gallery.folders.find(f => f.id === folderId);
        if (!folder) return;
        const ok = await loreRefBoard_Dialog.confirm({
            classes: ["lore-rb-dialog"],
            position: { width: 400 },
            window: { title: game.i18n.localize("lore-reference-board.Gallery.RemoveImage") },
            content: game.i18n.format("lore-reference-board.Gallery.RemoveImageContent", { src: loreRefBoard_escapeHtml(src) }),
            rejectClose: false,
        });
        if (!ok) return;
        folder.images = folder.images.filter(i => i !== src);
        await loreRefBoard_clearLoreForImage(src);
        await this._clearRemovedImages([src]);
        await this._save();
        await this.render();
    }

    async _clearRemovedImages(srcs) {
        const left = new Set(this._gallery.folders.flatMap(f => f.images ?? []));
        await loreRefBoard_clearImagesData(this._pin.id, [...new Set(srcs)].filter(src => !left.has(src)));
    }

    _imageActions(src, folderId) {
        return [
            { id: "open", icon: "fa-image", label: game.i18n.localize("lore-reference-board.Switchboard.Menu.OpenImage"), run: () => this._openViewer(src, folderId) },
            { id: "token", icon: "fa-user-circle", label: game.i18n.localize("lore-reference-board.ImageViewer.BtnToken"), run: () => loreRefBoard_createTokenForImage({ pinId: this._pin.id, src }) },
            { id: "remove", icon: "fa-trash", label: game.i18n.localize("lore-reference-board.Gallery.RemoveImage"), danger: true, run: () => this._removeImage(src, folderId) },
        ];
    }

    async _save() {
        const pins = await loreRefBoard_loadPinsForTab(this._tabId);
        const idx = pins.findIndex(p => p.id === this._pin.id);
        if (idx === -1) return;

        pins[idx].gallery = {
            name: this._gallery.name,
            folders: this._gallery.folders.map(f => ({ ...f })),
        };
        if (this._gallery.name) pins[idx].title = this._gallery.name;

        await loreRefBoard_savePinsForTab(this._tabId, pins);
        this._pin = pins[idx];

        if (this._boardApp) await this._boardApp.renderPins(this._boardApp._htmlRef);
    }

    async _loadPinThreads() {
        const t = this._pin?.threads;
        return {
            groups: Array.isArray(t?.groups) ? t.groups : [],
            rows: Array.isArray(t?.rows) ? t.rows : [],
        };
    }

    async _savePinThreads(data, base = null) {
        const pins = await loreRefBoard_loadPinsForTab(this._tabId);
        const idx = pins.findIndex(p => p.id === this._pin.id);
        if (idx === -1) return;
        pins[idx].threads = loreRefBoard_mergeThreads(base, data, pins[idx].threads ?? null);
        this._pin = pins[idx];
        await loreRefBoard_savePinsForTab(this._tabId, pins);
    }

    // Pin journal pane helpers
    async _saveJournal(journalId, journalName = null) {
        const pins = await loreRefBoard_loadPinsForTab(this._tabId);
        const idx = pins.findIndex(p => p.id === this._pin.id);
        if (idx === -1) return;
        pins[idx].journal = journalId || "";
        pins[idx].journalName = journalName || "";
        this._journalId = journalId || null;
        await loreRefBoard_savePinsForTab(this._tabId, pins);
        this._pin = pins[idx];
        // refresh the board's pin layer so the broken badge clears
        if (this._boardApp?.rendered) {
            await this._boardApp.renderPins(this._boardApp._htmlRef).catch(() => {});
        }
    }

    async _onPinJournalDrop(ev) {
        let data;
        try {
            data = JSON.parse(ev.dataTransfer.getData("text/plain"));
        } catch {
            ui.notifications.warn(game.i18n.localize("lore-reference-board.Lore.DropReadFail"));
            return;
        }

        let journalId = null;
        let journalName = null;
        if (data.type === "JournalEntry") {
            const entry = await fromUuid(data.uuid ?? "").catch(() => null);
            journalId = entry?.uuid ?? null;
            journalName = entry?.name ?? null;
        } else if (data.type === "JournalEntryPage") {
            const page = await fromUuid(data.uuid ?? "").catch(() => null);
            journalId = page?.parent?.uuid ?? null;
            journalName = page?.parent?.name ?? null;
        }

        if (!journalId) {
            ui.notifications.warn(game.i18n.localize("lore-reference-board.Lore.DropWarn"));
            return;
        }

        try {
            await this._saveJournal(journalId, journalName);
        } catch (err) {
            console.error("LoreReferenceBoard | failed to save pin journal on drop:", err);
            ui.notifications.error(game.i18n.localize("lore-reference-board.Lore.SaveLinkFail"));
            return;
        }
        await this.render();
    }

    async _createPinJournal() {
        const uid = foundry.utils.randomID();
        const inputId = `pgj-name-${uid}`;
        const defaultName = this._gallery.name || game.i18n.localize("lore-reference-board.Pin.LoreEntryDefault");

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

        await this._saveJournal(entry.uuid, entry.name);
        await this.render();
        entry.sheet.render(true);
    }

    async _openPinJournalSheet() {
        const entry = await loreRefBoard_resolveJournalRef(this._journalId);
        if (entry) {
            entry.sheet.render(true);
        } else {
            ui.notifications.warn(game.i18n.localize("lore-reference-board.Lore.JournalNotFound"));
        }
    }

    async _unlinkPinJournal() {
        const confirmed = await loreRefBoard_Dialog.confirm({
            classes: ["lore-rb-dialog"],
            position: { width: 400 },
            window: { title: game.i18n.localize("lore-reference-board.Lore.UnlinkTitle") },
            content: game.i18n.localize("lore-reference-board.Pin.UnlinkPinContent"),
            rejectClose: false,
        });
        if (!confirmed) return;
        await this._saveJournal(null);
        await this.render();
    }

    async _registerPinJournalUpdateHook() {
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
            if (!loreRefBoard_refreshJournalPage(this.element?.querySelector(".pgj-content"), page, changes)) this.render();
        });
    }

    async close(options) {
        if (this._updateHookId !== null) {
            Hooks.off("updateJournalEntryPage", this._updateHookId);
            this._updateHookId = null;
        }
        if (this._pinsHookId !== null) {
            Hooks.off("updateSetting", this._pinsHookId);
            Hooks.off("createSetting", this._pinsCreateHookId);
            this._pinsHookId = null;
            this._pinsCreateHookId = null;
        }
        this._threadsHost = null;
        if (loreRefBoard_sbPopOpenFor({ kind: "pin", tabId: this._tabId, pinId: this._pin.id })) loreRefBoard_sbClosePop();
        if (this._threadsOutsideClickHandler) {
            this._threadsOutsidePage?.removeEventListener("click", this._threadsOutsideClickHandler, true);
            this._threadsOutsideClickHandler = null;
        }
        return super.close(options);
    }

    // File / folder picker helpers
    static _pickFolder(startPath = "", startSource = "data") {
        return new Promise((resolve) => {
            let resolved = false;
            const FP = loreRefBoard_filePickerImpl();
            const fp = new FP({
                type: "folder",
                current: startPath,
                activeSource: startSource,
                callback: (path) => {
                    resolved = true;
                    resolve({ path, source: fp.activeSource ?? startSource });
                },
            });
            const origClose = fp.close.bind(fp);
            fp.close = async (...args) => {
                if (!resolved) resolve(null);
                return origClose(...args);
            };
            loreRefBoard_openPicker(fp);
        });
    }

    static async _promptFolderRename(folder) {
        const uid = foundry.utils.randomID();
        const inputId = `pg-rename-${uid}`;

        const waitPromise = loreRefBoard_Dialog.wait({
            window: { title: game.i18n.localize("lore-reference-board.Gallery.EditFolder") },
            classes: ["lore-rb-dialog"],
            position: { width: 380 },
            content: `<form>
                    <div style="padding:6px 0">
                        <label style="display:block;margin-bottom:4px;font-weight:bold">${game.i18n.localize("lore-reference-board.Gallery.FolderNameLabel")}</label>
                        <input id="${inputId}" name="${inputId}" type="text" value="${loreRefBoard_escapeHtml(folder.name)}"
                               style="width:100%" autofocus />
                    </div>
                </form>`,
            buttons: [
                {
                    action: "save",
                    label: game.i18n.localize("lore-reference-board.Common.Save"),
                    default: true,
                    callback: (_ev, btn) => ({
                        action: "save",
                        name: btn.closest("dialog")?.querySelector(`#${inputId}`)?.value?.trim() ?? folder.name,
                    }),
                },
                { action: "cancel", label: game.i18n.localize("lore-reference-board.Common.Cancel") },
                { action: "delete", label: game.i18n.localize("lore-reference-board.Gallery.DeleteFolder"), callback: () => ({ action: "delete" }) },
            ],
            rejectClose: true,
        });

        loreRefBoard_attachDialogValidation(inputId, "save", [inputId]);

        let result;
        try { result = await waitPromise; } catch { return null; }
        if (!result || result === "cancel") return null;
        return result;
    }

    static async _promptFolderPath(defaultPath = "", defaultSource = "data") {
        const uid = foundry.utils.randomID();
        const inputId = `pg-fp-input-${uid}`;
        const browseBtnId = `pg-fp-browse-${uid}`;
        let currentSource = defaultSource;

        const waitPromise = loreRefBoard_Dialog.wait({
            window: { title: game.i18n.localize("lore-reference-board.Gallery.FolderPath") },
            classes: ["lore-rb-dialog"],
            position: { width: 440 },
            content: `<form>
                    <div style="padding:6px 0">
                        <label style="display:block;margin-bottom:4px;font-weight:bold">
                            ${game.i18n.localize("lore-reference-board.Gallery.FolderPathLabel")}
                            <span style="font-weight:normal;color:#999;font-size:11px">${game.i18n.localize("lore-reference-board.Gallery.FolderPathOptional")}</span>
                        </label>
                        <div style="display:flex;gap:6px;align-items:center">
                            <input id="${inputId}" type="text" value="${loreRefBoard_escapeHtml(defaultPath)}"
                                   style="flex:1;min-width:0;box-sizing:border-box"
                                   placeholder="${game.i18n.localize("lore-reference-board.Gallery.FolderPathPlaceholder")}" />
                            <button type="button" id="${browseBtnId}"
                                style="width:auto;white-space:nowrap;flex-shrink:0;display:inline-flex;align-items:center">
                                ${game.i18n.localize("lore-reference-board.Common.Browse")}
                            </button>
                        </div>
                        <p style="margin:6px 0 0;font-size:11px;color:#aaa">
                            ${game.i18n.localize("lore-reference-board.Gallery.FolderPathNote")}
                        </p>
                    </div>
                </form>`,
            buttons: [
                {
                    action: "ok",
                    label: game.i18n.localize("lore-reference-board.Common.OK"),
                    default: true,
                    callback: (_ev, btn) => ({
                        path: btn.closest("dialog")?.querySelector(`#${inputId}`)?.value?.trim() ?? "",
                        source: currentSource,
                    }),
                },
                { action: "cancel", label: game.i18n.localize("lore-reference-board.Common.Cancel") },
            ],
            rejectClose: true,
        });

        // Attach the folder picker to the Browse button.
        loreRefBoard_afterDialogRender(() => {
            const btn = loreRefBoard_byId(browseBtnId);
            if (!btn) return false;
            btn.addEventListener("click", async () => {
                const pathInput = loreRefBoard_byId(inputId);
                const picked = await LoreRefBoardPinGalleryApp._pickFolder(
                    pathInput?.value ?? "", currentSource
                );
                if (picked) {
                    currentSource = picked.source;
                    if (pathInput) pathInput.value = picked.path;
                }
            });
            return true;
        });

        let result;
        try { result = await waitPromise; } catch { return null; }
        if (result === "cancel") return null;
        return result;
    }

    static async _promptText(title, label, defaultVal = "", required = true) {
        const uid = foundry.utils.randomID();
        const inputId = `pg-prompt-${uid}`;

        const waitPromise = loreRefBoard_Dialog.wait({
            window: { title },
            classes: ["lore-rb-dialog"],
            position: { width: 380 },
            content: `<form><div style="padding:6px 0">
                    <label style="display:block;margin-bottom:4px;font-weight:bold">${loreRefBoard_escapeHtml(label)}</label>
                    <input id="${inputId}" type="text" value="${loreRefBoard_escapeHtml(defaultVal)}" style="width:100%" autofocus />
                </div></form>`,
            buttons: [
                {
                    action: "ok",
                    label: game.i18n.localize("lore-reference-board.Common.OK"),
                    default: true,
                    callback: (_ev, btn) => btn.closest("dialog")?.querySelector(`#${inputId}`)?.value ?? "",
                },
                { action: "cancel", label: game.i18n.localize("lore-reference-board.Common.Cancel") },
            ],
            rejectClose: true,
        });

        if (required) loreRefBoard_attachDialogValidation(inputId, "ok", [inputId]);

        let result;
        try { result = await waitPromise; } catch { return null; }
        if (result === "cancel") return null;
        return result ?? null;
    }
}

export { LoreRefBoardPinGalleryApp };
