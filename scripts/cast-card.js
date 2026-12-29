import { loreRefBoard_loadCastDataMap, loreRefBoard_saveCastEntry } from "./storage.js";
import { loreRefBoard_escapeHtml } from "./utils.js";

const loreRefBoard_CAST_GENERATED_FIELDS = ["name", "role", "quote", "quirks", "voice", "hook", "secret", "want"];

let _loreRefBoard_castGen = null;
let _loreRefBoard_castGenLoad = null;
function loreRefBoard_loadCastGenerator() {
    _loreRefBoard_castGenLoad ??= import("./cast-generator.js")
        .then(mod => (_loreRefBoard_castGen = mod))
        .catch(err => { _loreRefBoard_castGenLoad = null; throw err; });
    return _loreRefBoard_castGenLoad;
}

function _loreRefBoard_snapshotGeneratedFields(entry) {
    const snap = {};
    for (const f of loreRefBoard_CAST_GENERATED_FIELDS) snap[f] = entry[f];
    return snap;
}

async function loreRefBoard_regenerateCastField(castId, field) {
    const map = await loreRefBoard_loadCastDataMap();
    const entry = map[castId];
    if (!entry) return null;
    const gen = await loreRefBoard_loadCastGenerator();
    entry.previousGeneration = _loreRefBoard_snapshotGeneratedFields(entry);
    entry[field] = gen.loreRefBoard_generateCastField(field, { species: entry.species, namingStyle: entry.namingStyle });
    await loreRefBoard_saveCastEntry(castId, entry);
    return entry;
}

async function loreRefBoard_regenerateCastAll(castId) {
    const map = await loreRefBoard_loadCastDataMap();
    const entry = map[castId];
    if (!entry) return null;
    const gen = await loreRefBoard_loadCastGenerator();
    entry.previousGeneration = _loreRefBoard_snapshotGeneratedFields(entry);
    Object.assign(entry, gen.loreRefBoard_generateCastFields({ species: entry.species, namingStyle: entry.namingStyle }));
    await loreRefBoard_saveCastEntry(castId, entry);
    return entry;
}

async function loreRefBoard_undoCastGeneration(castId) {
    const map = await loreRefBoard_loadCastDataMap();
    const entry = map[castId];
    if (!entry?.previousGeneration) return null;
    for (const f of loreRefBoard_CAST_GENERATED_FIELDS) entry[f] = entry.previousGeneration[f] ?? (f === "quirks" ? [] : "");
    entry.previousGeneration = null;
    await loreRefBoard_saveCastEntry(castId, entry);
    return entry;
}

async function loreRefBoard_updateCastEntryField(castId, field, value) {
    const map = await loreRefBoard_loadCastDataMap();
    const entry = map[castId];
    if (!entry) return null;
    entry[field] = field === "quirks"
        ? value.split(",").map(s => s.trim()).filter(Boolean)
        : value;
    await loreRefBoard_saveCastEntry(castId, entry);
    return entry;
}

function _loreRefBoard_fieldRow(field, label, value) {
    return `
        <div class="lrc-field-row lrc-field-row--stacked">
            <label>${loreRefBoard_escapeHtml(label)}</label>
            <textarea class="lrc-field-input" data-field="${field}" rows="1">${loreRefBoard_escapeHtml(value ?? "")}</textarea>
            <button type="button" class="lrc-reroll" data-field="${field}" data-keyboard-focus title="${game.i18n.localize("lore-reference-board.Cast.Reroll")}">
                <i class="fas fa-dice"></i>
            </button>
        </div>`;
}

function loreRefBoard_renderCastFrontFields(entry) {
    const quirks = Array.isArray(entry.quirks) ? entry.quirks.join(", ") : "";
    return [
        _loreRefBoard_fieldRow("name", game.i18n.localize("lore-reference-board.Cast.FieldName"), entry.name),
        _loreRefBoard_fieldRow("role", game.i18n.localize("lore-reference-board.Cast.FieldRole"), entry.role),
        _loreRefBoard_fieldRow("quote", game.i18n.localize("lore-reference-board.Cast.FieldQuote"), entry.quote),
        _loreRefBoard_fieldRow("quirks", game.i18n.localize("lore-reference-board.Cast.FieldQuirks"), quirks),
        _loreRefBoard_fieldRow("voice", game.i18n.localize("lore-reference-board.Cast.FieldVoice"), entry.voice),
        _loreRefBoard_fieldRow("hook", game.i18n.localize("lore-reference-board.Cast.FieldHook"), entry.hook),
    ].join("");
}

function loreRefBoard_renderCastBackFields(entry) {
    const area = (field, label, value, rows, { reroll = false } = {}) => {
        const rerollBtn = reroll
            ? `<button type="button" class="lrc-reroll" data-field="${field}" data-keyboard-focus title="${game.i18n.localize("lore-reference-board.Cast.Reroll")}">
                    <i class="fas fa-dice"></i>
                </button>`
            : "";
        return `
        <div class="lrc-field-row lrc-field-row--stacked">
            <label>${loreRefBoard_escapeHtml(label)}</label>
            <textarea class="lrc-field-textarea" data-field="${field}" rows="${rows}">${loreRefBoard_escapeHtml(value ?? "")}</textarea>
            ${rerollBtn}
        </div>`;
    };
    return [
        area("secret", game.i18n.localize("lore-reference-board.Cast.FieldSecret"), entry.secret, 2, { reroll: true }),
        area("want", game.i18n.localize("lore-reference-board.Cast.FieldWant"), entry.want, 2, { reroll: true }),
        area("notes", game.i18n.localize("lore-reference-board.Cast.FieldNotes"), entry.notes, 3),
    ].join("");
}

function _loreRefBoard_genOptionsHtml(entry) {
    const gen = _loreRefBoard_castGen;
    const speciesValue = entry.species || "any";
    const speciesOpts = [`<option value="any"${speciesValue === "any" ? " selected" : ""}>${game.i18n.localize("lore-reference-board.Cast.SpeciesAny")}</option>`]
        .concat((gen?.loreRefBoard_getCastSpeciesList() ?? []).map(id =>
            `<option value="${id}"${speciesValue === id ? " selected" : ""}>${loreRefBoard_escapeHtml(gen.loreRefBoard_CAST_SPECIES_LABELS[id])}</option>`
        )).join("");

    const styleValue = entry.namingStyle || "any";
    const styleOpts = ["any", ...(gen?.loreRefBoard_CAST_NAMING_STYLES ?? [])].map(id => {
        const key = `Naming${id.charAt(0).toUpperCase()}${id.slice(1)}`;
        return `<option value="${id}"${styleValue === id ? " selected" : ""}>${game.i18n.localize(`lore-reference-board.Cast.${key}`)}</option>`;
    }).join("");

    return `
        <div class="lrc-gen-options">
            <div class="lrc-gen-option">
                <label>${game.i18n.localize("lore-reference-board.Cast.FieldSpecies")}</label>
                <select class="lrc-species-select">${speciesOpts}</select>
            </div>
            <div class="lrc-gen-option">
                <label>${game.i18n.localize("lore-reference-board.Cast.FieldNamingStyle")}</label>
                <select class="lrc-naming-select">${styleOpts}</select>
            </div>
        </div>`;
}

function loreRefBoard_renderCastCard(entry, { showBack = false, castId = entry.id } = {}) {
    const flipLabel = showBack
        ? game.i18n.localize("lore-reference-board.Cast.ShowFront")
        : game.i18n.localize("lore-reference-board.Cast.ShowBack");
    const undoBtn = entry.previousGeneration
        ? `<button type="button" class="lrc-undo" data-keyboard-focus title="${game.i18n.localize("lore-reference-board.Cast.Undo")}"><i class="fas fa-rotate-left"></i></button>`
        : "";
    return `
        <div class="lrc-card" data-cast-id="${loreRefBoard_escapeHtml(castId ?? "")}">
            <div class="lrc-card-header">
                <button type="button" class="lrc-flip" data-keyboard-focus>
                    <i class="fas fa-rotate"></i> ${flipLabel}
                </button>
                <button type="button" class="lrc-regen-all" data-keyboard-focus title="${game.i18n.localize("lore-reference-board.Cast.RegenAll")}">
                    <i class="fas fa-dice-d20"></i>
                </button>
                ${undoBtn}
            </div>
            ${_loreRefBoard_genOptionsHtml(entry)}
            <div class="lrc-card-body">
                ${showBack ? loreRefBoard_renderCastBackFields(entry) : loreRefBoard_renderCastFrontFields(entry)}
            </div>
        </div>`;
}

const loreRefBoard_CAST_FIELD_MAX_HEIGHT = 140;

function _loreRefBoard_autoGrowField(el) {
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight + el.offsetHeight - el.clientHeight, loreRefBoard_CAST_FIELD_MAX_HEIGHT) + "px";
}

// v13+ needs data-keyboard-focus to Tab to buttons outside forms
const _loreRefBoard_CAST_BUTTONS = ["lrc-reroll", "lrc-regen-all", "lrc-undo", "lrc-flip"];

function loreRefBoard_castTypingIn(root) {
    const field = root?.ownerDocument?.activeElement;
    if (!field?.matches || !root.contains(field)) return null;
    const button = _loreRefBoard_CAST_BUTTONS.find(name => field.classList.contains(name));
    if (button) return field.matches(":focus-visible") ? { castId: field.closest(".lrc-card")?.dataset.castId ?? "", button, field: field.dataset.field ?? null } : null;
    if (!field.matches(".lrc-field-input, .lrc-field-textarea")) return null;
    return {
        castId: field.closest(".lrc-card")?.dataset.castId ?? "",
        field: field.dataset.field,
        value: field.value,
        start: field.selectionStart,
        end: field.selectionEnd,
    };
}

function loreRefBoard_resumeCastTyping(root, typing) {
    if (!typing) return;
    const card = [...root.querySelectorAll(".lrc-card")].find(c => (c.dataset.castId ?? "") === typing.castId);
    if (typing.button) {
        const pressed = card?.querySelector(`.${typing.button}${typing.field ? `[data-field="${typing.field}"]` : ""}`);
        (pressed ?? card?.querySelector(".lrc-regen-all"))?.focus({ preventScroll: true });
        return;
    }
    const field = card?.querySelector(`textarea[data-field="${typing.field}"]`);
    if (!field) return;
    field.value = typing.value;
    field.focus({ preventScroll: true });
    field.setSelectionRange(typing.start, typing.end);
}

function loreRefBoard_wireCastCardEvents(container, castId, { onChange, onEdit = onChange, onFlip } = {}) {
    if (!container) return;
    const $c = $(container);

    const $growFields = $c.find(".lrc-field-input, .lrc-field-textarea");
    $growFields.each((_i, el) => _loreRefBoard_autoGrowField(el));
    $growFields.off("input.lrcGrow").on("input.lrcGrow", (ev) => _loreRefBoard_autoGrowField(ev.currentTarget));

    // restoring typed text doesn't fire change so save on blur
    $growFields.off("change blur").on("change blur", async (ev) => {
        const el = ev.currentTarget;
        if (el.value === el.defaultValue) return;
        el.defaultValue = el.value;
        const field = el.dataset.field, value = el.value;
        await loreRefBoard_updateCastEntryField(castId, field, value);
        onEdit?.(field, value);
    });

    $c.find(".lrc-reroll").off("click").on("click", async (ev) => {
        const field = ev.currentTarget.dataset.field;
        await loreRefBoard_regenerateCastField(castId, field);
        onChange?.();
    });

    $c.find(".lrc-regen-all").off("click").on("click", async () => {
        await loreRefBoard_regenerateCastAll(castId);
        onChange?.();
    });

    $c.find(".lrc-undo").off("click").on("click", async () => {
        await loreRefBoard_undoCastGeneration(castId);
        onChange?.();
    });

    $c.find(".lrc-flip").off("click").on("click", () => {
        onFlip?.();
    });

    $c.find(".lrc-species-select").off("change").on("change", async (ev) => {
        const value = ev.currentTarget.value;
        await loreRefBoard_updateCastEntryField(castId, "species", value);
        onEdit?.("species", value);
    });

    $c.find(".lrc-naming-select").off("change").on("change", async (ev) => {
        const value = ev.currentTarget.value;
        await loreRefBoard_updateCastEntryField(castId, "namingStyle", value);
        onEdit?.("namingStyle", value);
    });
}

export {
    loreRefBoard_castTypingIn,
    loreRefBoard_resumeCastTyping,
    loreRefBoard_loadCastGenerator,
    loreRefBoard_regenerateCastField,
    loreRefBoard_regenerateCastAll,
    loreRefBoard_undoCastGeneration,
    loreRefBoard_updateCastEntryField,
    loreRefBoard_renderCastFrontFields,
    loreRefBoard_renderCastBackFields,
    loreRefBoard_renderCastCard,
    loreRefBoard_wireCastCardEvents,
};
