import { loreRefBoard_Dialog, loreRefBoard_isMove } from "./compat.js";
import { loreRefBoard_setupFactionTab } from "./faction-canvas.js";
import { loreRefBoard_applyTabRowLimit, loreRefBoard_bindLayerBar, loreRefBoard_bindNewTab, loreRefBoard_bindSceneBar, loreRefBoard_bindTabSettings, loreRefBoard_bindTabStrip, loreRefBoard_bindToolbar, loreRefBoard_restoreWindowPos } from "./lrb-app-shell.js";
import { loreRefBoard_addDocumentTabDialog, loreRefBoard_addFactionTabDialog, loreRefBoard_addImageTabDialog, loreRefBoard_addReferenceTabDialog, loreRefBoard_addTabDialog, loreRefBoard_addTabTypeDialog, loreRefBoard_addThreadsTabDialog, loreRefBoard_documentTabSettingsDialog, loreRefBoard_factionTabSettingsDialog, loreRefBoard_finishAddTab, loreRefBoard_referenceTabSettingsDialog, loreRefBoard_tabSettingsDialog, loreRefBoard_threadsTabSettingsDialog, loreRefBoard_typeButtonsHtml } from "./lrb-tab-dialogs.js";
import { loreRefBoard_setupDocumentTab } from "./lrb-tab-document.js";
import { loreRefBoard_buildPinElement, loreRefBoard_pinDialog, loreRefBoard_renderPins, loreRefBoard_setupImageTab } from "./lrb-tab-image.js";
import { loreRefBoard_setupReferenceTab } from "./lrb-tab-reference.js";
import { loreRefBoard_setupThreadsTab } from "./lrb-tab-threads.js";
import { loreRefBoard_MODULE_ICON, loreRefBoard_MODULE_SCOPE } from "./module-init.js";
import { loreRefBoard_LAYER_ALL, loreRefBoard_adoptOrphanPins, loreRefBoard_ensureTabLayers, loreRefBoard_resolveActiveLayerId } from "./pin-layers.js";
import { loreRefBoard_sceneFrozenDims } from "./scene-source.js";
import { loreRefBoard_setupSearchPanel } from "./search.js";
import { loreRefBoard_loadCastDataMap, loreRefBoard_loadTabs, loreRefBoard_saveTabs, loreRefBoard_stripSeen, loreRefBoard_tabSeen } from "./storage.js";
import { loreRefBoard_escapeHtml, loreRefBoard_loadLib, loreRefBoard_loadPanzoomInto } from "./utils.js";

var { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

class LoreRefBoardApp extends HandlebarsApplicationMixin(ApplicationV2) {
    constructor(options = {}) {
        super(options);
        this.placingPin = false;
        this._panzoom = null;
        this._mapWrapEl = null;
        this._mapResizeObs = null;
        this._htmlRef = null;
        this._maximized = false;
        this._teardown = [];
        this._renderGen = 0;

        this.activeTab = null;
        this._imgNaturalW = 0;
        this._imgNaturalH = 0;
        this._imgNaturalTab = null;
        this._places = null;
        this._stripPlace = {};
        this._skipPosSave = false;
        this._positionRestored = false;

        this._pinDrag = {
            active: false,
            pinId: null,
            startX: 0,
            startY: 0,
            didDrag: false,
            offsetXPx: 0,
            offsetYPx: 0,
        };

        this.reorderMode = false;
        this._dragTabId = null;

        this._faction = {
            panzoom: null,
            canvasWrapEl: null,
            canvasViewportEl: null,
            onCanvasPanStart: null,
            onPanzoomZoom: null,
            relMode: false,
            relFirst: null,
            standingPanelOpen: false,
            uuidOk: null,
            circles: null,
            circleGeom: null,
            relLines: null,
            focus: null,
            fitWatch: null,
        };
    }


    static DEFAULT_OPTIONS = {
        id: "lore-reference-board",
        classes: ["lore-reference-board", "lore-rb-window", "themed", "theme-dark"],
        window: { title: "lore-reference-board.App.Title", icon: loreRefBoard_MODULE_ICON, resizable: true },
        position: { width: 1020, height: 680 },
    };

    static PARTS = {
        main: { template: "modules/lore-reference-board/templates/lore-reference-board-mapboard.html" },
    };

    get title() { return game.i18n.localize("lore-reference-board.App.Title"); }

    async _prepareContext(options) {
        await Promise.all(["panzoom", "marked"].map(name => loreRefBoard_loadLib(name).catch(() => null)));
        const tabs = await loreRefBoard_loadTabs();
        const hasCastEntries = Object.keys(await loreRefBoard_loadCastDataMap()).length > 0;

        this._cachedSceneFrozen = null;

        for (const t of tabs) {
            if (t.pinned === undefined) t.pinned = false;
            if (!t.type) t.type = "image";
        }

        if (!tabs.length) {
            this.activeTab = null;
            this._cachedActiveTabImg = "";
            this._cachedCurrentTab = null;
            this._tabSeen = loreRefBoard_tabSeen(null);
            this._stripSeen = loreRefBoard_stripSeen(tabs);
            this.placingPin = false;
            this.reorderMode = false;

            return {
                tabs: [],
                activeTab: null,
                noTabs: true,
                isImageTab: false,
                isDocumentTab: false,
                isReferenceTab: false,
                isFactionTab: false,
                isThreadsTab: false,
                hasCastEntries,
            };
        }

        if (!this.activeTab) this.activeTab = tabs[0].id;
        if (!tabs.find((t) => t.id === this.activeTab)) this.activeTab = tabs[0].id;

        const currentTab = tabs.find(t => t.id === this.activeTab) ?? null;

        // Self-heal: make sure every tab has a layer and pins aren't orphaned
        if (currentTab?.type === "image") {
            if (loreRefBoard_ensureTabLayers(currentTab)) await loreRefBoard_saveTabs(tabs);
            await loreRefBoard_adoptOrphanPins(currentTab);
        }

        this._cachedActiveTabImg = currentTab?.img ?? "";
        this._cachedCurrentTab = currentTab;
        this._tabSeen = loreRefBoard_tabSeen(currentTab);
        this._stripSeen = loreRefBoard_stripSeen(tabs);

        const pinnedTabs = tabs.filter(t => t.pinned);
        const unpinnedTabs = tabs.filter(t => !t.pinned);
        const displayTabs = (pinnedTabs.length && unpinnedTabs.length)
            ? [...pinnedTabs, { isDivider: true }, ...unpinnedTabs]
            : [...pinnedTabs, ...unpinnedTabs];

        const isImageTab = currentTab?.type === "image";
        if (!isImageTab) this.placingPin = false;

        let activeLayerId = null;
        let layers = [];
        if (isImageTab && currentTab) {
            layers = Array.isArray(currentTab.layers) ? currentTab.layers : [];
            activeLayerId = loreRefBoard_resolveActiveLayerId(currentTab);
            // No placement while set to All
            if (activeLayerId === loreRefBoard_LAYER_ALL) this.placingPin = false;
        }
        this._activeLayerId = activeLayerId;

        const isSceneTab = isImageTab && currentTab?.imgSource === "scene"
            && Array.isArray(currentTab.sceneImages) && currentTab.sceneImages.length > 0;
        let sceneCtx = { isSceneTab: false };
        if (isSceneTab) {
            const imgs = currentTab.sceneImages;
            const sIdx = Math.min(Math.max(0, currentTab.sceneIndex ?? 0), imgs.length - 1);
            const frozen = loreRefBoard_sceneFrozenDims(imgs);
            this._cachedSceneFrozen = (frozen.w > 0 && frozen.h > 0) ? frozen : null;
            this._cachedActiveTabImg = imgs[sIdx]?.src ?? currentTab.img ?? "";
            sceneCtx = {
                isSceneTab: true,
                sceneImages: imgs.map((im, i) => ({ label: im.label, index: i, isActive: i === sIdx })),
                sceneActiveLabel: imgs[sIdx]?.label ?? "",
                sceneImageCount: imgs.length,
            };
        }

        return {
            tabs: displayTabs,
            activeTab: this.activeTab,
            noTabs: false,
            isImageTab,
            activeLayerId,
            isAllLayer: activeLayerId === loreRefBoard_LAYER_ALL,
            layers: layers.map(l => ({ id: l.id, name: l.name, color: l.color, isActive: l.id === activeLayerId })),
            activeLayerName: activeLayerId === loreRefBoard_LAYER_ALL
                ? game.i18n.localize("lore-reference-board.Layers.All")
                : (layers.find(l => l.id === activeLayerId)?.name ?? ""),
            activeLayerColor: (layers.find(l => l.id === activeLayerId)?.color) ?? "#3498db",
            isDocumentTab: currentTab?.type === "document",
            isReferenceTab: currentTab?.type === "reference",
            isFactionTab: currentTab?.type === "faction",
            isThreadsTab: currentTab?.type === "threads",
            hasCastEntries,
            ...sceneCtx,
            typeIcons: {
                image: "fa-image",
                document: "fa-file-lines",
                reference: "fa-table-cells",
                faction: "fa-people-group",
                threads: "fa-timeline",
            },
        };
    }

    async _pinDialog({ pin, isNew }) {
        return loreRefBoard_pinDialog({ pin, isNew });
    }

    async _addTabDialog(presetType = null) {
        return loreRefBoard_addTabDialog(this, presetType);
    }

    _typeButtonsHtml(idPrefix) {
        return loreRefBoard_typeButtonsHtml(idPrefix);
    }

    async _addTabTypeDialog() {
        return loreRefBoard_addTabTypeDialog(this);
    }

    async _finishAddTab(res) {
        return loreRefBoard_finishAddTab(this, res);
    }

    async _addImageTabDialog() {
        return loreRefBoard_addImageTabDialog(this);
    }

    async _addDocumentTabDialog() {
        return loreRefBoard_addDocumentTabDialog(this);
    }

    async _addReferenceTabDialog() {
        return loreRefBoard_addReferenceTabDialog(this);
    }

    async _addFactionTabDialog() {
        return loreRefBoard_addFactionTabDialog(this);
    }

    async _addThreadsTabDialog() {
        return loreRefBoard_addThreadsTabDialog(this);
    }

    async _tabSettingsDialog(tab) {
        return loreRefBoard_tabSettingsDialog(this, tab);
    }

    async _documentTabSettingsDialog(tab) {
        return loreRefBoard_documentTabSettingsDialog(this, tab);
    }

    async _factionTabSettingsDialog(tab) {
        return loreRefBoard_factionTabSettingsDialog(this, tab);
    }

    async _threadsTabSettingsDialog(tab) {
        return loreRefBoard_threadsTabSettingsDialog(this, tab);
    }

    async _referenceTabSettingsDialog(tab) {
        return loreRefBoard_referenceTabSettingsDialog(this, tab);
    }

    _runTeardown() {
        this._renderGen++;
        for (const fn of this._teardown.splice(0).reverse()) {
            try { fn(); } catch (err) { console.warn("[lore-reference-board] tab cleanup failed", err); }
        }
    }

    scrollPlace(key) {
        if (this._places?.tab !== this.activeTab) this._places = { tab: this.activeTab, at: {} };
        return this._places.at[key] ??= {};
    }

    onTeardown(fn, gen) {
        if (gen !== this._renderGen) fn();
        else this._teardown.push(fn);
    }

    _onDetach(from, to) {
        super._onDetach?.(from, to);
        this._afterMove(to);
    }

    _onAttach(from, to) {
        super._onAttach?.(from, to);
        this._afterMove(to);
    }

    async _afterMove(to) {
        await loreRefBoard_loadPanzoomInto(to?.defaultView).catch(() => null);
        if (this.rendered) await this.render();
    }

    async _onRender(context, options) {
        if (loreRefBoard_isMove(options)) return;
        this._runTeardown();
        const html = $(this.element);
        this._htmlRef = html;
        loreRefBoard_restoreWindowPos(this);
        loreRefBoard_applyTabRowLimit(this, html);
        loreRefBoard_bindTabStrip(this, html);
        loreRefBoard_bindNewTab(this, html);
        loreRefBoard_bindToolbar(this, html);
        loreRefBoard_bindTabSettings(this, html);
        loreRefBoard_bindLayerBar(this, html);
        loreRefBoard_bindSceneBar(this, html);
        loreRefBoard_setupSearchPanel(this, this.element);

        const currentTab = this._cachedCurrentTab;
        if (currentTab?.type === "document") {
            this._setupDocumentTab(html, currentTab).catch(err =>
                console.error("[lore-reference-board] _setupDocumentTab failed", err)
            );
            return;
        }
        if (currentTab?.type === "reference") {
            this._setupReferenceTab(html, currentTab).catch(err =>
                console.error("[lore-reference-board] _setupReferenceTab failed", err)
            );
            return;
        }
        if (currentTab?.type === "faction") {
            loreRefBoard_setupFactionTab(this, html, currentTab).catch(err =>
                console.error("[lore-reference-board] loreRefBoard_setupFactionTab failed", err)
            );
            return;
        }
        if (currentTab?.type === "threads") {
            this._setupThreadsTab(html, currentTab).catch(err =>
                console.error("[lore-reference-board] _setupThreadsTab failed", err)
            );
            return;
        }
        loreRefBoard_setupImageTab(this, html);
    }


    // Document tab rendering
    async _setupDocumentTab(html, tab) {
        return loreRefBoard_setupDocumentTab(this, html, tab);
    }

    async _setupReferenceTab(html, tab) {
        return loreRefBoard_setupReferenceTab(this, html, tab);
    }

    async _setupThreadsTab(html, tab) {
        return loreRefBoard_setupThreadsTab(this, html, tab);
    }


    // Deal Cards Dialog
    async _dealCardsDialog(deck) {
        const L = key => game.i18n.localize(`lore-reference-board.ReferenceTab.${key}`);

        // Collect all card hands in the world
        const hands = game.cards.filter(c => c.type === "hand");
        if (!hands.length) {
            ui.notifications.warn(L("DealNoHands"));
            return;
        }

        const maxCards = deck.cards?.size ?? 1;

        const content = `
          <form>
            <div style="display:flex;flex-direction:column;gap:12px;padding:6px 0">
              <div>
                <label style="display:block;margin-bottom:4px;font-weight:bold">${L("DealHandLabel")}</label>
                <select name="targetHand" style="width:100%;color-scheme:dark">
                  ${hands.map(h => `<option value="${loreRefBoard_escapeHtml(h.id)}">${loreRefBoard_escapeHtml(h.name)}</option>`).join("")}
                </select>
              </div>
              <div>
                <label style="display:block;margin-bottom:4px;font-weight:bold">${L("DealCountLabel")}</label>
                <input type="number" name="dealCount" value="1" min="1" max="${maxCards}"
                       style="width:100%;box-sizing:border-box" />
              </div>
            </div>
          </form>`;

        const result = await loreRefBoard_Dialog.wait({
            window: { title: L("DealTitle") },
            classes: ["lore-rb-dialog"],
            position: { width: 340 },
            content,
            buttons: [
                {
                    action: "deal",
                    label: L("DealBtn"),
                    default: true,
                    callback: (_ev, btn) => {
                        const form = btn.closest("dialog")?.querySelector("form")?.elements;
                        return {
                            handId: form?.targetHand?.value ?? null,
                            count: Math.max(1, parseInt(form?.dealCount?.value) || 1),
                        };
                    },
                },
                { action: "cancel", label: game.i18n.localize("lore-reference-board.Common.Cancel") },
            ],
            rejectClose: false,
        });

        if (result === "cancel" || !result?.handId) return;

        const targetHand = game.cards.get(result.handId);
        if (!targetHand) return;

        await deck.deal([targetHand], result.count);
    }


    // Pin Rendering
    async buildPinElement(pin, zoom = 1, imgRect = null, containerW = 0, containerH = 0) {
        return loreRefBoard_buildPinElement(this, pin, zoom, imgRect, containerW, containerH);
    }

    async renderPins(html) {
        return loreRefBoard_renderPins(this, html);
    }


    async close(options) {
        if (this._closing) return this._closing;
        if (game.loreReferenceBoardAppInstance === this) game.loreReferenceBoardAppInstance = null;
        const run = (async () => {
            this._runTeardown();
            if (!this._skipPosSave && !this.window?.windowId) {
            const pos = this.position;
            if (pos?.width && pos?.height) {
                try {
                    await game.settings.set(loreRefBoard_MODULE_SCOPE, "windowPos", {
                        left: pos.left,
                        top: pos.top,
                        width: pos.width,
                        height: pos.height,
                    });
                } catch { }
            }
            }
            return super.close(options);
        })();
        this._closing = run;
        LoreRefBoardApp.closing = run;
        run.catch(() => {}).finally(() => {
            this._closing = null;
            if (LoreRefBoardApp.closing === run) LoreRefBoardApp.closing = null;
        });
        return run;
    }
}

export { LoreRefBoardApp };
