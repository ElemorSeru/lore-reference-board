import { loreRefBoard_Dialog, loreRefBoard_find } from "./compat.js";
import { loreRefBoard_FACTION_CIRCLE_DEFAULT_RADIUS } from "./faction-circles.js";
import { loreRefBoard_factionLineLayout } from "./faction-layout.js";
import { loreRefBoard_getFactionLineNames, loreRefBoard_loadFactionDataForTab, loreRefBoard_loadRelationshipTypes, loreRefBoard_saveFactionDataForTab, loreRefBoard_saveRelationshipTypes, loreRefBoard_setFactionLineNames } from "./storage.js";
import { loreRefBoard_LINE_DASH, loreRefBoard_afterDialogRender, loreRefBoard_escapeHtml, loreRefBoard_lineDashArray } from "./utils.js";

const loreRefBoard_FACTION_REL_DEFAULT_COLOR = "#888888";
const loreRefBoard_FACTION_REL_CAP_SIZE = 7;

function _loreRefBoard_factionStyleLabelKey(style) {
    return { solid: "Solid", dashed: "Dashed", dotted: "Dotted", "dash-dot": "DashDot" }[style] ?? "Solid";
}

function _loreRefBoard_factionRelGroupKey(a, b) {
    return [a, b].sort().join("::");
}

function _loreRefBoard_factionSvgEl(doc, tag, className) {
    const el = doc.createElementNS("http://www.w3.org/2000/svg", tag);
    el.setAttribute("class", className);
    return el;
}

async function loreRefBoard_renderFactionRelationships(app, html) {
    const canvasEl = html.find("#lrt-faction-canvas")[0];
    const svg = html.find("#lrt-faction-lines")[0];
    const names = html.find("#lrt-faction-line-names")[0];
    if (!canvasEl || !svg || !names) return;

    const data = await loreRefBoard_loadFactionDataForTab(app.activeTab);
    const types = await loreRefBoard_loadRelationshipTypes();

    svg.innerHTML = "";
    names.innerHTML = "";
    _loreRefBoard_clearFactionFocus(app, canvasEl);

    app._faction.circleGeom = new Map();
    for (const c of data.circles) {
        app._faction.circleGeom.set(c.id, { x: c.x, y: c.y, r: c.r ?? loreRefBoard_FACTION_CIRCLE_DEFAULT_RADIUS });
    }
    app._faction.relLines = [];

    const groups = new Map();
    for (const rel of data.relationships) {
        const key = _loreRefBoard_factionRelGroupKey(rel.from, rel.to);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(rel);
    }

    const doc = svg.ownerDocument;
    for (const rels of groups.values()) {
        const total = rels.length;
        rels.forEach((rel, index) => {
            if (!app._faction.circleGeom.has(rel.from) || !app._faction.circleGeom.has(rel.to)) return;

            const type = types.find((t) => t.id === rel.typeId);
            const color = type?.color || loreRefBoard_FACTION_REL_DEFAULT_COLOR;

            const g = _loreRefBoard_factionSvgEl(doc, "g", "lrt-faction-rel-line");
            g.setAttribute("data-relid", rel.id);
            g.style.setProperty("--lrt-faction-line", color);

            const hit = _loreRefBoard_factionSvgEl(doc, "line", "lrt-faction-rel-line-hit");
            const casing = _loreRefBoard_factionSvgEl(doc, "line", "lrt-faction-rel-line-casing");
            const visible = _loreRefBoard_factionSvgEl(doc, "line", "lrt-faction-rel-line-visible");
            visible.setAttribute("stroke-dasharray", loreRefBoard_lineDashArray(type?.lineStyle));
            const caps = [0, 1].map(() => {
                const cap = _loreRefBoard_factionSvgEl(doc, "rect", "lrt-faction-rel-line-cap");
                cap.setAttribute("width", loreRefBoard_FACTION_REL_CAP_SIZE);
                cap.setAttribute("height", loreRefBoard_FACTION_REL_CAP_SIZE);
                return cap;
            });
            g.append(hit, casing, visible, ...caps);
            svg.appendChild(g);

            const name = doc.createElement("div");
            name.className = "lrt-faction-rel-name";
            name.dataset.relid = rel.id;
            name.style.setProperty("--lrt-faction-line", color);
            name.textContent = type?.label ?? "";
            names.appendChild(name);

            app._faction.relLines.push({ relId: rel.id, fromId: rel.from, toId: rel.to, index, total, groupEl: g, lineEls: [hit, casing, visible], capEls: caps, nameEl: name });
        });
    }

    for (const line of app._faction.relLines) {
        line.w = line.nameEl.offsetWidth;
        line.h = line.nameEl.offsetHeight;
    }
    _loreRefBoard_placeFactionLines(app);
    _loreRefBoard_bindFactionRelationshipEvents(app, html);
}

function _loreRefBoard_placeFactionLines(app) {
    const lines = app._faction.relLines;
    const laid = loreRefBoard_factionLineLayout(app._faction.circleGeom, lines);
    const n = (v) => Math.round(v * 10) / 10;
    const half = loreRefBoard_FACTION_REL_CAP_SIZE / 2;

    lines.forEach((line, i) => {
        const at = laid[i];
        if (!at) return;

        const spot = [at.x1, at.y1, at.x2, at.y2, at.lx, at.ly].map(n).join(" ");
        if (spot === line.spot) return;
        line.spot = spot;

        for (const el of line.lineEls) {
            el.setAttribute("x1", n(at.x1));
            el.setAttribute("y1", n(at.y1));
            el.setAttribute("x2", n(at.x2));
            el.setAttribute("y2", n(at.y2));
        }
        [[at.x1, at.y1], [at.x2, at.y2]].forEach(([x, y], end) => {
            const cap = line.capEls[end];
            cap.setAttribute("x", n(x - half));
            cap.setAttribute("y", n(y - half));
            cap.setAttribute("transform", `rotate(45 ${n(x)} ${n(y)})`);
        });
        line.nameEl.style.left = `${n(at.lx)}px`;
        line.nameEl.style.top = `${n(at.ly)}px`;
    });
}

function _loreRefBoard_updateRelationshipLinesForCircle(app, circleId, newX, newY, newR) {
    if (!app._faction.circleGeom || !app._faction.relLines) return;
    app._faction.circleGeom.set(circleId, { x: newX, y: newY, r: newR });
    _loreRefBoard_placeFactionLines(app);
}

function _loreRefBoard_clearFactionFocus(app, canvasEl) {
    app._faction.focus = null;
    canvasEl.classList.remove("lrt-faction-canvas--focus", "lrt-faction-canvas--focus-line");
    canvasEl.querySelectorAll(".lrt-faction-lit").forEach((el) => el.classList.remove("lrt-faction-lit"));
}

function _loreRefBoard_focusFaction(app, canvasEl, target) {
    const rel = target.closest(".lrt-faction-rel-line, .lrt-faction-rel-name");
    const circle = rel ? null : target.closest(".lrt-faction-circle");
    const key = rel ? `rel:${rel.dataset.relid}` : circle ? `circle:${circle.dataset.circleid}` : null;
    if (key === app._faction.focus) return;

    _loreRefBoard_clearFactionFocus(app, canvasEl);
    if (!key || canvasEl.classList.contains("lrt-faction-canvas--dragging")) return;

    const circleId = circle?.dataset.circleid;
    const lit = new Set(circle ? [circleId] : []);
    for (const line of app._faction.relLines ?? []) {
        if (rel ? line.relId !== rel.dataset.relid : line.fromId !== circleId && line.toId !== circleId) continue;
        lit.add(line.fromId);
        lit.add(line.toId);
        line.groupEl.classList.add("lrt-faction-lit");
        line.nameEl.classList.add("lrt-faction-lit");
    }
    for (const el of canvasEl.querySelectorAll(".lrt-faction-circle")) {
        el.classList.toggle("lrt-faction-lit", lit.has(el.dataset.circleid));
    }
    canvasEl.classList.add("lrt-faction-canvas--focus");
    canvasEl.classList.toggle("lrt-faction-canvas--focus-line", !!rel);
    app._faction.focus = key;
}

function loreRefBoard_showFactionLineLabels(html) {
    html.find("#lrt-faction-canvas").toggleClass("lrt-faction-canvas--names-hover", !loreRefBoard_getFactionLineNames());
}

function loreRefBoard_toggleFactionRelationshipMode(app, html) {
    app._faction.relMode = !app._faction.relMode;
    app._faction.relFirst = null;
    html.find(".lrt-faction-circle--rel-selected").removeClass("lrt-faction-circle--rel-selected");
    html.find("#lrt-faction-add-relationship").toggleClass("active", app._faction.relMode);
    html.find("#lrt-faction-canvas").toggleClass("lrt-faction-canvas--rel-mode", app._faction.relMode);

    if (app._faction.relMode) {
        ui.notifications.info(game.i18n.localize("lore-reference-board.Faction.Relationship.ModeHint"));
    }
}

async function _loreRefBoard_handleCircleRelClick(app, html, circleId) {
    if (!app._faction.relFirst) {
        app._faction.relFirst = circleId;
        html.find(`.lrt-faction-circle[data-circleid="${circleId}"]`).addClass("lrt-faction-circle--rel-selected");
        return;
    }

    if (app._faction.relFirst === circleId) {
        html.find(`.lrt-faction-circle[data-circleid="${circleId}"]`).removeClass("lrt-faction-circle--rel-selected");
        app._faction.relFirst = null;
        return;
    }

    const fromId = app._faction.relFirst;
    const toId = circleId;
    const tabId = app.activeTab;

    html.find(".lrt-faction-circle--rel-selected").removeClass("lrt-faction-circle--rel-selected");
    app._faction.relFirst = null;

    const types = await loreRefBoard_loadRelationshipTypes();
    if (!types.length) {
        ui.notifications.warn(game.i18n.localize("lore-reference-board.Faction.Relationship.NoTypes"));
        return;
    }

    const result = await _loreRefBoard_factionRelationshipDialog(types, null);
    if (!result || result === "cancel") return;

    const data = await loreRefBoard_loadFactionDataForTab(tabId);
    if (![fromId, toId].every(id => (data.circles ?? []).some(c => c.id === id))) {
        ui.notifications.warn(game.i18n.localize("lore-reference-board.Faction.Circle.Settings.Gone"));
        return;
    }
    data.relationships.push({ id: foundry.utils.randomID(), from: fromId, to: toId, typeId: result.typeId });
    await loreRefBoard_saveFactionDataForTab(tabId, data);
    if (app.activeTab === tabId) await loreRefBoard_renderFactionRelationships(app, html);
}

async function _loreRefBoard_factionRelationshipDialog(types, existing) {
    const uid = foundry.utils.randomID();
    const selectId = `lrt-faction-rel-type-${uid}`;

    const options = types.map((t) =>
        `<option value="${loreRefBoard_escapeHtml(t.id)}" ${existing?.typeId === t.id ? "selected" : ""}>${loreRefBoard_escapeHtml(t.label)}</option>`
    ).join("");

    const content = `
      <form>
        <div style="display:flex;flex-direction:column;gap:10px;padding:6px 0">
          <div>
            <label style="display:block;margin-bottom:4px;font-weight:bold">
              ${game.i18n.localize("lore-reference-board.Faction.Relationship.LabelType")}
            </label>
            <select id="${selectId}" name="relType" style="width:100%">${options}</select>
          </div>
        </div>
      </form>
    `;

    const _btns = [
        {
            action: "save",
            label: game.i18n.localize("lore-reference-board.Common.Save"),
            default: true,
            callback: (_ev, btn) => {
                const form = btn.closest("dialog")?.querySelector("form")?.elements;
                return { action: "save", typeId: form?.relType?.value };
            },
        },
    ];
    if (existing) _btns.push({ action: "delete", label: game.i18n.localize("lore-reference-board.Faction.Relationship.BtnDelete"), callback: () => ({ action: "delete" }) });
    _btns.push({ action: "cancel", label: game.i18n.localize("lore-reference-board.Common.Cancel") });

    return loreRefBoard_Dialog.wait({
        window: { title: game.i18n.localize("lore-reference-board.Faction.Relationship.Title") },
        classes: ["lore-rb-dialog"],
        position: { width: 360 },
        content,
        buttons: _btns,
        rejectClose: false,
    }).then(r => r ?? "cancel");
}

async function _loreRefBoard_editFactionRelationship(app, html, relId) {
    const tabId = app.activeTab;

    const data = await loreRefBoard_loadFactionDataForTab(tabId);
    const rel = data.relationships.find((r) => r.id === relId);
    if (!rel) return;

    const types = await loreRefBoard_loadRelationshipTypes();
    const result = await _loreRefBoard_factionRelationshipDialog(types, rel);
    if (!result || result === "cancel") return;

    const fresh = await loreRefBoard_loadFactionDataForTab(tabId);
    if (result.action === "delete") {
        fresh.relationships = fresh.relationships.filter((r) => r.id !== relId);
    } else {
        const r = fresh.relationships.find((r) => r.id === relId);
        if (r) r.typeId = result.typeId;
    }
    await loreRefBoard_saveFactionDataForTab(tabId, fresh);
    if (app.activeTab === tabId) await loreRefBoard_renderFactionRelationships(app, html);
}

function _loreRefBoard_bindFactionRelationshipEvents(app, html) {
    const canvasEl = html.find("#lrt-faction-canvas")[0];
    if (!canvasEl) return;

    $(canvasEl).off(".lrtfactionrel")
        .on("click.lrtfactionrel", ".lrt-faction-rel-line, .lrt-faction-rel-name", async function (ev) {
            ev.stopPropagation();
            await _loreRefBoard_editFactionRelationship(app, html, this.dataset.relid);
        })
        .on("mouseover.lrtfactionrel", (ev) => _loreRefBoard_focusFaction(app, canvasEl, ev.target))
        .on("mouseleave.lrtfactionrel", () => _loreRefBoard_clearFactionFocus(app, canvasEl));
}

function _loreRefBoard_factionRelTypeRowHtml(type) {
    const styleOptions = Object.keys(loreRefBoard_LINE_DASH).map((key) =>
        `<option value="${key}" ${type.lineStyle === key ? "selected" : ""}>${game.i18n.localize(`lore-reference-board.Faction.RelationshipTypes.Style.${_loreRefBoard_factionStyleLabelKey(key)}`)}</option>`
    ).join("");

    return `
      <div class="lrt-faction-reltype-row" data-typeid="${loreRefBoard_escapeHtml(type.id)}">
        <input type="text" name="label" value="${loreRefBoard_escapeHtml(type.label)}" placeholder="${game.i18n.localize("lore-reference-board.Faction.RelationshipTypes.LabelName")}" />
        <select name="lineStyle">${styleOptions}</select>
        <input type="color" name="color" value="${loreRefBoard_escapeHtml(type.color || loreRefBoard_FACTION_REL_DEFAULT_COLOR)}" />
        <button type="button" class="lrt-faction-reltype-remove" title="${game.i18n.localize("lore-reference-board.Faction.RelationshipTypes.BtnDeleteType")}">
          <i class="fas fa-trash"></i>
        </button>
      </div>
    `;
}

function _loreRefBoard_collectFactionRelTypeRows(h) {
    const rows = h.find(".lrt-faction-reltype-row").toArray();
    const types = [];
    for (const row of rows) {
        const $row = $(row);
        const label = ($row.find('[name="label"]').val() ?? "").trim();
        if (!label) continue;
        types.push({
            id: row.dataset.typeid || foundry.utils.randomID(),
            label,
            lineStyle: $row.find('[name="lineStyle"]').val() || "solid",
            color: $row.find('[name="color"]').val() || loreRefBoard_FACTION_REL_DEFAULT_COLOR,
        });
    }
    return types;
}

async function loreRefBoard_manageFactionRelationshipTypesDialog(app, html) {
    const types = await loreRefBoard_loadRelationshipTypes();

    const content = `
      <form>
        <div class="lrt-faction-reltype-labels">
          <label>
            <input type="checkbox" name="showLabels"${loreRefBoard_getFactionLineNames() ? " checked" : ""} />
            <span>${game.i18n.localize("lore-reference-board.Faction.RelationshipTypes.ShowLabels")}</span>
          </label>
          <p>${game.i18n.localize("lore-reference-board.Faction.RelationshipTypes.ShowLabelsHint")}</p>
        </div>
        <div class="lrt-faction-reltype-list">
          ${types.map(_loreRefBoard_factionRelTypeRowHtml).join("")}
        </div>
        <button type="button" class="lrt-faction-reltype-add">
          <i class="fas fa-plus"></i> ${game.i18n.localize("lore-reference-board.Faction.RelationshipTypes.BtnAddType")}
        </button>
      </form>
    `;

    const _relTypePromise = loreRefBoard_Dialog.wait({
        window: { title: game.i18n.localize("lore-reference-board.Faction.RelationshipTypes.Title") },
        classes: ["lore-rb-dialog"],
        position: { width: 480 },
        content,
        buttons: [
            {
                action: "save",
                label: game.i18n.localize("lore-reference-board.Common.Save"),
                default: true,
                callback: (_ev, btn) => {
                    const $dlg = $(btn.closest("dialog"));
                    return { types: _loreRefBoard_collectFactionRelTypeRows($dlg), labels: $dlg.find('[name="showLabels"]').prop("checked") };
                },
            },
            { action: "cancel", label: game.i18n.localize("lore-reference-board.Common.Cancel") },
        ],
        rejectClose: false,
    });

    loreRefBoard_afterDialogRender(() => {
        const addBtn = loreRefBoard_find(".lrt-faction-reltype-add");
        if (!addBtn) return false;
        const $dlg = $(addBtn.closest("dialog"));
        const $list = $dlg.find(".lrt-faction-reltype-list");
        addBtn.addEventListener("click", () => {
            const row = $(_loreRefBoard_factionRelTypeRowHtml({ id: foundry.utils.randomID(), label: "", lineStyle: "solid", color: loreRefBoard_FACTION_REL_DEFAULT_COLOR }));
            $list.append(row);
        });
        $list[0]?.addEventListener("click", (ev) => {
            const removeBtn = ev.target.closest(".lrt-faction-reltype-remove");
            if (removeBtn) $(removeBtn).closest(".lrt-faction-reltype-row").remove();
        });
        return true;
    });

    const result = (await _relTypePromise) ?? "cancel";

    if (!result || result === "cancel") return;

    await loreRefBoard_setFactionLineNames(result.labels);
    loreRefBoard_showFactionLineLabels(html);
    await loreRefBoard_saveRelationshipTypes(result.types);
    await loreRefBoard_renderFactionRelationships(app, html);
}

export { _loreRefBoard_clearFactionFocus, _loreRefBoard_handleCircleRelClick, _loreRefBoard_updateRelationshipLinesForCircle, loreRefBoard_manageFactionRelationshipTypesDialog, loreRefBoard_renderFactionRelationships, loreRefBoard_showFactionLineLabels, loreRefBoard_toggleFactionRelationshipMode };
