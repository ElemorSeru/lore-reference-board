
const _loreRefBoard_isMap = value => value !== null && typeof value === "object" && !Array.isArray(value);
const _loreRefBoard_copy = value => JSON.parse(JSON.stringify(value));

function _loreRefBoard_listIds(list) {
    if (!Array.isArray(list)) return null;
    const ids = list.map(entry => {
        if (_loreRefBoard_isMap(entry)) return (typeof entry.id === "string" && entry.id) ? `i:${entry.id}` : null;
        return (entry === null || typeof entry !== "object") ? `v:${JSON.stringify(entry)}` : null;
    });
    return (ids.includes(null) || new Set(ids).size !== ids.length) ? null : ids;
}

function loreRefBoard_boardDiff(base, mine) {
    if (mine === undefined) return base === undefined ? undefined : { del: true };
    if (base === undefined && (_loreRefBoard_isMap(mine) || _loreRefBoard_listIds(mine))) {
        return { make: Array.isArray(mine) ? "list" : "map", ...loreRefBoard_boardDiff(Array.isArray(mine) ? [] : {}, mine) };
    }
    if (_loreRefBoard_isMap(base) && _loreRefBoard_isMap(mine)) {
        const keys = {};
        for (const key of new Set([...Object.keys(base), ...Object.keys(mine)])) {
            const change = loreRefBoard_boardDiff(base[key], mine[key]);
            if (change) keys[key] = change;
        }
        return Object.keys(keys).length ? { keys } : undefined;
    }
    const was = _loreRefBoard_listIds(base), now = _loreRefBoard_listIds(mine);
    if (was && now) {
        const before = new Map(was.map((id, i) => [id, base[i]]));
        const kept = new Set(now);
        const list = {}, items = {}, add = [];
        now.forEach((id, i) => {
            if (!before.has(id)) return add.push([id, mine[i], i ? now[i - 1] : null]);
            const change = loreRefBoard_boardDiff(before.get(id), mine[i]);
            if (change) items[id] = change;
        });
        const del = was.filter(id => !kept.has(id));
        if (Object.keys(items).length) list.items = items;
        if (add.length) list.add = add;
        if (del.length) list.del = del;
        if (was.filter(id => kept.has(id)).join("\n") !== now.filter(id => before.has(id)).join("\n")) list.order = now;
        return Object.keys(list).length ? { list } : undefined;
    }
    return JSON.stringify(base) === JSON.stringify(mine) ? undefined : { set: mine };
}

function loreRefBoard_boardApply(now, change) {
    if (!change) return now;
    if (change.del) return undefined;
    if ("set" in change) return _loreRefBoard_copy(change.set);
    if (change.make && now === undefined) now = change.make === "list" ? [] : {};
    if (change.keys) {
        if (now !== undefined && now !== null && !_loreRefBoard_isMap(now)) return now;
        const out = _loreRefBoard_isMap(now) ? { ...now } : {};
        for (const [key, inner] of Object.entries(change.keys)) {
            if (!(key in out) && !inner.del && !inner.make && !("set" in inner)) continue;
            const value = loreRefBoard_boardApply(out[key], inner);
            if (value === undefined) delete out[key];
            else out[key] = value;
        }
        return out;
    }
    const ids = _loreRefBoard_listIds(now);
    if (!change.list || !ids) return now;
    const { items = {}, add = [], del = [], order = null } = change.list;
    const gone = new Set(del);
    let out = now.map((entry, i) => [ids[i], entry]).filter(([id]) => !gone.has(id))
        .map(([id, entry]) => [id, Object.hasOwn(items, id) ? loreRefBoard_boardApply(entry, items[id]) : entry]);
    for (const [id, value, after] of add) {
        const at = out.findIndex(([have]) => have === id);
        if (at >= 0) { out[at] = [id, _loreRefBoard_copy(value)]; continue; }
        const prev = after === null ? -1 : out.findIndex(([have]) => have === after);
        out.splice((after === null || prev >= 0) ? prev + 1 : out.length, 0, [id, _loreRefBoard_copy(value)]);
    }
    if (order) {
        const rank = new Map(order.map((id, i) => [id, i]));
        out = [...out.filter(([id]) => rank.has(id)).sort((a, b) => rank.get(a[0]) - rank.get(b[0])), ...out.filter(([id]) => !rank.has(id))];
    }
    return out.map(([, entry]) => entry);
}

function loreRefBoard_boardChangeOk(change, depth = 0) {
    if (change === null || change === undefined) return depth === 0;
    if (!_loreRefBoard_isMap(change) || depth > 40) return false;
    if (change.del === true || "set" in change) return true;
    const { make, keys, list } = change;
    if (make !== undefined && make !== "list" && make !== "map") return false;
    if (keys !== undefined && !(_loreRefBoard_isMap(keys) && Object.values(keys).every(inner => loreRefBoard_boardChangeOk(inner, depth + 1)))) return false;
    if (list !== undefined) {
        if (!_loreRefBoard_isMap(list)) return false;
        const { items = {}, add = [], del = [], order = [] } = list;
        if (!_loreRefBoard_isMap(items) || !Object.values(items).every(inner => loreRefBoard_boardChangeOk(inner, depth + 1))) return false;
        if (![add, del, order].every(Array.isArray) || ![...del, ...order].every(id => typeof id === "string")) return false;
        if (!add.every(entry => Array.isArray(entry) && entry.length === 3 && typeof entry[0] === "string" && entry[1] !== undefined && (entry[2] === null || typeof entry[2] === "string"))) return false;
    }
    return make !== undefined || keys !== undefined || list !== undefined;
}

export { loreRefBoard_boardApply, loreRefBoard_boardChangeOk, loreRefBoard_boardDiff };
