const loreRefBoard_FACTION_SMALL_RADIUS = 62;
const loreRefBoard_FACTION_FLAT_RADIUS = 50;
const loreRefBoard_FACTION_TINY_RADIUS = 40;

const _loreRefBoard_FACTION_TIER_COLORS = ["#e8808f", "#dba63f", "#a0a3ae", "#8fc59b", "#4fb872"];
const _loreRefBoard_FACTION_OPEN_TIER = 20;

const _loreRefBoard_FACTION_NAME_SWEEP = 150;
const _loreRefBoard_FACTION_NAME_INSET = 14;
const _loreRefBoard_FACTION_NAME_MIN = 11;
const _loreRefBoard_FACTION_NAME_SQUEEZE = 0.8;

const _loreRefBoard_FACTION_BAR_INSET = 9;
const _loreRefBoard_FACTION_BAR_REACH = 108;
const _loreRefBoard_FACTION_BAR_START_MAX = 64;

const _loreRefBoard_FACTION_LINE_GAP = 6;
const _loreRefBoard_FACTION_LINE_SPACING = 13;
const _loreRefBoard_FACTION_PLATE_ROOM = { w: 124, h: 26 };

const _loreRefBoard_clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const _loreRefBoard_rad = (deg) => deg * Math.PI / 180;
const _loreRefBoard_round = (n) => Math.round(n * 10) / 10;

function _loreRefBoard_mixHex(a, b, t) {
    const from = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
    const to = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
    return "#" + from.map((v, i) => Math.round(v + (to[i] - v) * t).toString(16).padStart(2, "0")).join("");
}

function loreRefBoard_factionTierIndex(tiers, rating) {
    const n = Number(rating) || 0;
    const index = tiers.findIndex((t) => t.max === null || t.max === undefined || n <= t.max);
    return index < 0 ? tiers.length - 1 : index;
}

function loreRefBoard_factionTierColor(tiers, index) {
    const colors = _loreRefBoard_FACTION_TIER_COLORS;
    const zero = loreRefBoard_factionTierIndex(tiers, 0);
    if (index === zero) return colors[2];
    const steps = index < zero ? zero : tiers.length - 1 - zero;
    const at = 2 + (index - zero) / steps * 2;
    const lo = Math.min(Math.floor(at), colors.length - 2);
    return _loreRefBoard_mixHex(colors[lo], colors[lo + 1], at - lo);
}

function loreRefBoard_factionStandingScale(tiers) {
    const zero = loreRefBoard_factionTierIndex(tiers, 0);
    const rising = (edges) => edges.reduce((out, e) => (Number.isFinite(e) && e > (out[out.length - 1] ?? 0) ? [...out, e] : out), []);
    const widest = (edges) => Math.max(0, ...edges.map((e, i) => e - (i ? edges[i - 1] : 0)));

    const above = [];
    for (let i = zero; i < tiers.length - 1; i++) above.push(Number(tiers[i].max) + 0.5);
    const below = [];
    for (let i = zero; i > 0; i--) below.push(0.5 - Number(tiers[i].min));

    const up = rising(above);
    const down = rising(below);
    const side = (edges, other) => ({ edges, end: (edges[edges.length - 1] ?? 0) + (widest(edges) || widest(other) || _loreRefBoard_FACTION_OPEN_TIER) });
    return { up: side(up, down), down: side(down, up) };
}

function loreRefBoard_factionStandingReach(scale, rating) {
    const n = Number(rating) || 0;
    const side = n < 0 ? scale.down : scale.up;
    return Math.sign(n) * Math.min(Math.abs(n), side.end) / side.end;
}

function _loreRefBoard_factionSpot(radius, deg) {
    return { x: radius * Math.cos(_loreRefBoard_rad(deg - 90)), y: radius * Math.sin(_loreRefBoard_rad(deg - 90)) };
}

function loreRefBoard_factionArc(radius, fromDeg, toDeg) {
    const a = _loreRefBoard_factionSpot(radius, fromDeg);
    const b = _loreRefBoard_factionSpot(radius, toDeg);
    const sweep = toDeg > fromDeg ? 1 : 0;
    const large = Math.abs(toDeg - fromDeg) > 180 ? 1 : 0;
    const r = _loreRefBoard_round(radius);
    return `M${_loreRefBoard_round(a.x)} ${_loreRefBoard_round(a.y)} A${r} ${r} 0 ${large} ${sweep} ${_loreRefBoard_round(b.x)} ${_loreRefBoard_round(b.y)}`;
}

function loreRefBoard_factionStandingMarks(r, plateWidth, tiers, rating) {
    if (r < loreRefBoard_FACTION_TINY_RADIUS) return null;

    const radius = r - _loreRefBoard_FACTION_BAR_INSET;
    const clear = Math.asin(Math.min(1, (plateWidth / 2 + 12) / radius)) * 180 / Math.PI;
    const start = Math.min(clear, _loreRefBoard_FACTION_BAR_START_MAX);
    const reach = Math.max(start + 30, _loreRefBoard_FACTION_BAR_REACH);
    const scale = loreRefBoard_factionStandingScale(tiers);
    const at = loreRefBoard_factionStandingReach(scale, rating);
    const angle = (part) => 180 - Math.sign(part) * (start + Math.abs(part) * (reach - start));

    const tracks = [];
    const ticks = [];
    for (const [side, sign] of [[scale.up, 1], [scale.down, -1]]) {
        if (!side.edges.length && Math.sign(at) !== sign) continue;
        tracks.push(loreRefBoard_factionArc(radius, 180 - sign * start, 180 - sign * reach));
        for (const edge of side.edges) {
            const inner = _loreRefBoard_factionSpot(radius - 4, angle(sign * edge / side.end));
            const outer = _loreRefBoard_factionSpot(radius + 4, angle(sign * edge / side.end));
            ticks.push({ x1: inner.x, y1: inner.y, x2: outer.x, y2: outer.y });
        }
    }

    if (!at) return { tracks, ticks, fill: null, end: null };
    const tip = angle(at);
    return {
        tracks,
        ticks,
        fill: loreRefBoard_factionArc(radius, 180 - Math.sign(at) * start, tip),
        end: { ..._loreRefBoard_factionSpot(radius, tip), turn: tip + 45 },
    };
}

function loreRefBoard_factionNameSize(r) {
    return _loreRefBoard_clamp(r * 0.155, _loreRefBoard_FACTION_NAME_MIN, 19);
}

function _loreRefBoard_factionNameRadius(r, size) {
    return r - size / 2 - _loreRefBoard_FACTION_NAME_INSET;
}

function loreRefBoard_factionRimName(r, em) {
    const room = (size) => _loreRefBoard_factionNameRadius(r, size) * _loreRefBoard_rad(_loreRefBoard_FACTION_NAME_SWEEP);
    let size = loreRefBoard_factionNameSize(r);
    while (size > _loreRefBoard_FACTION_NAME_MIN && em * size > room(size)) size -= 0.5;

    const radius = _loreRefBoard_factionNameRadius(r, size);
    const squeeze = em * size > room(size) ? radius * _loreRefBoard_rad(_loreRefBoard_FACTION_NAME_SWEEP - 2) : 0;
    return { size, radius, squeeze, path: loreRefBoard_factionArc(radius, -_loreRefBoard_FACTION_NAME_SWEEP / 2, _loreRefBoard_FACTION_NAME_SWEEP / 2) };
}

function loreRefBoard_factionRimNameRoom(r) {
    const size = _loreRefBoard_FACTION_NAME_MIN;
    return _loreRefBoard_factionNameRadius(r, size) * _loreRefBoard_rad(_loreRefBoard_FACTION_NAME_SWEEP - 2) / _loreRefBoard_FACTION_NAME_SQUEEZE / size;
}

function _loreRefBoard_factionMemberRows(r, cell) {
    const top = loreRefBoard_factionNameSize(r) + _loreRefBoard_FACTION_NAME_INSET + 6;
    const bottom = r * 2 - 26;
    const count = Math.floor((bottom - top) / cell);
    const first = top + (bottom - top - count * cell) / 2;
    const rows = [];
    for (let i = 0; i < count; i++) {
        const y = first + i * cell;
        const far = Math.abs(y - r) > Math.abs(y + cell - r) ? y : y + cell;
        const chordSq = r * r - (far - r) ** 2;
        const cols = chordSq > 0 ? Math.floor((2 * Math.sqrt(chordSq) - 20) / cell) : 0;
        if (cols > 0) rows.push({ y, cols });
    }
    return rows;
}

function _loreRefBoard_factionRowsFor(rows, items) {
    for (let n = 1; n <= rows.length; n++) {
        const middle = (rows.length - n) / 2;
        const starts = Array.from({ length: rows.length - n + 1 }, (_, i) => i).sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle));
        for (const from of starts) {
            const pick = rows.slice(from, from + n);
            if (pick.reduce((sum, row) => sum + row.cols, 0) >= items) return pick;
        }
    }
    return rows;
}

function loreRefBoard_factionMemberPlaces(r, count) {
    const cell = r < 75 ? 34 : r < 95 ? 38 : 42;
    const size = cell - 6;
    const fit = (capacity) => {
        const shown = count <= capacity ? count : capacity - 1;
        return { shown, hidden: count - shown };
    };

    const rows = r < loreRefBoard_FACTION_FLAT_RADIUS ? [] : _loreRefBoard_factionMemberRows(r, cell);
    if (!rows.length) {
        const edge = r * Math.SQRT1_2;
        const places = count ? [{ x: r - edge - size / 2, y: r + edge - size / 2 + 3 }] : [];
        return { size, places, ...fit(1) };
    }

    const { shown, hidden } = fit(rows.reduce((sum, row) => sum + row.cols, 0));
    const items = shown + (hidden ? 1 : 0);
    if (!items) return { size, places: [], shown, hidden };
    const use = _loreRefBoard_factionRowsFor(rows, items);
    const shift = (rows[0].y + rows[rows.length - 1].y - use[0].y - use[use.length - 1].y) / 2;

    const places = [];
    for (const row of use) {
        const n = Math.min(row.cols, items - places.length);
        const width = n * cell - 6;
        for (let k = 0; k < n; k++) places.push({ x: r - width / 2 + k * cell, y: row.y + shift + 3 });
    }
    return { size, places, shown, hidden };
}

function _loreRefBoard_factionEdgePoint(c, towardX, towardY) {
    const dx = towardX - c.x;
    const dy = towardY - c.y;
    const len = Math.hypot(dx, dy) || 1;
    const out = c.r + _loreRefBoard_FACTION_LINE_GAP;
    return { x: c.x + dx / len * out, y: c.y + dy / len * out };
}

function _loreRefBoard_factionBoxOnCircle(c, x, y, w, h) {
    const nx = _loreRefBoard_clamp(c.x, x - w / 2, x + w / 2);
    const ny = _loreRefBoard_clamp(c.y, y - h / 2, y + h / 2);
    return Math.hypot(c.x - nx, c.y - ny) < c.r + 3;
}

function _loreRefBoard_factionNamePlacer(circles) {
    const taken = circles.map((c) => ({ x: c.x, y: c.y + c.r, ..._loreRefBoard_FACTION_PLATE_ROOM }));
    const blocked = (pt, w, h) => taken.some((t) => Math.abs(t.x - pt.x) < (t.w + w) / 2 + 5 && Math.abs(t.y - pt.y) < (t.h + h) / 2 + 4)
        || circles.some((c) => _loreRefBoard_factionBoxOnCircle(c, pt.x, pt.y, w, h));
    const keep = (pt, w, h) => {
        taken.push({ x: pt.x, y: pt.y, w, h });
        return pt;
    };

    const along = (a, b, w, h, start) => {
        const at = (t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
        const tries = [0, -0.1, 0.1, -0.18, 0.18, -0.26, 0.26, -0.33, 0.33].map((d) => _loreRefBoard_clamp(start + d, 0.14, 0.86));
        const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const nx = -(b.y - a.y) / len;
        const ny = (b.x - a.x) / len;
        const spots = [0, h + 4, -h - 4, h * 2 + 6, -h * 2 - 6].flatMap((off) => tries.map((t) => ({ x: at(t).x + nx * off, y: at(t).y + ny * off })));
        const free = spots.find((pt) => !blocked(pt, w, h));
        return free ? keep(free, w, h) : null;
    };

    const beside = (a, b, w, h) => {
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const nx = -(b.y - a.y) / len;
        const ny = (b.x - a.x) / len;
        const off = 9 + (Math.abs(nx) * w + Math.abs(ny) * h) / 2;
        const side = w / 2 + 14;
        const out = [2, 3.5, 5, 6.5, 8].flatMap((k) => [[nx * off * k, ny * off * k], [-nx * off * k, -ny * off * k]]);
        const spots = [[nx * off, ny * off], [-nx * off, -ny * off], [side, 0], [-side, 0], [0, -18], [0, 18], [side, -18], [-side, -18], [side, 18], [-side, 18], ...out]
            .map(([dx, dy]) => ({ x: mid.x + dx, y: mid.y + dy }));
        return keep(spots.find((pt) => !blocked(pt, w, h)) ?? spots[0], w, h);
    };

    return { along, beside };
}

function loreRefBoard_factionLineLayout(circles, lines) {
    const place = _loreRefBoard_factionNamePlacer([...circles.values()]);
    return lines.map((line) => {
        const from = circles.get(line.fromId);
        const to = circles.get(line.toId);
        if (!from || !to) return null;

        let a = _loreRefBoard_factionEdgePoint(from, to.x, to.y);
        let b = _loreRefBoard_factionEdgePoint(to, from.x, from.y);
        if (line.total > 1) {
            const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
            const off = (line.index - (line.total - 1) / 2) * _loreRefBoard_FACTION_LINE_SPACING;
            const nx = -(b.y - a.y) / len * off;
            const ny = (b.x - a.x) / len * off;
            a = { x: a.x + nx, y: a.y + ny };
            b = { x: b.x + nx, y: b.y + ny };
        }

        const short = Math.hypot(b.x - a.x, b.y - a.y) < 46;
        const start = 0.5 + (line.index - (line.total - 1) / 2) * 0.2;
        const name = (short ? null : place.along(a, b, line.w, line.h, start)) ?? place.beside(a, b, line.w, line.h);
        return { x1: a.x, y1: a.y, x2: b.x, y2: b.y, lx: name.x, ly: name.y };
    });
}

export {
    loreRefBoard_FACTION_FLAT_RADIUS, loreRefBoard_FACTION_SMALL_RADIUS, loreRefBoard_FACTION_TINY_RADIUS, loreRefBoard_factionArc, loreRefBoard_factionLineLayout,
    loreRefBoard_factionMemberPlaces, loreRefBoard_factionNameSize, loreRefBoard_factionRimName, loreRefBoard_factionRimNameRoom, loreRefBoard_factionStandingMarks,
    loreRefBoard_factionStandingReach, loreRefBoard_factionStandingScale, loreRefBoard_factionTierColor, loreRefBoard_factionTierIndex
};
