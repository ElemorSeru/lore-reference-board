import { loreRefBoard_MODULE_SCOPE } from "./module-init.js";

const _loreRefBoard_SB_PACK_KINDS = ["Macro", "RollTable", "Playlist", "Scene"];
const _loreRefBoard_SB_COPY_FLAG = "switchboardSource";

function loreRefBoard_sbInPack(uuid) {
    return typeof uuid === "string" && uuid.startsWith("Compendium.");
}

// a sound's link is its playlist's uuid plus .PlaylistSound.<id>
function loreRefBoard_sbPackRef(link) {
    if (!loreRefBoard_sbInPack(link?.uuid)) return null;
    let at = null;
    // v12 throws on a uuid it can't read and v13+ return null
    try { at = foundry.utils.parseUuid(link.uuid); } catch { at = null; }
    const sound = link.type === "PlaylistSound";
    const kind = sound ? "Playlist" : link.type;
    const cut = sound ? link.uuid.lastIndexOf(".PlaylistSound.") : -1;
    const fits = !!at?.documentId && at.documentType === kind && (sound ? at.type === "PlaylistSound" && cut !== -1 : !at.embedded?.length);
    return {
        kind,
        root: cut === -1 ? link.uuid : link.uuid.slice(0, cut),
        id: fits ? at.documentId : null,
        soundId: fits && sound ? at.id : null,
        pack: fits && at.collection?.documentName === kind ? at.collection : null,
    };
}

function loreRefBoard_sbPackProblem(ref) {
    if (!ref.pack) return "NoPack";
    if (!ref.pack.visible) return "PackHidden";
    return ref.pack.index.has(ref.id) ? null : "EntryGone";
}

function loreRefBoard_sbPackLabel(link, ref = loreRefBoard_sbPackRef(link)) {
    return ref?.pack?.title ?? link?.pack ?? "";
}

function loreRefBoard_sbFindCopy(ref) {
    const world = ref.kind === "Macro" ? null : game.collections.get(ref.kind);
    if (!world) return null;
    const mine = doc => doc?.flags?.[loreRefBoard_MODULE_SCOPE]?.[_loreRefBoard_SB_COPY_FLAG] === ref.root;
    const same = ref.id ? world.get(ref.id) : null;
    return mine(same) ? same : (world.find(mine) ?? null);
}

// stands in for a document on the strip. a pack entry is only an index row
function loreRefBoard_sbPackTarget(link) {
    const ref = loreRefBoard_sbPackRef(link);
    if (!ref) return null;
    const entry = loreRefBoard_sbPackProblem(ref) ? null : ref.pack.index.get(ref.id);
    const copy = loreRefBoard_sbFindCopy(ref);
    const sound = ref.soundId ? copy?.sounds.get(ref.soundId) ?? null : null;
    if (!entry && (!copy || (link.type === "PlaylistSound" && !sound))) return null;
    const live = link.type === "PlaylistSound" ? sound : copy;
    return {
        packLink: true,
        away: !entry,
        copy,
        name: link.type === "PlaylistSound" ? (sound?.name ?? link.name) : (entry?.name ?? copy.name),
        img: entry?.img ?? copy?.img ?? null,
        thumb: entry?.thumb ?? copy?.thumb ?? null,
        playing: !!live?.playing,
        active: !!copy?.active,
    };
}

async function loreRefBoard_sbPackDoc(ref) {
    if (loreRefBoard_sbPackProblem(ref)) return null;
    try {
        return (await ref.pack.getDocument(ref.id)) ?? null;
    } catch (err) {
        console.error("[lore-reference-board] reading a compendium entry failed:", err);
        return null;
    }
}

function loreRefBoard_sbNeedsCopy(doc) {
    if (doc.documentName === "Macro") return false;
    // core only marks results drawn or evens out weights in the world
    if (doc.documentName === "RollTable") return !(doc.replacement && doc.formula);
    return true;
}

function loreRefBoard_sbCanCopy(ref) {
    return !!game.collections.get(ref.kind)?.documentClass.canUserCreate(game.user);
}

// importFromCompendium also switches the sidebar tab so create it here
async function loreRefBoard_sbMakeCopy(ref, source) {
    const world = game.collections.get(ref.kind);
    // creating an id the world already has replaces that document
    const keepId = !world.has(source.id);
    const data = world.fromCompendium(source, { keepId, clearFolder: true });
    foundry.utils.setProperty(data, `flags.${loreRefBoard_MODULE_SCOPE}.${_loreRefBoard_SB_COPY_FLAG}`, ref.root);
    return world.documentClass.create(data, { keepId, fromCompendium: true });
}

async function loreRefBoard_sbRetireCopy(copy) {
    await copy.unsetFlag(loreRefBoard_MODULE_SCOPE, _loreRefBoard_SB_COPY_FLAG);
}

// v12 worlds can still hold the older flag
function loreRefBoard_sbOrigin(doc) {
    if (doc.documentName === "PlaylistSound") return null;
    const uuid = doc._stats?.compendiumSource ?? doc.flags?.core?.sourceId ?? null;
    return loreRefBoard_sbInPack(uuid) ? uuid : null;
}

function loreRefBoard_sbPacks() {
    return game.packs.filter(pack => _loreRefBoard_SB_PACK_KINDS.includes(pack.documentName) && pack.visible)
        .sort((a, b) => a.title.localeCompare(b.title, game.i18n.lang));
}

function loreRefBoard_sbPackEntries(pack) {
    return [...pack.index].map(entry => ({
        uuid: pack.getUuid(entry._id),
        type: pack.documentName,
        name: entry.name ?? "",
        img: entry.img ?? null,
        thumb: entry.thumb ?? null,
    }));
}

// sounds aren't in a pack's index so this loads its playlists
async function loreRefBoard_sbPackSounds(pack) {
    const playlists = await pack.getDocuments();
    return playlists.flatMap(playlist => [...playlist.sounds].map(sound => ({
        uuid: sound.uuid,
        type: "PlaylistSound",
        name: sound.name ?? "",
        note: playlist.name ?? "",
    })));
}

export {
    loreRefBoard_sbCanCopy,
    loreRefBoard_sbFindCopy,
    loreRefBoard_sbInPack,
    loreRefBoard_sbMakeCopy,
    loreRefBoard_sbNeedsCopy,
    loreRefBoard_sbOrigin,
    loreRefBoard_sbPackDoc,
    loreRefBoard_sbPackEntries,
    loreRefBoard_sbPackLabel,
    loreRefBoard_sbPackProblem,
    loreRefBoard_sbPackRef,
    loreRefBoard_sbPackSounds,
    loreRefBoard_sbPackTarget,
    loreRefBoard_sbPacks,
    loreRefBoard_sbRetireCopy,
};
