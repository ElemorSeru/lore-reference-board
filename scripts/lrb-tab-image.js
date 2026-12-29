import { loreRefBoard_Dialog, loreRefBoard_byId, loreRefBoard_openWindow } from "./compat.js";
import { loreRefBoard_enrichJournalPage, loreRefBoard_getJournalPages, loreRefBoard_wirePageNav, loreRefBoard_resolveJournalRef } from "./journal-helpers.js";
import { loreRefBoard_syncMapZoomBar } from "./lrb-app-shell.js";
import { LoreRefBoardPinGalleryApp } from "./pin-gallery-app.js";
import { loreRefBoard_LAYER_ALL, loreRefBoard_layerExists } from "./pin-layers.js";
import { loreRefBoard_clearPinsData, loreRefBoard_loadPinsForTab, loreRefBoard_loadTabs, loreRefBoard_savePinsForTab, loreRefBoard_saveTabs } from "./storage.js";
import { loreRefBoard_sbDropTarget, loreRefBoard_sbMountMapStrip, loreRefBoard_sbOpenMenu, loreRefBoard_sbPinBadge, loreRefBoard_sbWatchPinBadges } from "./switchboard-ui.js";
import { loreRefBoard_attachDialogValidation, loreRefBoard_computeImageRect, loreRefBoard_escapeHtml, loreRefBoard_fetchSvgData, loreRefBoard_isSvgIcon, loreRefBoard_isVideoPath, loreRefBoard_panzoomOf, loreRefBoard_pickImagePath, loreRefBoard_pinIconUrl, loreRefBoard_stillVideo, loreRefBoard_viewOf } from "./utils.js";

async function loreRefBoard_pinDialog({ pin, isNew }) {
        const L = key => game.i18n.localize(`lore-reference-board.Pin.Icons.${key}`);
        const faIcons = [
            { value: "fas fa-location-dot", label: L("LocationDot") },
            { value: "fas fa-dragon", label: L("Dragon") },
            { value: "fas fa-book", label: L("Book") },
            { value: "fas fa-shield-alt", label: L("Shield") },
            { value: "fas fa-scroll", label: L("Scroll") },
            { value: "fas fa-treasure-chest", label: L("TreasureChest") },
            { value: "fas fa-map-pin", label: L("MapPin") },
            { value: "fas fa-skull", label: L("Skull") },
            { value: "fas fa-dungeon", label: L("Dungeon") },
            { value: "fas fa-tower-observation", label: L("TowerObservation") },
        ];
        const svgIcons = [
            "anchor", "angel", "aura", "cancel", "card-hand", "castle", "cave",
            "city", "clockwork", "daze", "door-closed", "door-steel", "explosion",
            "eye", "falling", "hazard", "house", "item-bag", "mountain", "oak",
            "obelisk", "padlock", "pawprint", "pill", "poison", "radiation",
            "ruins", "sleep", "sword", "teleport", "temple", "tower", "tower-flag",
            "trap", "village", "waterfall", "whale", "windmill",
        ].map(name => ({
            value: `icons/svg/${name}.svg`,
            label: L(name.split("-").map(w => w[0].toUpperCase() + w.slice(1)).join("")),
        }));

        const current = {
            icon: pin?.icon ?? "fas fa-location-dot",
            color: pin?.color ?? "#e74c3c",
            title: pin?.title ?? "",
            description: pin?.description ?? "",
            journal: pin?.journal ?? "",
        };

        let pinJournalId = current.journal || null;
        let pinJournalName = pin?.journalName || null;

        const uid = foundry.utils.randomID();
        const idColor = `lr-pin-color-${uid}`;
        const idIcon = `lr-pin-icon-${uid}`;
        const idPreview = `lr-pin-preview-${uid}`;
        const idUnlinked = `lr-pin-ju-${uid}`;
        const idLinked = `lr-pin-jl-${uid}`;
        const idJTitle = `lr-pin-jt-${uid}`;
        const idJContent = `lr-pin-jc-${uid}`;
        const idBtnCreate = `lr-pin-bc-${uid}`;
        const idBtnEdit = `lr-pin-be-${uid}`;
        const idBtnUnlink = `lr-pin-bu-${uid}`;

        const content = `
      <form>
        <div class="pd-layout">

          <!-- Left column: pin fields -->
          <div class="pd-left">

            <div class="pd-preview-wrap">
              <div id="${idPreview}" class="pd-preview-icon"></div>
            </div>

            <div class="pd-row">
              <div class="pd-field pd-field-flex">
                <label>${game.i18n.localize("lore-reference-board.Pin.FieldTitle")}</label>
                <input type="text" name="pTitle" value="${loreRefBoard_escapeHtml(current.title)}"
                       style="width:100%;box-sizing:border-box" />
              </div>
              <div class="pd-field pd-field-color">
                <label>${game.i18n.localize("lore-reference-board.Pin.FieldColor")}</label>
                <input id="${idColor}" type="color" name="pColor"
                       value="${loreRefBoard_escapeHtml(current.color)}" />
              </div>
            </div>

            <div class="pd-field">
              <label>${game.i18n.localize("lore-reference-board.Pin.FieldIcon")}</label>
              <select id="${idIcon}" name="pIcon" style="width:100%;box-sizing:border-box">
                ${[...faIcons, ...svgIcons].map(ic =>
                    `<option value="${loreRefBoard_escapeHtml(ic.value)}"${ic.value === current.icon ? " selected" : ""}>${loreRefBoard_escapeHtml(ic.label)}</option>`
                ).join("")}
              </select>
            </div>

            <div class="pd-field">
              <label>${game.i18n.localize("lore-reference-board.Pin.FieldDescription")}</label>
              <textarea name="pDesc" rows="5"
                        style="width:100%;box-sizing:border-box;resize:vertical">${loreRefBoard_escapeHtml(current.description)}</textarea>
            </div>

          </div><!-- /pd-left -->

          <!-- Right column: journal linking panel -->
          <div class="pd-right">

            <div class="pd-journal-label">
              <i class="fas fa-book"></i> ${game.i18n.localize("lore-reference-board.Pin.LinkedJournal")}
            </div>

            <!-- Unlinked state -->
            <div class="pd-journal-unlinked" id="${idUnlinked}">
              <div class="pd-journal-dropzone">
                <i class="fas fa-book pd-drop-icon"></i>
                <p class="pd-drop-primary">
                  ${game.i18n.localize("lore-reference-board.Pin.DropText")}
                </p>
                <div class="pd-drop-or">${game.i18n.localize("lore-reference-board.Pin.DropOr")}</div>
                <button type="button" class="pd-btn-create" id="${idBtnCreate}">
                  <i class="fas fa-plus"></i> ${game.i18n.localize("lore-reference-board.Pin.CreateLoreEntry")}
                </button>
              </div>
            </div>

            <!-- Linked state (hidden until a journal is linked) -->
            <div class="pd-journal-linked" id="${idLinked}" style="display:none">
              <div class="pd-linked-bar">
                <i class="fas fa-book-open"></i>
                <span class="pd-journal-title" id="${idJTitle}"></span>
                <button type="button" class="pd-btn-edit" id="${idBtnEdit}">
                  <i class="fas fa-edit"></i> ${game.i18n.localize("lore-reference-board.Lore.BtnEditLabel")}
                </button>
                <button type="button" class="pd-btn-unlink" id="${idBtnUnlink}">
                  <i class="fas fa-unlink"></i> ${game.i18n.localize("lore-reference-board.Common.Unlink")}
                </button>
              </div>
              <div class="pd-linked-content" id="${idJContent}">
                <em style="color:#a0a3ae;font-size:12px">${game.i18n.localize("lore-reference-board.Common.Loading")}</em>
              </div>
            </div>

          </div><!-- /pd-right -->

        </div><!-- /pd-layout -->
      </form>
    `;

        const _pinBtns = [
            {
                action: "save",
                label: game.i18n.localize("lore-reference-board.Common.Save"),
                default: true,
                callback: (_ev, btn) => {
                    const form = btn.closest("dialog")?.querySelector("form")?.elements;
                    return {
                        action: "save",
                        data: {
                            icon: form?.pIcon?.value ?? current.icon,
                            color: form?.pColor?.value ?? current.color,
                            title: (form?.pTitle?.value ?? "").trim(),
                            description: (form?.pDesc?.value ?? "").trim(),
                            journal: pinJournalId,
                            journalName: pinJournalName,
                        },
                    };
                },
            },
            { action: "cancel", label: game.i18n.localize("lore-reference-board.Common.Cancel") },
        ];
        if (!isNew) _pinBtns.splice(1, 0, { action: "delete", label: game.i18n.localize("lore-reference-board.Common.Delete"), callback: () => ({ action: "delete" }) });

        const waitPromise = loreRefBoard_Dialog.wait({
            window: { title: game.i18n.localize(isNew ? "lore-reference-board.Pin.DialogTitleNew" : "lore-reference-board.Pin.DialogTitleEdit") },
            classes: ["lore-rb-dialog", "lore-rb-pin-dialog"],
            position: { width: 760, height: 600 },
            content,
            buttons: _pinBtns,
            rejectClose: true,
        });

        const setupDialog = async () => {
            const colorInput = loreRefBoard_byId(idColor);
            if (!colorInput) return false;

            const iconSelect = loreRefBoard_byId(idIcon);
            const preview = loreRefBoard_byId(idPreview);
            const unlinkedEl = loreRefBoard_byId(idUnlinked);
            const linkedEl = loreRefBoard_byId(idLinked);
            const journalTitle = loreRefBoard_byId(idJTitle);
            const journalCont = loreRefBoard_byId(idJContent);
            const btnCreate = loreRefBoard_byId(idBtnCreate);
            const btnEdit = loreRefBoard_byId(idBtnEdit);
            const btnUnlink = loreRefBoard_byId(idBtnUnlink);
            if (!iconSelect || !preview || !unlinkedEl || !linkedEl) return false;

            // Live Pin Preview
            const updatePreview = () => {
                const iconVal = iconSelect.value;
                const colorVal = colorInput.value;
                if (loreRefBoard_isSvgIcon(iconVal)) {
                    preview.style.color = "";
                    const icon = loreRefBoard_escapeHtml(encodeURI(loreRefBoard_pinIconUrl(iconVal)).replace(/'/g, "%27"));
                    preview.innerHTML = `<span class="pd-preview-svg-mask" style="background-color:${loreRefBoard_escapeHtml(colorVal)};-webkit-mask-image:url('${icon}');mask-image:url('${icon}')"></span>`;
                } else {
                    preview.style.color = colorVal;
                    preview.innerHTML = `<i class="${loreRefBoard_escapeHtml(iconVal)}"></i>`;
                }
            };
            iconSelect.addEventListener("change", updatePreview);
            colorInput.addEventListener("input", updatePreview);
            updatePreview();

            // Footer buttons and capped column heights
            const _dialogEl = colorInput.closest(".application, .app, .dialog-v2, [data-appid]");
            const _footer = _dialogEl?.querySelector("footer") ?? _dialogEl?.querySelector(".form-footer");
            if (_footer) {
                _footer.style.display = "flex";
                _footer.style.justifyContent = "center";
                _footer.style.gap = "12px";
            }
            const _pdLeft = preview.closest(".pd-left");
            const _pdRight = preview.closest(".pd-layout")?.querySelector(".pd-right");
            const _pdLayout = preview.closest(".pd-layout");
            if (_pdLeft && _pdRight && _pdLayout) {
                const _capCols = () => {
                    const _wc = _pdLayout.closest(".window-content");
                    if (!_wc) return;
                    const _wcCS = loreRefBoard_viewOf(_wc).getComputedStyle(_wc);
                    const _plCS = loreRefBoard_viewOf(_pdLayout).getComputedStyle(_pdLayout);
                    const _btnBar = _dialogEl?.querySelector("footer") ?? _dialogEl?.querySelector(".form-footer") ?? _dialogEl?.querySelector(".dialog-buttons");
                    const _btnH = _btnBar ? _btnBar.offsetHeight : 0;
                    const _colH = _wc.clientHeight
                        - parseFloat(_wcCS.paddingTop)  - parseFloat(_wcCS.paddingBottom)
                        - parseFloat(_plCS.paddingTop)  - parseFloat(_plCS.paddingBottom)
                        - _btnH - 20;
                    _pdLeft.style.height = _colH + "px";
                    _pdRight.style.maxHeight = _colH + "px";
                };
                _capCols();
                const _colsObs = new (loreRefBoard_viewOf(_pdLayout).ResizeObserver)(_capCols);
                _colsObs.observe(_pdLayout.closest(".window-content") ?? _pdLeft);
            }

            // Journal state helpers
            const showLinked = async (journalId) => {
                const entry = await loreRefBoard_resolveJournalRef(journalId);
                unlinkedEl.style.display = "none";
                linkedEl.style.display = "flex";
                journalTitle.textContent = entry?.name
                    ?? (pinJournalName
                        ? game.i18n.format("lore-reference-board.Pin.JournalMissingNamed", { name: pinJournalName })
                        : game.i18n.localize("lore-reference-board.Pin.JournalMissingTitle"));

                linkedEl.querySelectorAll(".lrb-page-nav").forEach(el => el.remove());

                if (entry) {
                    // Render first page
                    const pages = loreRefBoard_getJournalPages(entry);
                    const firstPage = pages[0] ?? null;
                    journalCont.innerHTML = await loreRefBoard_enrichJournalPage(firstPage, entry);

                    await loreRefBoard_wirePageNav(journalCont, journalId);
                } else {
                    journalCont.innerHTML = `<em style="color:#c17e7e;font-size:12px">${loreRefBoard_escapeHtml(game.i18n.localize("lore-reference-board.Pin.JournalMissingHint"))}</em>`;
                }
            };

            const showUnlinked = () => {
                pinJournalId = null;
                pinJournalName = null;
                linkedEl.style.display = "none";
                unlinkedEl.style.display = "flex";
            };

            if (pinJournalId) {
                await showLinked(pinJournalId);
            }

            let dragDepth = 0;
            unlinkedEl.addEventListener("dragenter", (ev) => {
                ev.preventDefault();
                dragDepth++;
                unlinkedEl.classList.add("pd-drop-active");
            });
            unlinkedEl.addEventListener("dragleave", () => {
                dragDepth = Math.max(0, dragDepth - 1);
                if (dragDepth === 0) unlinkedEl.classList.remove("pd-drop-active");
            });
            unlinkedEl.addEventListener("dragover", (ev) => {
                ev.preventDefault();
                ev.dataTransfer.dropEffect = "link";
            });
            unlinkedEl.addEventListener("drop", async (ev) => {
                ev.preventDefault();
                dragDepth = 0;
                unlinkedEl.classList.remove("pd-drop-active");

                let data;
                try { data = JSON.parse(ev.dataTransfer.getData("text/plain")); }
                catch { ui.notifications.warn(game.i18n.localize("lore-reference-board.Pin.DropReadFail")); return; }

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
                    ui.notifications.warn(game.i18n.localize("lore-reference-board.Pin.DropWarn"));
                    return;
                }

                pinJournalId = journalId;
                pinJournalName = journalName;
                await showLinked(journalId);
            });

            // Create New Lore Entry
            btnCreate?.addEventListener("click", async () => {
                const titleFieldVal = btnCreate.closest("form")?.elements?.pTitle?.value?.trim();
                const defaultName = titleFieldVal || current.title || game.i18n.localize("lore-reference-board.Pin.LoreEntryDefault");
                const nameUid = foundry.utils.randomID();
                const nameInputId = `pd-name-${nameUid}`;

                let chosenName;
                try {
                    chosenName = await loreRefBoard_Dialog.wait({
                        window: { title: game.i18n.localize("lore-reference-board.Lore.NameEntryTitle") },
                        classes: ["lore-rb-dialog"],
                        content: `<form>
                                <div style="padding:6px 0">
                                    <label style="display:block;margin-bottom:4px;font-weight:bold">
                                        ${game.i18n.localize("lore-reference-board.Lore.JournalEntryName")}
                                    </label>
                                    <input id="${nameInputId}" name="${nameInputId}" type="text"
                                           value="${loreRefBoard_escapeHtml(defaultName)}"
                                           style="width:100%" autofocus />
                                </div>
                            </form>`,
                        buttons: [
                            {
                                action: "create",
                                label: game.i18n.localize("lore-reference-board.Common.Create"),
                                default: true,
                                callback: (_ev, btn) => btn.closest("dialog")?.querySelector(`#${nameInputId}`)?.value?.trim() || defaultName,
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
                        text: { content: "", format: CONST.JOURNAL_ENTRY_PAGE_FORMATS.HTML },
                    }],
                });
                if (!entry) return;

                pinJournalId = entry.uuid;
                pinJournalName = entry.name ?? null;
                await showLinked(entry.uuid);
                entry.sheet.render(true);
            });

            // Edit linked journal
            btnEdit?.addEventListener("click", async () => {
                const entry = await loreRefBoard_resolveJournalRef(pinJournalId);
                if (entry) entry.sheet.render(true);
                else ui.notifications.warn(game.i18n.localize("lore-reference-board.Pin.JournalNotFound"));
            });

            // Unlink journal
            btnUnlink?.addEventListener("click", async () => {
                const confirmed = await loreRefBoard_Dialog.confirm({
                    classes: ["lore-rb-dialog"],
                    position: { width: 400 },
                    window: { title: game.i18n.localize("lore-reference-board.Pin.UnlinkTitle") },
                    content: game.i18n.localize("lore-reference-board.Pin.UnlinkPinContent"),
                    rejectClose: false,
                });
                if (!confirmed) return;
                showUnlinked();
            });

            return true;
        };

        let tries = 0;
        const tick = () => {
            setupDialog().then(done => {
                if (done) return;
                if (++tries < 60) setTimeout(tick, 16);
            });
        };
        setTimeout(tick, 16);

        loreRefBoard_attachDialogValidation(idColor, "save", ["pTitle"]);

        try {
            return await waitPromise;
        } catch {
            return "cancel";
        }
    }


async function _loreRefBoard_openPinGallery(app, tabId, pinId) {
    const pin = (await loreRefBoard_loadPinsForTab(tabId)).find(p => p.id === pinId);
    if (!pin) return;
    const existingGallery = foundry.applications.instances.get("lore-reference-board-gallery");
    if (existingGallery) await existingGallery.close();
    loreRefBoard_openWindow(new LoreRefBoardPinGalleryApp({ pin, tabId, boardApp: app }));
}

async function loreRefBoard_removePin(app, tabId, pinId) {
    const ok = await loreRefBoard_Dialog.confirm({
        classes: ["lore-rb-dialog"],
        position: { width: 400 },
        window: { title: game.i18n.localize("lore-reference-board.Pin.RemoveTitle") },
        content: game.i18n.localize("lore-reference-board.Pin.RemoveContent"),
        rejectClose: false,
    });
    if (!ok) return false;
    const pins = await loreRefBoard_loadPinsForTab(tabId);
    const pin = pins.find(p => p.id === pinId);
    if (!pin) {
        ui.notifications.warn(game.i18n.localize("lore-reference-board.Pin.Gone"));
        return false;
    }
    await loreRefBoard_clearPinsData(pin);
    await loreRefBoard_savePinsForTab(tabId, pins.filter(p => p.id !== pinId));
    await loreRefBoard_renderPins(app, app._htmlRef);
    return true;
}

async function loreRefBoard_editPin(app, tabId, pinId) {
    const pin = (await loreRefBoard_loadPinsForTab(tabId)).find(p => p.id === pinId);
    if (!pin) return;
    const res = await loreRefBoard_pinDialog({ pin, isNew: false });
    if (!res || res === "cancel") return;
    if (res?.action === "delete") {
        await loreRefBoard_removePin(app, tabId, pinId);
        return;
    }
    if (res?.action !== "save") return;
    const pins = await loreRefBoard_loadPinsForTab(tabId);
    const idx = pins.findIndex(p => p.id === pinId);
    if (idx === -1) {
        ui.notifications.warn(game.i18n.localize("lore-reference-board.Pin.Gone"));
        return;
    }
    pins[idx] = { ...pins[idx], ...res.data };
    await loreRefBoard_savePinsForTab(tabId, pins);
    await loreRefBoard_renderPins(app, app._htmlRef);
}

function _loreRefBoard_pinActions(app, tabId, pinId) {
    const L = key => game.i18n.localize(`lore-reference-board.Switchboard.Menu.${key}`);
    const gallery = foundry.applications.instances.get("lore-reference-board-gallery");
    const actions = [];
    if (!(gallery?.rendered && gallery._pin?.id === pinId)) actions.push({ id: "gallery", icon: "fa-images", label: L("OpenGallery"), run: () => _loreRefBoard_openPinGallery(app, tabId, pinId) });
    actions.push({ id: "edit", icon: "fa-pen-to-square", label: L("EditPin"), run: () => loreRefBoard_editPin(app, tabId, pinId) });
    actions.push({ id: "remove", icon: "fa-trash", label: L("RemovePin"), danger: true, run: () => loreRefBoard_removePin(app, tabId, pinId) });
    return actions;
}

// Add Tab & Settings
function _loreRefBoard_releaseMap(app) {
    if (app._mapVideo) {
        app._mapVideo.removeAttribute("src");
        app._mapVideo.load();
        app._mapVideo = null;
    }
    if (app._mapResizeObs) {
        app._mapResizeObs.disconnect();
        app._mapResizeObs = null;
    }
    if (app._panzoom) {
        try {
            app._mapWrapEl?.removeEventListener("wheel", app._panzoom.zoomWithWheel);
        } catch { }
        try {
            app._panzoom.destroy();
        } catch { }
        app._panzoom = null;
        app._mapWrapEl = null;
    }
}

async function loreRefBoard_setupImageTab(app, html) {
    const gen = app._renderGen;
        // Map image
        html.find("#lr-map-image").css({ "background-image": "" });
        html.find(".lr-map-missing").remove();

        _loreRefBoard_releaseMap(app);
        app.onTeardown(() => _loreRefBoard_releaseMap(app), gen);

        const mapWrapEl = html.find("#lr-map-wrap")[0];
        const makePanzoom = loreRefBoard_panzoomOf(mapWrapEl);
        if (mapWrapEl && makePanzoom) {
            app._mapWrapEl = mapWrapEl;
            app._panzoom = makePanzoom(mapWrapEl, {
                maxScale: 5,
                minScale: 0.5,
                contain: "outside",
                excludeClass: "lr-pin",
            });
            mapWrapEl.addEventListener("wheel", app._panzoom.zoomWithWheel);
            mapWrapEl.addEventListener("panzoomchange", () => {
                const zoom = app._panzoom?.getScale?.() ?? 1;
                $(app._mapWrapEl).find(".lr-pin").css(
                    "transform", `translate(-50%, -100%) scale(${1 / zoom})`
                );
                loreRefBoard_syncMapZoomBar(html, zoom);
            });
            loreRefBoard_syncMapZoomBar(html, app._panzoom.getScale());
            const keep = app._mapKeep;
            app._mapKeep = null;
            if (keep?.tab === app.activeTab && Date.now() - keep.at < 5000) {
                app._panzoom.zoom(keep.scale, { animate: false });
                setTimeout(() => app._panzoom?.pan(keep.pan.x, keep.pan.y, { animate: false }), 0);
            }
        }

        // Clear handlers
        html.find("#lr-map-wrap").off(".lrMap");
        const page = $(html[0].ownerDocument);
        page.off(".lrMapDrag");

        const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

        const mapWrap = html.find("#lr-map-wrap")[0];
        const clientToMapPct = (clientX, clientY) => {
            const r = mapWrap.getBoundingClientRect();
            const xLayout = (clientX - r.left) / r.width  * mapWrap.offsetWidth;
            const yLayout = (clientY - r.top)  / r.height * mapWrap.offsetHeight;
            const ir = loreRefBoard_computeImageRect(mapWrap.offsetWidth, mapWrap.offsetHeight, app._imgNaturalW, app._imgNaturalH);
            return {
                xPct: clamp(((xLayout - ir.offsetX) / ir.displayW) * 100, 0, 100),
                yPct: clamp(((yLayout - ir.offsetY) / ir.displayH) * 100, 0, 100),
            };
        };

        // Open gallery when placement is OFF and user clicks an existing pin
        html.find("#lr-map-wrap").on("click.lrMap", ".lr-pin", async (ev) => {
            if (app.placingPin) return;
            ev.stopPropagation();
            await _loreRefBoard_openPinGallery(app, app.activeTab, ev.currentTarget.dataset.pinid);
        });

        // Add pin placement is ON, click on empty map space
        html.find("#lr-map-wrap").on("click.lrMap", async (ev) => {
            if (!app.placingPin) return;
            if ($(ev.target).closest(".lr-pin").length) return;

            const layerId = app._activeLayerId;
            if (!layerId || layerId === loreRefBoard_LAYER_ALL) {
                ui.notifications.warn(game.i18n.localize("lore-reference-board.Layers.PlaceNeedsLayer"));
                return;
            }

            const { xPct, yPct } = clientToMapPct(ev.clientX, ev.clientY);
            const tabId = app.activeTab;
            const res = await loreRefBoard_pinDialog({ pin: { xPct, yPct }, isNew: true });
            if (!res || res === "cancel") return;
            if (res?.action !== "save") return;

            // Check the active layer since it could have been deleted between placement start and save.
            if (!(await loreRefBoard_layerExists(tabId, layerId))) {
                ui.notifications.warn(game.i18n.localize("lore-reference-board.Layers.PlaceLayerGone"));
                return;
            }

            const pins = await loreRefBoard_loadPinsForTab(tabId);
            pins.push({ id: foundry.utils.randomID(), xPct, yPct, coordV: 1, layerId, ...res.data });
            await loreRefBoard_savePinsForTab(tabId, pins);
            await loreRefBoard_renderPins(app, app._htmlRef);
        });

        // Drag / edit pin
        html.find("#lr-map-wrap").on("pointerdown.lrMap", ".lr-pin", (ev) => {
            if (!app.placingPin) return;
            if (ev.button !== 0) return;

            ev.preventDefault();
            ev.stopPropagation();

            const pinEl = ev.currentTarget;
            const $pinEl = $(pinEl);
            const pinId = $pinEl.data("pinid");
            const pointerId = ev.pointerId;

            try {
                pinEl.setPointerCapture(pointerId);
            } catch { }

            app._pinDrag.active = true;
            app._pinDrag.pinId = pinId;
            app._pinDrag.startX = ev.clientX;
            app._pinDrag.startY = ev.clientY;
            app._pinDrag.didDrag = false;

            {
                const r = mapWrap.getBoundingClientRect();
                const pinXPx = parseFloat(pinEl.style.left) || 0;
                const pinYPx = parseFloat(pinEl.style.top)  || 0;
                const curXLayout = (ev.clientX - r.left) / r.width  * mapWrap.offsetWidth;
                const curYLayout = (ev.clientY - r.top)  / r.height * mapWrap.offsetHeight;
                app._pinDrag.offsetXPx = pinXPx - curXLayout;
                app._pinDrag.offsetYPx = pinYPx - curYLayout;
            }

            $pinEl.css("opacity", "0.6");

            const onMove = (ev2) => {
                if (!app._pinDrag.active) return;
                if (ev2.pointerId !== pointerId) return;

                const dx = ev2.clientX - app._pinDrag.startX;
                const dy = ev2.clientY - app._pinDrag.startY;
                if (!app._pinDrag.didDrag && Math.hypot(dx, dy) > 3) app._pinDrag.didDrag = true;

                const r = mapWrap.getBoundingClientRect();
                const xPx = clamp((ev2.clientX - r.left) / r.width  * mapWrap.offsetWidth  + app._pinDrag.offsetXPx, 0, mapWrap.offsetWidth);
                const yPx = clamp((ev2.clientY - r.top)  / r.height * mapWrap.offsetHeight + app._pinDrag.offsetYPx, 0, mapWrap.offsetHeight);
                $pinEl.css({ left: `${xPx}px`, top: `${yPx}px` });
            };

            const onUp = async (ev2) => {
                if (ev2.pointerId !== pointerId) return;

                page.off("pointermove.lrMapDrag", onMove);
                page.off("pointerup.lrMapDrag pointercancel.lrMapDrag", onUp);

                try {
                    pinEl.releasePointerCapture(pointerId);
                } catch { }

                $pinEl.css("opacity", "");

                const didDrag = app._pinDrag.didDrag;
                const r = mapWrap.getBoundingClientRect();
                const xPx = clamp((ev2.clientX - r.left) / r.width  * mapWrap.offsetWidth  + app._pinDrag.offsetXPx, 0, mapWrap.offsetWidth);
                const yPx = clamp((ev2.clientY - r.top)  / r.height * mapWrap.offsetHeight + app._pinDrag.offsetYPx, 0, mapWrap.offsetHeight);
                const ir = loreRefBoard_computeImageRect(mapWrap.offsetWidth, mapWrap.offsetHeight, app._imgNaturalW, app._imgNaturalH);
                const xPct = clamp(((xPx - ir.offsetX) / ir.displayW) * 100, 0, 100);
                const yPct = clamp(((yPx - ir.offsetY) / ir.displayH) * 100, 0, 100);

                app._pinDrag.active = false;
                app._pinDrag.pinId = null;

                const tabId = app.activeTab;
                let pins = await loreRefBoard_loadPinsForTab(tabId);
                let idx = pins.findIndex((p) => p.id === pinId);
                if (idx === -1) return;

                if (didDrag) {
                    pins[idx].xPct = xPct;
                    pins[idx].yPct = yPct;
                    pins[idx].coordV = 1;
                    await loreRefBoard_savePinsForTab(tabId, pins);
                    await loreRefBoard_renderPins(app, app._htmlRef);
                    return;
                }

                await loreRefBoard_editPin(app, tabId, pinId);
            };

            page.on("pointermove.lrMapDrag", onMove);
            page.on("pointerup.lrMapDrag pointercancel.lrMapDrag", onUp);
        });

        html.find("#lr-map-wrap").on("contextmenu.lrMap", ".lr-pin", (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            const pinId = ev.currentTarget.dataset.pinid;
            const tabId = app.activeTab;
            loreRefBoard_sbOpenMenu({ kind: "pin", tabId, pinId }, {
                anchor: ev.currentTarget,
                reanchor: () => app.element?.querySelector(`#lr-map-wrap .lr-pin[data-pinid="${CSS.escape(pinId)}"]`) ?? null,
                actions: () => _loreRefBoard_pinActions(app, tabId, pinId),
            });
        });

        if (app._cachedCurrentTab) loreRefBoard_sbMountMapStrip(app, html[0], app._cachedCurrentTab);
        loreRefBoard_sbWatchPinBadges(app, html[0]);

        app._imgNaturalTab = null;
        if (app._cachedActiveTabImg) {
            const _imgSrc = app._cachedActiveTabImg;
            const _isVideo = loreRefBoard_isVideoPath(_imgSrc);
            const _img = _isVideo ? loreRefBoard_stillVideo(_imgSrc) : new Image();
            if (_isVideo) app._mapVideo = _img;
            else _img.src = _imgSrc;
            app._naturalSizeImg = _img;
            const _setupAfterDecode = () => {
                if (_imgSrc !== app._cachedActiveTabImg) return;
                const _frozen = app._cachedSceneFrozen;
                if (_frozen && _frozen.w > 0 && _frozen.h > 0) {
                    app._imgNaturalW = _frozen.w;
                    app._imgNaturalH = _frozen.h;
                } else {
                    app._imgNaturalW = _isVideo ? _img.videoWidth : _img.naturalWidth;
                    app._imgNaturalH = _isVideo ? _img.videoHeight : _img.naturalHeight;
                }
                app._imgNaturalTab = app.activeTab;
                app._naturalSizeImg = null;
                if (_isVideo) html.find("#lr-map-image")[0]?.replaceChildren(_img);
                else html.find("#lr-map-image").css({
                    "background-image": `url('${_imgSrc}')`,
                    "background-size": "contain",
                    "background-position": "center",
                    "background-repeat": "no-repeat",
                });
                if (!app._mapResizeObs && gen === app._renderGen) {
                    const viewport = html.find(".lr-map-viewport")[0];
                    if (viewport) {
                        let _rsTimer = null;
                        // ResizeObserver's first callback isn't a resize
                        let _resized = false;
                        app._mapResizeObs = new (loreRefBoard_viewOf(viewport).ResizeObserver)(() => {
                            if (_resized && app._panzoom) app._panzoom.reset({ animate: false });
                            _resized = true;
                            clearTimeout(_rsTimer);
                            _rsTimer = setTimeout(() => {
                                loreRefBoard_renderPins(app, app._htmlRef).catch(() => {});
                            }, 100);
                        });
                        app._mapResizeObs.observe(viewport);
                    }
                }
                loreRefBoard_renderPins(app, app._htmlRef).catch(err =>
                    console.error("[lore-reference-board] renderPins failed", err)
                );
            };
            const _showMissing = () => {
                if (_imgSrc !== app._cachedActiveTabImg) return;
                app._naturalSizeImg = null;
                const viewport = html.find(".lr-map-viewport")[0];
                if (!viewport) return;
                viewport.querySelector(".lr-map-missing")?.remove();
                const div = document.createElement("div");
                div.className = "lr-map-missing";
                div.innerHTML = `
                    <i class="fas fa-exclamation-triangle lr-map-missing-icon"></i>
                    <p class="lr-map-missing-msg">${loreRefBoard_escapeHtml(game.i18n.localize("lore-reference-board.ImageTab.Missing"))}</p>
                    <p class="lr-map-missing-path">${loreRefBoard_escapeHtml(_imgSrc)}</p>
                    <button type="button" class="lr-map-missing-btn">
                      <i class="fas fa-folder-open"></i> ${loreRefBoard_escapeHtml(game.i18n.localize("lore-reference-board.ImageTab.BtnLocate"))}
                    </button>`;
                div.querySelector(".lr-map-missing-btn").addEventListener("click", async () => {
                    const tabId = app.activeTab;
                    const picked = await loreRefBoard_pickImagePath(_imgSrc || "modules/");
                    if (!picked) return;
                    const all = await loreRefBoard_loadTabs();
                    const idx = all.findIndex(t => t.id === tabId);
                    if (idx === -1) return;
                    all[idx].img = picked;
                    if (all[idx].imgSource === "scene" && Array.isArray(all[idx].sceneImages) && all[idx].sceneImages.length) {
                        const sIdx = Math.min(Math.max(0, all[idx].sceneIndex ?? 0), all[idx].sceneImages.length - 1);
                        if (all[idx].sceneImages[sIdx]) all[idx].sceneImages[sIdx].src = picked;
                    }
                    await loreRefBoard_saveTabs(all);
                    if (app.activeTab === tabId) app._cachedActiveTabImg = picked;
                    await app.render();
                });
                viewport.appendChild(div);
            };
            const _decodePromise = _isVideo
                ? new Promise((res, rej) => { _img.onloadeddata = res; _img.onerror = rej; })
                : _img.decode
                ? _img.decode()
                : new Promise((res, rej) => { _img.onload = res; _img.onerror = rej; });
            _decodePromise.then(_setupAfterDecode).catch(_showMissing);
        } else {
            app._imgNaturalW = 0;
            app._imgNaturalH = 0;
            loreRefBoard_renderPins(app, html).catch(err => console.error("[lore-reference-board] renderPins failed", err));
        }
}

async function loreRefBoard_buildPinElement(app, pin, zoom = 1, imgRect = null, containerW = 0, containerH = 0, badgeColor = null) {
        const PIN_PX = 15;
        const $el = $(`<div class="lr-pin"></div>`).attr("data-pinid", pin.id);
        let leftPx, topPx;
        if (pin.coordV === 1 && imgRect && imgRect.displayW > 0) {
            leftPx = imgRect.offsetX + (pin.xPct / 100) * imgRect.displayW;
            topPx = imgRect.offsetY + (pin.yPct / 100) * imgRect.displayH;
        } else {
            leftPx = (pin.xPct / 100) * containerW;
            topPx = (pin.yPct / 100) * containerH;
        }
        $el.css({
            left: `${leftPx}px`,
            top: `${topPx}px`,
            position: "absolute",
            width: `${PIN_PX}px`,
            height: `${PIN_PX}px`,
            "font-size": `${PIN_PX}px`,
            "line-height": `${PIN_PX}px`,
            "text-align": "center",
            "transform-origin": "50% 100%",
            transform: `translate(-50%, -100%) scale(${1 / zoom})`,
            cursor: "pointer",
            color: pin.color || "#e74c3c",
            "z-index": 40,
            "pointer-events": "auto",
            "user-select": "none",
        });

        if (pin.icon) {
            if (loreRefBoard_isSvgIcon(pin.icon)) {
                const svgData = await loreRefBoard_fetchSvgData(loreRefBoard_pinIconUrl(pin.icon));
                if (svgData) {
                    $el.html(`<span class="lr-pin-svg-wrap"><svg xmlns="http://www.w3.org/2000/svg" viewBox="${svgData.viewBox}" class="lr-pin-svg-icon">${svgData.inner}</svg></span>`);
                }
            } else if (/^fas[\w -]*$/.test(String(pin.icon))) {
                $el.html(`<i class="${pin.icon}"></i>`);
            }
        }
        $el.attr("title", `${pin.title || ""}\n${pin.description || ""}`.trim());

        if (pin.journal) {
            app._journalOkCache ??= new Map();
            let ok = app._journalOkCache.get(pin.journal);
            if (ok === undefined) {
                ok = !!(await loreRefBoard_resolveJournalRef(pin.journal));
                app._journalOkCache.set(pin.journal, ok);
            }
            if (!ok) {
                $el.addClass("lr-pin-broken");
                const missing = game.i18n.localize("lore-reference-board.Pin.JournalMissingBadge");
                $el.attr("title", `${$el.attr("title")}\n${missing}`.trim());
            }
        }
        if (badgeColor) {
            const badge = document.createElement("span");
            badge.className = "lr-pin-layer-badge";
            badge.style.backgroundColor = badgeColor;
            $el.append(badge);
        }
        $el.attr("title", `${$el.attr("title")}\n${game.i18n.localize("lore-reference-board.Switchboard.PinTip")}`.trim());
        loreRefBoard_sbPinBadge($el[0], pin.id);
        const tabId = app.activeTab;
        loreRefBoard_sbDropTarget($el[0], () => ({ kind: "pin", tabId, pinId: pin.id }));
        return $el;
    }

const _loreRefBoard_V1_MAP = { w: 1020, h: 613 };

// 1.x didn't save window sizes so keep its original dimensions
function loreRefBoard_convertOldPins(pins, naturalW, naturalH) {
    if (!(naturalW > 0 && naturalH > 0)) return 0;
    const { w, h } = _loreRefBoard_V1_MAP;
    const old = loreRefBoard_computeImageRect(w, h, naturalW, naturalH);
    let converted = 0;
    for (const pin of pins) {
        if (pin.coordV) continue;
        pin.v1 = { xPct: pin.xPct, yPct: pin.yPct };
        pin.xPct = Math.min(100, Math.max(0, (((pin.v1.xPct / 100) * w - old.offsetX) / old.displayW) * 100));
        pin.yPct = Math.min(100, Math.max(0, (((pin.v1.yPct / 100) * h - old.offsetY) / old.displayH) * 100));
        pin.coordV = 1;
        converted++;
    }
    return converted;
}

async function loreRefBoard_renderPins(app, html) {
        if (!html || typeof html.find !== "function") return;
        if (app._cachedActiveTabImg && app._imgNaturalTab !== app.activeTab) return;

        const mapWrapEl = html.find("#lr-map-wrap")[0];
        const containerW = mapWrapEl?.offsetWidth  ?? 0;
        const containerH = mapWrapEl?.offsetHeight ?? 0;
        const imgRect = loreRefBoard_computeImageRect(containerW, containerH, app._imgNaturalW, app._imgNaturalH);

        const pins = await loreRefBoard_loadPinsForTab(app.activeTab);

        if (loreRefBoard_convertOldPins(pins, app._imgNaturalW, app._imgNaturalH)) {
            await loreRefBoard_savePinsForTab(app.activeTab, pins);
            ui.notifications.info(game.i18n.format("lore-reference-board.Pin.OldPinsConverted", { tab: loreRefBoard_escapeHtml(app._cachedCurrentTab?.name ?? "") }), { permanent: true });
        }

        let pinLayer = html.find("#lr-pin-layer");
        if (!pinLayer.length) {
            pinLayer = $(`
        <div id="lr-pin-layer"
             style="position:absolute;top:0;left:0;width:100%;height:100%;
                    pointer-events:auto;z-index:30;">
        </div>
      `);
            html.find("#lr-map-wrap").append(pinLayer);
        }

        const draw = (app._pinDraw = (app._pinDraw ?? 0) + 1);

        const zoom = app._panzoom?.getScale?.() ?? 1;
        const activeLayerId = app._activeLayerId;
        const showAll = !activeLayerId || activeLayerId === loreRefBoard_LAYER_ALL;
        const visiblePins = showAll ? pins : pins.filter(p => p.layerId === activeLayerId);
        const layerColors = new Map((app._cachedCurrentTab?.layers ?? []).map(l => [l.id, l.color]));
        const built = [];
        for (const pin of visiblePins) {
            const badgeColor = showAll ? (layerColors.get(pin.layerId) ?? null) : null;
            built.push(await loreRefBoard_buildPinElement(app, pin, zoom, imgRect, containerW, containerH, badgeColor));
        }
        if (draw !== app._pinDraw) return;
        pinLayer.find(".lr-pin").remove();
        pinLayer.append(built);
    }

export { loreRefBoard_buildPinElement, loreRefBoard_editPin, loreRefBoard_pinDialog, loreRefBoard_removePin, loreRefBoard_renderPins, loreRefBoard_setupImageTab };
