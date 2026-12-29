import { loreRefBoard_Dialog, loreRefBoard_byId } from "./compat.js";
import { loreRefBoard_FACTION_FLAT_RADIUS, loreRefBoard_FACTION_SMALL_RADIUS, loreRefBoard_factionMemberPlaces, loreRefBoard_factionNameSize, loreRefBoard_factionRimName, loreRefBoard_factionRimNameRoom, loreRefBoard_factionStandingMarks, loreRefBoard_factionTierColor, loreRefBoard_factionTierIndex } from "./faction-layout.js";
import { _loreRefBoard_clearFactionFocus, _loreRefBoard_handleCircleRelClick, _loreRefBoard_updateRelationshipLinesForCircle, loreRefBoard_renderFactionRelationships } from "./faction-relations.js";
import { _loreRefBoard_renderFactionStandingPanel } from "./faction-standing.js";
import { loreRefBoard_getFactionStandingTiers, loreRefBoard_loadFactionDataForTab, loreRefBoard_saveFactionDataForTab } from "./storage.js";
import { loreRefBoard_afterDialogRender, loreRefBoard_attachDialogValidation, loreRefBoard_escapeHtml, loreRefBoard_isSvgIcon, loreRefBoard_parseRatingInput, loreRefBoard_resolveDroppedFactionEntity } from "./utils.js";


const loreRefBoard_FACTION_CIRCLE_DEFAULT_RADIUS = 80;
const loreRefBoard_FACTION_CIRCLE_MIN_RADIUS = 30;
const loreRefBoard_FACTION_CIRCLE_MAX_RADIUS = 400;
const loreRefBoard_FACTION_CIRCLE_DEFAULT_COLOR = "#c869e8";

const loreRefBoard_FACTION_RIM_PAD = 12;

const loreRefBoard_FACTION_ENTITY_TYPE_KEYS = {
    Actor: "lore-reference-board.ReferenceTab.TypeBadgeActor",
    Item: "lore-reference-board.ReferenceTab.TypeBadgeItem",
    JournalEntry: "lore-reference-board.ReferenceTab.TypeBadgeJournal",
    RollTable: "lore-reference-board.ReferenceTab.TypeBadgeRollTable",
};

let _loreRefBoard_factionArcCount = 0;

const _loreRefBoard_tenth = (n) => Math.round(n * 10) / 10;

function _loreRefBoard_factionCircleEntityHtml(entity, style) {
    const icon = loreRefBoard_isSvgIcon(entity.img) ? " lrt-faction-circle-entity-token--icon" : "";
    return `
      <div class="lrt-faction-circle-entity-token${icon}" data-uuid="${loreRefBoard_escapeHtml(entity.uuid)}" data-doctype="${loreRefBoard_escapeHtml(entity.type)}" title="${loreRefBoard_escapeHtml(entity.name ?? "")}" style="${style}">
        <img src="${loreRefBoard_escapeHtml(entity.img)}" alt="" />
        <div class="lrt-faction-circle-entity-remove" title="${game.i18n.localize("lore-reference-board.Faction.Circle.Entity.Remove")}">
          <i class="fas fa-xmark"></i>
        </div>
      </div>
    `;
}

function _loreRefBoard_factionCircleEntityOverflowHtml(count, style) {
    return `
      <div class="lrt-faction-circle-entity-token lrt-faction-circle-entity-overflow" title="${game.i18n.localize("lore-reference-board.Faction.Circle.Entity.MoreTitle")}" style="${style}">
        +${count}
      </div>
    `;
}

function _loreRefBoard_factionCircleEntitiesHtml(entities, r) {
    const { size, places, shown, hidden } = loreRefBoard_factionMemberPlaces(r, entities.length);
    const style = (i) => `left:${_loreRefBoard_tenth(places[i].x)}px; top:${_loreRefBoard_tenth(places[i].y)}px; width:${size}px; height:${size}px;`;

    const items = entities.slice(0, shown).map((entity, i) => _loreRefBoard_factionCircleEntityHtml(entity, style(i)));
    if (hidden) items.push(_loreRefBoard_factionCircleEntityOverflowHtml(hidden, style(shown)));
    return items.join("");
}

function _loreRefBoard_factionCircleInnerHtml(circle, r) {
    const entities = Array.isArray(circle.entities) ? circle.entities : [];
    const box = (r + loreRefBoard_FACTION_RIM_PAD) * 2;
    const flatName = r < loreRefBoard_FACTION_FLAT_RADIUS
        ? `<div class="lrt-faction-circle-name">${loreRefBoard_escapeHtml(circle.name ?? "")}</div>`
        : "";
    return `
        <div class="lrt-faction-circle-face"></div>
        <svg class="lrt-faction-circle-rim" viewBox="${-box / 2} ${-box / 2} ${box} ${box}" style="left:${-loreRefBoard_FACTION_RIM_PAD}px; top:${-loreRefBoard_FACTION_RIM_PAD}px; width:${box}px; height:${box}px;">
          <defs><path id="lrt-faction-arc-${++_loreRefBoard_factionArcCount}" class="lrt-faction-circle-rim-arc" /></defs>
          <text class="lrt-faction-circle-rim-name"></text>
          <g class="lrt-faction-circle-bar"></g>
        </svg>
        ${flatName}
        ${_loreRefBoard_factionCircleEntitiesHtml(entities, r)}
        <div class="lrt-faction-plate">
          <button type="button" class="lrt-faction-plate-step lrt-faction-rating-dec">-</button>
          <span class="lrt-faction-plate-tier"></span>
          <span class="lrt-faction-plate-value"><span class="lrt-faction-plate-sign"></span><span class="lrt-faction-plate-number"><input type="text" class="lrt-faction-rating-input" value="${loreRefBoard_escapeHtml(circle.rating ?? 0)}" title="${game.i18n.localize("lore-reference-board.Faction.RatingInputHint")}" /></span></span>
          <button type="button" class="lrt-faction-plate-step lrt-faction-rating-inc">+</button>
        </div>
        <div class="lrt-faction-circle-settings-btn" title="${game.i18n.localize("lore-reference-board.Faction.Circle.Settings.Title")}">
          <i class="fas fa-gear"></i>
        </div>
        <div class="lrt-faction-resize-handle"><i class="fas fa-up-right-and-down-left-from-center"></i></div>
    `;
}

function _loreRefBoard_factionCircleHtml(circle) {
    const r = circle.r ?? loreRefBoard_FACTION_CIRCLE_DEFAULT_RADIUS;
    const color = circle.color || loreRefBoard_FACTION_CIRCLE_DEFAULT_COLOR;
    const small = r < loreRefBoard_FACTION_SMALL_RADIUS ? " lrt-faction-circle--small" : "";
    return `
      <div class="lrt-faction-circle lrt-faction-entity${small}" data-circleid="${loreRefBoard_escapeHtml(circle.id)}"
           style="left:${circle.x - r}px; top:${circle.y - r}px; width:${r * 2}px; height:${r * 2}px; --lrt-faction-color:${loreRefBoard_escapeHtml(color)}; --lrt-faction-r:${r}px;">
        ${_loreRefBoard_factionCircleInnerHtml(circle, r)}
      </div>
    `;
}

function _loreRefBoard_factionCircleRadius(el) {
    return (parseFloat(el.style.width) || loreRefBoard_FACTION_CIRCLE_DEFAULT_RADIUS * 2) / 2;
}

function _loreRefBoard_factionRimNameEm(text, size, shown) {
    return text.getComputedTextLength() / size || shown.length * 0.6;
}

// firefox only measures the letters that fit on a textPath
function _loreRefBoard_startFactionCircleName(el, name, r) {
    const text = el.querySelector(".lrt-faction-circle-rim-name");
    if (!text || r < loreRefBoard_FACTION_FLAT_RADIUS) return null;

    const size = loreRefBoard_factionNameSize(r);
    text.style.fontSize = `${size}px`;
    text.removeAttribute("textLength");
    text.removeAttribute("lengthAdjust");
    text.textContent = name;
    return { text, size, name, shown: name, em: 0 };
}

function _loreRefBoard_cutFactionCircleName(rim, most) {
    const letters = Array.from(rim.name);
    const cutTo = (keep) => {
        const shown = `${letters.slice(0, keep).join("").trimEnd()}...`;
        rim.text.textContent = shown;
        return { shown, em: _loreRefBoard_factionRimNameEm(rim.text, rim.size, shown) };
    };

    let low = 1;
    let high = letters.length - 1;
    let cut = null;
    while (low <= high) {
        const keep = Math.floor((low + high) / 2);
        const tried = cutTo(keep);
        if (tried.em <= most) {
            cut = tried;
            low = keep + 1;
        } else {
            high = keep - 1;
        }
    }
    if (!cut && letters.length > 1) cut = cutTo(1);
    if (cut) Object.assign(rim, cut);
}

function _loreRefBoard_finishFactionCircleName(el, rim, r) {
    if (rim.shown === rim.name) el.removeAttribute("title");
    else el.title = rim.name;

    const fit = loreRefBoard_factionRimName(r, rim.em);
    const arc = el.querySelector(".lrt-faction-circle-rim-arc");
    arc.setAttribute("d", fit.path);
    rim.text.style.fontSize = `${fit.size}px`;
    rim.text.setAttribute("dy", _loreRefBoard_tenth(fit.size * 0.34));
    if (fit.squeeze) {
        // Firefox ignores textLength on the textPath itself
        rim.text.setAttribute("textLength", _loreRefBoard_tenth(fit.squeeze));
        rim.text.setAttribute("lengthAdjust", "spacingAndGlyphs");
    }

    const onArc = el.ownerDocument.createElementNS("http://www.w3.org/2000/svg", "textPath");
    onArc.setAttribute("href", `#${arc.id}`);
    onArc.setAttribute("startOffset", "50%");
    onArc.setAttribute("text-anchor", "middle");
    onArc.textContent = rim.shown;
    rim.text.replaceChildren(onArc);
}

function _loreRefBoard_factionBarSvg(marks) {
    if (!marks) return "";
    const n = _loreRefBoard_tenth;
    const tracks = marks.tracks.map((d) => `<path class="lrt-faction-circle-bar-track" d="${d}"/>`).join("");
    const ticks = marks.ticks.map((t) => `<line class="lrt-faction-circle-bar-tick" x1="${n(t.x1)}" y1="${n(t.y1)}" x2="${n(t.x2)}" y2="${n(t.y2)}"/>`).join("");
    if (!marks.fill) return tracks + ticks;

    const { x, y, turn } = marks.end;
    return `${tracks}<path class="lrt-faction-circle-bar-fill" d="${marks.fill}"/>${ticks}`
        + `<rect class="lrt-faction-circle-bar-end" x="${n(x - 4)}" y="${n(y - 4)}" width="8" height="8" transform="rotate(${n(turn)} ${n(x)} ${n(y)})"/>`;
}

function _loreRefBoard_writeFactionPlate(el, tiers) {
    const input = el.querySelector(".lrt-faction-rating-input");
    const plate = el.querySelector(".lrt-faction-plate");
    if (!input || !plate) return null;

    const rating = Number(input.value) || 0;
    const tier = loreRefBoard_factionTierIndex(tiers, rating);
    el.style.setProperty("--lrt-faction-tier", loreRefBoard_factionTierColor(tiers, tier));
    plate.querySelector(".lrt-faction-plate-tier").textContent = tiers[tier]?.label ?? "";
    plate.querySelector(".lrt-faction-plate-sign").textContent = rating > 0 ? "+" : "";
    input.parentElement.dataset.value = input.value;
    return { plate, rating };
}

function _loreRefBoard_drawFactionBar(el, tiers, rating, plateWidth) {
    const marks = loreRefBoard_factionStandingMarks(_loreRefBoard_factionCircleRadius(el), plateWidth, tiers, rating);
    el.querySelector(".lrt-faction-circle-bar").innerHTML = _loreRefBoard_factionBarSvg(marks);
}

function _loreRefBoard_drawFactionCircleStanding(el) {
    const tiers = loreRefBoard_getFactionStandingTiers();
    const standing = _loreRefBoard_writeFactionPlate(el, tiers);
    if (standing) _loreRefBoard_drawFactionBar(el, tiers, standing.rating, standing.plate.offsetWidth);
}

function _loreRefBoard_fitFactionCircles(app, els) {
    const tiers = loreRefBoard_getFactionStandingTiers();
    const fits = [];
    for (const el of els) {
        const circle = app._faction.circles?.get(el.dataset.circleid);
        if (!circle) continue;
        const r = _loreRefBoard_factionCircleRadius(el);
        fits.push({ el, r, rim: _loreRefBoard_startFactionCircleName(el, String(circle.name ?? ""), r), standing: _loreRefBoard_writeFactionPlate(el, tiers) });
    }

    for (const fit of fits) {
        if (fit.rim) fit.rim.em = _loreRefBoard_factionRimNameEm(fit.rim.text, fit.rim.size, fit.rim.name);
        if (fit.standing) fit.plateWidth = fit.standing.plate.offsetWidth;
    }
    for (const { rim, r } of fits) {
        const most = loreRefBoard_factionRimNameRoom(r);
        if (rim && rim.em > most) _loreRefBoard_cutFactionCircleName(rim, most);
    }

    for (const fit of fits) {
        if (fit.rim) _loreRefBoard_finishFactionCircleName(fit.el, fit.rim, fit.r);
        if (fit.standing) _loreRefBoard_drawFactionBar(fit.el, tiers, fit.standing.rating, fit.plateWidth);
    }
}

function _loreRefBoard_resizeFactionCircle(app, el, r) {
    const circle = app._faction.circles?.get(el.dataset.circleid);
    if (!circle) return;

    const rating = el.querySelector(".lrt-faction-rating-input")?.value ?? circle.rating;
    el.classList.toggle("lrt-faction-circle--small", r < loreRefBoard_FACTION_SMALL_RADIUS);
    el.style.setProperty("--lrt-faction-r", `${r}px`);
    el.innerHTML = _loreRefBoard_factionCircleInnerHtml({ ...circle, rating }, r);
    _loreRefBoard_fitFactionCircles(app, [el]);
}

function _loreRefBoard_fitFactionBoardWhenShown(app, html, canvasEl) {
    app._faction.fitWatch?.disconnect();
    app._faction.fitWatch = null;
    if (canvasEl.offsetWidth) return;

    const view = canvasEl.ownerDocument.defaultView ?? window;
    const watch = new view.ResizeObserver(() => {
        if (!canvasEl.offsetWidth) return;
        watch.disconnect();
        app._faction.fitWatch = null;
        _loreRefBoard_fitFactionCircles(app, canvasEl.querySelectorAll(".lrt-faction-circle"));
        loreRefBoard_renderFactionRelationships(app, html);
    });
    watch.observe(canvasEl);
    app._faction.fitWatch = watch;
}

async function loreRefBoard_renderFactionCircles(app, html) {
    const canvasEl = html.find("#lrt-faction-canvas")[0];
    if (!canvasEl) return;

    const data = await loreRefBoard_loadFactionDataForTab(app.activeTab);
    canvasEl.querySelectorAll(".lrt-faction-circle").forEach((el) => el.remove());
    _loreRefBoard_clearFactionFocus(app, canvasEl);

    app._faction.circles = new Map(data.circles.map((c) => [c.id, c]));
    for (const circle of data.circles) {
        canvasEl.insertAdjacentHTML("beforeend", _loreRefBoard_factionCircleHtml(circle));
    }
    _loreRefBoard_fitFactionCircles(app, canvasEl.querySelectorAll(".lrt-faction-circle"));
    const fonts = canvasEl.ownerDocument.fonts;
    if (fonts?.status === "loading") {
        fonts.ready.then(() => { if (canvasEl.isConnected) _loreRefBoard_fitFactionCircles(app, canvasEl.querySelectorAll(".lrt-faction-circle")); });
    }
    _loreRefBoard_fitFactionBoardWhenShown(app, html, canvasEl);

    _loreRefBoard_bindFactionCircleEvents(app, html);
    _loreRefBoard_markBrokenFactionEntities(app, canvasEl, data).catch(() => {});
}

async function _loreRefBoard_markBrokenFactionEntities(app, canvasEl, data) {
    app._faction.uuidOk ??= new Map();
    const uuids = new Set();
    for (const c of data.circles) for (const e of (c.entities ?? [])) if (e?.uuid) uuids.add(e.uuid);
    for (const uuid of uuids) {
        if (app._faction.uuidOk.has(uuid)) continue;
        let ok = false;
        try { ok = !!(await fromUuid(uuid)); } catch { }
        app._faction.uuidOk.set(uuid, ok);
    }
    const missing = game.i18n.localize("lore-reference-board.Faction.Circle.Entity.MissingTitle");
    canvasEl.querySelectorAll(".lrt-faction-circle-entity-token[data-uuid]").forEach(tok => {
        if (app._faction.uuidOk.get(tok.dataset.uuid) === false) {
            tok.classList.add("lrt-faction-entity-broken");
            tok.title = `${tok.title} - ${missing}`.trim();
        }
    });
}

async function _loreRefBoard_persistFactionCircleGeometry(app, el, circleId) {
    const data = await loreRefBoard_loadFactionDataForTab(app.activeTab);
    const circle = data.circles.find((c) => c.id === circleId);
    if (!circle) return;

    const width = parseFloat(el.style.width) || loreRefBoard_FACTION_CIRCLE_DEFAULT_RADIUS * 2;
    const left = parseFloat(el.style.left) || 0;
    const top = parseFloat(el.style.top) || 0;

    circle.r = width / 2;
    circle.x = left + circle.r;
    circle.y = top + circle.r;
    await loreRefBoard_saveFactionDataForTab(app.activeTab, data);
}

async function _loreRefBoard_updateFactionCircleRating(app, circleId, value) {
    const data = await loreRefBoard_loadFactionDataForTab(app.activeTab);
    const circle = data.circles.find((c) => c.id === circleId);
    if (!circle) return;

    circle.rating = value;
    await loreRefBoard_saveFactionDataForTab(app.activeTab, data);
}

async function _loreRefBoard_addEntityToFactionCircle(app, html, circleId, entity) {
    const data = await loreRefBoard_loadFactionDataForTab(app.activeTab);
    const circle = data.circles.find((c) => c.id === circleId);
    if (!circle) return;

    if (!Array.isArray(circle.entities)) circle.entities = [];
    if (circle.entities.some((e) => e.uuid === entity.uuid)) {
        ui.notifications.warn(game.i18n.localize("lore-reference-board.Faction.Circle.Entity.AlreadyAdded"));
        return;
    }

    circle.entities.push(entity);
    await loreRefBoard_saveFactionDataForTab(app.activeTab, data);
    await loreRefBoard_renderFactionCircles(app, html);
}

async function _loreRefBoard_removeEntityFromFactionCircle(app, html, circleId, uuid) {
    const data = await loreRefBoard_loadFactionDataForTab(app.activeTab);
    const circle = data.circles.find((c) => c.id === circleId);
    if (!circle || !Array.isArray(circle.entities)) return;

    circle.entities = circle.entities.filter((e) => e.uuid !== uuid);
    await loreRefBoard_saveFactionDataForTab(app.activeTab, data);
    await loreRefBoard_renderFactionCircles(app, html);
}

async function _loreRefBoard_openFactionEntitySheet(uuid, ctx = null) {
    let doc = null;
    try { doc = await fromUuid(uuid); } catch { }
    if (doc) {
        doc.sheet?.render(true);
        if (ctx?.app?._faction.uuidOk) ctx.app._faction.uuidOk.set(uuid, true);
        return;
    }
    if (ctx?.app && ctx.html && ctx.circleId) {
        ctx.app._faction.uuidOk?.set(uuid, false);
        const confirmed = await loreRefBoard_Dialog.confirm({
            classes: ["lore-rb-dialog"],
            position: { width: 400 },
            window: { title: game.i18n.localize("lore-reference-board.Faction.Circle.Entity.MissingTitle") },
            content: `<p>${game.i18n.format("lore-reference-board.Faction.Circle.Entity.MissingPrompt", { name: loreRefBoard_escapeHtml(ctx.name || uuid) })}</p>`,
            rejectClose: false,
        });
        if (confirmed) await _loreRefBoard_removeEntityFromFactionCircle(ctx.app, ctx.html, ctx.circleId, uuid);
        return;
    }
    ui.notifications.warn(game.i18n.localize("lore-reference-board.Faction.Circle.Entity.OpenError"));
}

function _loreRefBoard_factionEntityRowHtml(entity, broken) {
    const typeKey = broken ? "lore-reference-board.Faction.Circle.Entity.Missing" : loreRefBoard_FACTION_ENTITY_TYPE_KEYS[entity.type];
    const type = typeKey ? game.i18n.localize(typeKey) : "";
    const classes = ["lrt-faction-entity-row"];
    if (broken) classes.push("lrt-faction-entity-row--broken");
    if (loreRefBoard_isSvgIcon(entity.img)) classes.push("lrt-faction-entity-row--icon");
    return `
      <div class="${classes.join(" ")}" data-uuid="${loreRefBoard_escapeHtml(entity.uuid)}">
        <span class="lrt-faction-entity-row-pic"><img src="${loreRefBoard_escapeHtml(entity.img)}" alt="" /></span>
        <span class="lrt-faction-entity-row-name">${loreRefBoard_escapeHtml(entity.name ?? "")}</span>
        <span class="lrt-faction-entity-row-type">${loreRefBoard_escapeHtml(type)}</span>
        <button type="button" class="lrt-faction-entity-row-open" title="${game.i18n.localize("lore-reference-board.Faction.Circle.Entity.Open")}">
          <i class="fas fa-up-right-from-square"></i>
        </button>
        <button type="button" class="lrt-faction-entity-row-remove" title="${game.i18n.localize("lore-reference-board.Faction.Circle.Entity.Remove")}">
          <i class="fas fa-xmark"></i>
        </button>
      </div>
    `;
}

async function _loreRefBoard_showFactionEntityOverflowDialog(app, html, circleId) {
    const data = await loreRefBoard_loadFactionDataForTab(app.activeTab);
    const circle = data.circles.find((c) => c.id === circleId);
    if (!circle) return;

    const entities = Array.isArray(circle.entities) ? circle.entities : [];
    const listId = `lrt-faction-entity-list-${foundry.utils.randomID()}`;

    const tiers = loreRefBoard_getFactionStandingTiers();
    const rating = Number(circle.rating) || 0;
    const tier = loreRefBoard_factionTierIndex(tiers, rating);
    const counted = (n) => game.i18n.format("lore-reference-board.Faction.Circle.Entity.Count", { count: n });
    const none = `<div class="lrt-faction-entity-none">${game.i18n.localize("lore-reference-board.Faction.Circle.Entity.None")}</div>`;
    const rows = entities.map((entity) => _loreRefBoard_factionEntityRowHtml(entity, app._faction.uuidOk?.get(entity.uuid) === false));

    const content = `
      <div id="${listId}" class="lrt-faction-entity-window"
           style="--lrt-faction-color:${loreRefBoard_escapeHtml(circle.color || loreRefBoard_FACTION_CIRCLE_DEFAULT_COLOR)}; --lrt-faction-tier:${loreRefBoard_factionTierColor(tiers, tier)};">
        <div class="lrt-faction-entity-head">
          <span class="lrt-faction-entity-seal"></span>
          <div class="lrt-faction-entity-title">
            <div class="lrt-faction-entity-faction">${loreRefBoard_escapeHtml(circle.name ?? "")}</div>
            <div class="lrt-faction-entity-standing">
              <span class="lrt-faction-entity-tier">${loreRefBoard_escapeHtml(tiers[tier]?.label ?? "")}</span>
              <span class="lrt-faction-entity-rating">${rating > 0 ? "+" : ""}${loreRefBoard_escapeHtml(circle.rating ?? 0)}</span>
              <span class="lrt-faction-entity-count">${counted(entities.length)}</span>
            </div>
          </div>
        </div>
        <div class="lrt-faction-entity-list">${rows.length ? rows.join("") : none}</div>
      </div>
    `;

    loreRefBoard_Dialog.wait({
        window: { title: game.i18n.format("lore-reference-board.Faction.Circle.Entity.ListTitle", { name: circle.name ?? "" }) },
        classes: ["lore-rb-dialog", "lrt-faction-entity-dialog"],
        position: { width: 380 },
        content,
        buttons: [
            { action: "close", label: game.i18n.localize("lore-reference-board.Common.Close"), default: true },
        ],
        rejectClose: false,
    });

    loreRefBoard_afterDialogRender(() => {
        const root = loreRefBoard_byId(listId);
        if (!root) return false;

        root.addEventListener("click", async (ev) => {
            const row = ev.target.closest(".lrt-faction-entity-row");
            if (!row) return;
            const uuid = row.dataset.uuid;

            if (ev.target.closest(".lrt-faction-entity-row-remove")) {
                await _loreRefBoard_removeEntityFromFactionCircle(app, html, circleId, uuid);
                row.remove();
                const left = root.querySelectorAll(".lrt-faction-entity-row").length;
                root.querySelector(".lrt-faction-entity-count").textContent = counted(left);
                if (!left) root.querySelector(".lrt-faction-entity-list").innerHTML = none;
                return;
            }

            await _loreRefBoard_openFactionEntitySheet(uuid, {
                app, html, circleId,
                name: row.querySelector(".lrt-faction-entity-row-name")?.textContent ?? "",
            });
        });
        return true;
    });
}

function _loreRefBoard_bindFactionCircleEvents(app, html) {
    const canvasEl = html.find("#lrt-faction-canvas")[0];
    if (!canvasEl) return;

    const $canvas = $(canvasEl);
    $canvas.off(".lrtfactioncircle");

    const getScale = () => app._faction.panzoom?.getScale?.() ?? 1;

    $canvas.on("mousedown.lrtfactioncircle", ".lrt-faction-circle", function (ev) {
        if (ev.button !== 0) return;
        if (ev.target.closest(".lrt-faction-plate") || ev.target.closest(".lrt-faction-circle-settings-btn") || ev.target.closest(".lrt-faction-circle-entity-token")) return;

        const el = this;
        const isResize = !!ev.target.closest(".lrt-faction-resize-handle");
        const circleId = el.dataset.circleid;

        if (app._faction.relMode) {
            ev.preventDefault();
            ev.stopPropagation();
            _loreRefBoard_handleCircleRelClick(app, html, circleId);
            return;
        }

        ev.preventDefault();
        ev.stopPropagation();

        const startX = ev.clientX;
        const startY = ev.clientY;
        const startLeft = parseFloat(el.style.left) || 0;
        const startTop = parseFloat(el.style.top) || 0;
        const startSize = parseFloat(el.style.width) || loreRefBoard_FACTION_CIRCLE_DEFAULT_RADIUS * 2;

        const startCenterX = startLeft + startSize / 2;
        const startCenterY = startTop + startSize / 2;

        const onMove = (mv) => {
            const scale = getScale();
            const dx = (mv.clientX - startX) / scale;
            const dy = (mv.clientY - startY) / scale;

            let centerX = startCenterX;
            let centerY = startCenterY;
            let r = startSize / 2;

            if (!el.classList.contains("lrt-faction-circle--dragging")) {
                el.classList.add("lrt-faction-circle--dragging");
                canvasEl.classList.add("lrt-faction-canvas--dragging");
                _loreRefBoard_clearFactionFocus(app, canvasEl);
            }

            if (isResize) {
                const delta = Math.max(dx, dy);
                const newSize = Math.min(loreRefBoard_FACTION_CIRCLE_MAX_RADIUS * 2, Math.max(loreRefBoard_FACTION_CIRCLE_MIN_RADIUS * 2, startSize + delta));
                r = newSize / 2;
                el.style.width = `${newSize}px`;
                el.style.height = `${newSize}px`;
                el.style.left = `${centerX - r}px`;
                el.style.top = `${centerY - r}px`;
                _loreRefBoard_resizeFactionCircle(app, el, r);
            } else {
                centerX = startCenterX + dx;
                centerY = startCenterY + dy;
                el.style.left = `${startLeft + dx}px`;
                el.style.top = `${startTop + dy}px`;
            }

            _loreRefBoard_updateRelationshipLinesForCircle(app, circleId, centerX, centerY, r);
        };

        const page = el.ownerDocument;
        const onUp = async () => {
            page.removeEventListener("mousemove", onMove);
            page.removeEventListener("mouseup", onUp);
            el.classList.remove("lrt-faction-circle--dragging");
            canvasEl.classList.remove("lrt-faction-canvas--dragging");
            await _loreRefBoard_persistFactionCircleGeometry(app, el, circleId);
            if (isResize) await loreRefBoard_renderFactionCircles(app, html);
            await loreRefBoard_renderFactionRelationships(app, html);
        };

        page.addEventListener("mousemove", onMove);
        page.addEventListener("mouseup", onUp);
    });

    $canvas.on("mousedown.lrtfactioncircle click.lrtfactioncircle", ".lrt-faction-plate", (ev) => ev.stopPropagation());

    $canvas.on("click.lrtfactioncircle", ".lrt-faction-rating-dec, .lrt-faction-rating-inc", async function (ev) {
        ev.stopPropagation();
        const el = this.closest(".lrt-faction-circle");
        const circleId = el.dataset.circleid;
        const input = el.querySelector(".lrt-faction-rating-input");
        const delta = this.classList.contains("lrt-faction-rating-inc") ? 1 : -1;
        const next = (Number(input.value) || 0) + delta;
        input.value = next;
        _loreRefBoard_drawFactionCircleStanding(el);
        await _loreRefBoard_updateFactionCircleRating(app, circleId, next);
        if (app._faction.standingPanelOpen) await _loreRefBoard_renderFactionStandingPanel(app, html);
    });

    $canvas.on("focus.lrtfactioncircle", ".lrt-faction-rating-input", function () {
        this.dataset.lastValue = this.value;
        this.select();
    });

    $canvas.on("keydown.lrtfactioncircle", ".lrt-faction-rating-input", function (ev) {
        if (ev.key !== "Enter" && ev.key !== "Escape") return;
        ev.stopPropagation();
        if (ev.key === "Escape") this.value = this.dataset.lastValue ?? this.value;
        this.blur();
    });

    $canvas.on("change.lrtfactioncircle", ".lrt-faction-rating-input", async function () {
        const el = this.closest(".lrt-faction-circle");
        const circleId = el.dataset.circleid;
        const current = Number(this.dataset.lastValue ?? this.value) || 0;
        const next = loreRefBoard_parseRatingInput(current, this.value);
        this.value = next;
        this.dataset.lastValue = next;
        _loreRefBoard_drawFactionCircleStanding(el);
        await _loreRefBoard_updateFactionCircleRating(app, circleId, next);
        if (app._faction.standingPanelOpen) await _loreRefBoard_renderFactionStandingPanel(app, html);
    });

    $canvas.on("click.lrtfactioncircle", ".lrt-faction-circle-settings-btn", async function (ev) {
        ev.stopPropagation();
        const el = this.closest(".lrt-faction-circle");
        await _loreRefBoard_factionCircleSettingsDialog(app, html, el.dataset.circleid);
    });

    $canvas.on("dragover.lrtfactioncircle", ".lrt-faction-circle", function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        if (ev.originalEvent?.dataTransfer) ev.originalEvent.dataTransfer.dropEffect = "copy";
        this.classList.add("lrt-faction-circle--drop-target");
    });

    $canvas.on("dragleave.lrtfactioncircle", ".lrt-faction-circle", function () {
        this.classList.remove("lrt-faction-circle--drop-target");
    });

    $canvas.on("drop.lrtfactioncircle", ".lrt-faction-circle", async function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        this.classList.remove("lrt-faction-circle--drop-target");

        const circleId = this.dataset.circleid;
        const entity = await loreRefBoard_resolveDroppedFactionEntity(ev.originalEvent);
        if (!entity) return;

        await _loreRefBoard_addEntityToFactionCircle(app, html, circleId, entity);
    });

    $canvas.on("mousedown.lrtfactioncircle click.lrtfactioncircle", ".lrt-faction-circle-entity-token", (ev) => ev.stopPropagation());

    $canvas.on("click.lrtfactioncircle", ".lrt-faction-circle-entity-remove", async function (ev) {
        ev.stopPropagation();
        ev.preventDefault();
        const token = this.closest(".lrt-faction-circle-entity-token");
        const circleEl = this.closest(".lrt-faction-circle");
        await _loreRefBoard_removeEntityFromFactionCircle(app, html, circleEl.dataset.circleid, token.dataset.uuid);
    });

    $canvas.on("click.lrtfactioncircle", ".lrt-faction-circle-entity-token", async function (ev) {
        const _circleEl = this.closest(".lrt-faction-circle");
        const circleId = _circleEl?.dataset?.circleid ?? null;
        const saved = app._faction.circles?.get(circleId)?.entities?.find((e) => e.uuid === this.dataset.uuid);
        const _entCtx = { app, html, circleId, name: saved?.name ?? this.title ?? "" };
        if (ev.target.closest(".lrt-faction-circle-entity-remove")) return;
        if (this.classList.contains("lrt-faction-circle-entity-overflow")) return;
        await _loreRefBoard_openFactionEntitySheet(this.dataset.uuid, _entCtx);
    });

    $canvas.on("click.lrtfactioncircle", ".lrt-faction-circle-entity-overflow", async function (ev) {
        ev.stopPropagation();
        const circleEl = this.closest(".lrt-faction-circle");
        await _loreRefBoard_showFactionEntityOverflowDialog(app, html, circleEl.dataset.circleid);
    });
}

async function loreRefBoard_addFactionCircle(app, html) {
    const data = await loreRefBoard_loadFactionDataForTab(app.activeTab);
    const idx = data.circles.length;

    const circle = {
        id: foundry.utils.randomID(),
        name: game.i18n.localize("lore-reference-board.Faction.Circle.DefaultName"),
        x: 160 + (idx % 4) * 220,
        y: 160 + Math.floor(idx / 4) * 220,
        r: loreRefBoard_FACTION_CIRCLE_DEFAULT_RADIUS,
        rating: 0,
        color: loreRefBoard_FACTION_CIRCLE_DEFAULT_COLOR,
    };

    data.circles.push(circle);
    await loreRefBoard_saveFactionDataForTab(app.activeTab, data);
    await loreRefBoard_renderFactionCircles(app, html);
    if (app._faction.standingPanelOpen) await _loreRefBoard_renderFactionStandingPanel(app, html);
}

function _loreRefBoard_shownColor(color) {
    const input = document.createElement("input");
    input.type = "color";
    input.value = color || loreRefBoard_FACTION_CIRCLE_DEFAULT_COLOR;
    return input.value.toLowerCase();
}

async function _loreRefBoard_factionCircleSettingsDialog(app, html, circleId) {
    const tabId = app.activeTab;
    const data = await loreRefBoard_loadFactionDataForTab(tabId);
    const circle = data.circles.find((c) => c.id === circleId);
    if (!circle) return;

    const uid = foundry.utils.randomID();
    const nameInputId = `lrt-faction-cs-name-${uid}`;
    const colorInputId = `lrt-faction-cs-color-${uid}`;

    const content = `
      <form>
        <div style="display:flex;flex-direction:column;gap:10px;padding:6px 0">
          <div>
            <label style="display:block;margin-bottom:4px;font-weight:bold">
              ${game.i18n.localize("lore-reference-board.Faction.Circle.Settings.LabelName")}
            </label>
            <input type="text" id="${nameInputId}" name="circleName" value="${loreRefBoard_escapeHtml(circle.name ?? "")}"
                   style="width:100%" autofocus />
          </div>
          <div>
            <label style="display:block;margin-bottom:4px;font-weight:bold">
              ${game.i18n.localize("lore-reference-board.Faction.Circle.Settings.LabelColor")}
            </label>
            <input type="color" id="${colorInputId}" name="circleColor" value="${loreRefBoard_escapeHtml(circle.color || loreRefBoard_FACTION_CIRCLE_DEFAULT_COLOR)}"
                   style="width:100%;height:32px;padding:0;border:none;background:none" />
          </div>
        </div>
      </form>
    `;

    const result = await loreRefBoard_Dialog.wait({
        window: { title: game.i18n.localize("lore-reference-board.Faction.Circle.Settings.Title") },
        classes: ["lore-rb-dialog"],
        position: { width: 360 },
        content,
        buttons: [
            {
                action: "save",
                label: game.i18n.localize("lore-reference-board.Common.Save"),
                default: true,
                callback: (_ev, btn) => {
                    const form = btn.closest("dialog")?.querySelector("form")?.elements;
                    return {
                        action: "save",
                        name: (form?.circleName?.value ?? "").trim(),
                        color: form?.circleColor?.value ?? loreRefBoard_FACTION_CIRCLE_DEFAULT_COLOR,
                    };
                },
            },
            { action: "delete", label: game.i18n.localize("lore-reference-board.Faction.Circle.Settings.BtnDelete"), callback: () => ({ action: "delete" }) },
            { action: "cancel", label: game.i18n.localize("lore-reference-board.Common.Cancel") },
        ],
        rejectClose: false,
    });

    loreRefBoard_attachDialogValidation(nameInputId, "save", ["circleName"]);

    if (!result || result === "cancel") return;

    if (result.action === "delete") {
        const confirmed = await loreRefBoard_Dialog.confirm({
            classes: ["lore-rb-dialog"],
            position: { width: 400 },
            window: { title: game.i18n.localize("lore-reference-board.Faction.Circle.Settings.DeleteTitle") },
            content: `<p>${game.i18n.format("lore-reference-board.Faction.Circle.Settings.DeleteContent", { name: loreRefBoard_escapeHtml(circle.name ?? "") })}</p>`,
            rejectClose: false,
        });
        if (!confirmed) return;

        const fresh = await loreRefBoard_loadFactionDataForTab(tabId);
        fresh.circles = fresh.circles.filter((c) => c.id !== circleId);
        fresh.relationships = (fresh.relationships ?? []).filter((r) => r.from !== circleId && r.to !== circleId);
        await loreRefBoard_saveFactionDataForTab(tabId, fresh);
        if (app.activeTab !== tabId) return;
        await loreRefBoard_renderFactionCircles(app, html);
        await loreRefBoard_renderFactionRelationships(app, html);
        if (app._faction.standingPanelOpen) await _loreRefBoard_renderFactionStandingPanel(app, html);
        return;
    }

    const name = (result.name ?? "").trim();
    if (!name) return ui.notifications.warn(game.i18n.localize("lore-reference-board.Faction.Circle.Settings.NameRequired"));

    const fresh = await loreRefBoard_loadFactionDataForTab(tabId);
    const target = fresh.circles.find((c) => c.id === circleId);
    if (!target) return ui.notifications.warn(game.i18n.localize("lore-reference-board.Faction.Circle.Settings.Gone"));
    if (name !== (circle.name ?? "").trim()) target.name = name;
    if (_loreRefBoard_shownColor(result.color) !== _loreRefBoard_shownColor(circle.color)) {
        target.color = result.color || loreRefBoard_FACTION_CIRCLE_DEFAULT_COLOR;
    }
    await loreRefBoard_saveFactionDataForTab(tabId, fresh);
    if (app.activeTab !== tabId) return;
    await loreRefBoard_renderFactionCircles(app, html);
    await loreRefBoard_renderFactionRelationships(app, html);
    if (app._faction.standingPanelOpen) await _loreRefBoard_renderFactionStandingPanel(app, html);
}

export { loreRefBoard_FACTION_CIRCLE_DEFAULT_COLOR, loreRefBoard_FACTION_CIRCLE_DEFAULT_RADIUS, loreRefBoard_addFactionCircle, loreRefBoard_renderFactionCircles };
