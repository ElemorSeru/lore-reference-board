import { loreRefBoard_htmlSecretImpl, loreRefBoard_tableResultText, loreRefBoard_textEditorImpl } from "./compat.js";
import { loreRefBoard_escapeHtml, loreRefBoard_keepScroll, loreRefBoard_textBody } from "./utils.js";

let loreRefBoard_viewerServed = null;

// 14.361 sends core's PDF viewer page as plain text
async function loreRefBoard_pdfViewerServed() {
    if (loreRefBoard_viewerServed === null) {
        try {
            const res = await fetch("scripts/pdfjs/web/viewer.html", { method: "HEAD" });
            loreRefBoard_viewerServed = res.ok && /^text\/html/i.test(res.headers.get("content-type") ?? "");
        } catch (err) {
            return false;
        }
    }
    return loreRefBoard_viewerServed;
}

function loreRefBoard_getJournalPages(entry) {
    return entry.pages.contents.slice().sort((a, b) => a.sort - b.sort);
}

async function loreRefBoard_enrichJournalPage(page, entry) {
    if (!page) {
        return `<p style="color:#888;font-style:italic;padding:8px 0">${game.i18n.localize("lore-reference-board.JournalHelpers.NoPages")}</p>`;
    }

    if (page.type === "image") {
        const src = page.src ?? "";
        const caption = page.image?.caption ?? "";
        if (!src) return `<p style="color:#888;font-style:italic;padding:8px 0">${game.i18n.localize("lore-reference-board.JournalHelpers.NoImageSource")}</p>`;
        return `<div class="lrt-doc-image-page">
            <img class="lrt-doc-page-img" src="${loreRefBoard_escapeHtml(src)}" alt="${loreRefBoard_escapeHtml(page.name ?? "")}" />
            ${caption ? `<p class="lrt-doc-page-caption">${loreRefBoard_escapeHtml(caption)}</p>` : ""}
        </div>`;
    }

    // PDF pages in iframe
    if (page.type === "pdf") {
        const src = page.src ?? "";
        if (!src) return `<p style="color:#888;font-style:italic;padding:8px 0">${game.i18n.localize("lore-reference-board.JournalHelpers.NoPdfSource")}</p>`;
        // the desktop app has no native PDF plugin
        const file = /^[a-z][a-z0-9+.-]*:/i.test(src) ? src : foundry.utils.getRoute(src);
        const frame = await loreRefBoard_pdfViewerServed() ? `scripts/pdfjs/web/viewer.html?${new URLSearchParams({ file })}` : src;
        return `<iframe src="${loreRefBoard_escapeHtml(frame)}"
            style="width:100%;height:100%;min-height:400px;border:none;display:block"></iframe>`;
    }

    // Video pages in iframe
    if (page.type === "video") {
        const vsrc = page.src ?? page.video?.url ?? "";
        if (!vsrc) return `<p style="color:#888;font-style:italic;padding:8px 0">${game.i18n.localize("lore-reference-board.JournalHelpers.NoVideoSource")}</p>`;
        const isExternal = /^https?:\/\//i.test(vsrc);
        if (isExternal) {
            return `<iframe src="${loreRefBoard_escapeHtml(vsrc)}" allowfullscreen
                style="width:100%;height:100%;min-height:300px;border:none;display:block"></iframe>`;
        }
        return `<video controls style="width:100%;max-height:400px;display:block;background:#000">
            <source src="${loreRefBoard_escapeHtml(vsrc)}">
        </video>`;
    }

    // System types (spells, rule, class, etc.)
    if (page.type !== "text") {
        const iconMap = { map: "fa-map" };
        const icon = iconMap[page.type] ?? "fa-file";
        const TE = loreRefBoard_textEditorImpl();
        const uuidLink = `@UUID[${page.uuid}]{${loreRefBoard_escapeHtml(page.name ?? game.i18n.localize("lore-reference-board.JournalHelpers.OpenInJournal"))}}`;
        let linkHtml = "";
        try { linkHtml = await TE.enrichHTML(uuidLink, { relativeTo: entry, rollData: {} }); }
        catch { linkHtml = `<em style="font-size:11px">${game.i18n.localize("lore-reference-board.JournalHelpers.OpenFullJournal")}</em>`; }
        return `<div style="text-align:center;padding:24px 12px;color:#888">
            <i class="fas ${icon}" style="font-size:2em;display:block;margin-bottom:10px;color:#555"></i>
            <span style="font-style:italic">This page is type <strong>${loreRefBoard_escapeHtml(page.type)}</strong>.</span><br>
            <span style="font-size:11px;display:block;margin-top:8px">${linkHtml}</span>
        </div>`;
    }
    const raw = page.text?.content ?? "";
    if (!raw.trim()) {
        return `<p style="color:#888;font-style:italic;padding:8px 0">${game.i18n.localize("lore-reference-board.JournalHelpers.NoContent")}</p>`;
    }
    try {
        const TE = loreRefBoard_textEditorImpl();
        return await TE.enrichHTML(raw, { relativeTo: entry, rollData: {}, secrets: page.isOwner });
    } catch {
        return raw;
    }
}

// v13+ adds the secret reveal button automatically
function loreRefBoard_bindSecrets(contentEl, page, entry) {
    if (!contentEl?.parentElement) return;
    const Secret = loreRefBoard_htmlSecretImpl();
    const canSave = !!Secret && page?.type === "text" && page.isOwner && !page.compendium?.locked;
    contentEl.dataset.lrbPage = page?.uuid ?? "";
    contentEl.dataset.lrbSecrets = canSave ? foundry.utils.randomID() : "off";
    if (!canSave) return;
    new Secret({
        parentSelector: `[data-lrb-secrets="${contentEl.dataset.lrbSecrets}"]`,
        callbacks: {
            content: () => page.text?.content ?? "",
            update: async (_secret, modified) => {
                await page.update({ "text.content": modified });
                if (contentEl.dataset.lrbPage === page.uuid) await loreRefBoard_showJournalPage(contentEl, page, entry);
            }
        }
    }).bind(contentEl.parentElement);
}

async function loreRefBoard_showJournalPage(contentEl, page, entry) {
    contentEl.dataset.lrbPage = page?.uuid ?? "";
    const html = await loreRefBoard_enrichJournalPage(page, entry);
    if (contentEl.dataset.lrbPage !== (page?.uuid ?? "")) return;
    contentEl.innerHTML = html;
    loreRefBoard_bindSecrets(contentEl, page, entry);
}

function loreRefBoard_refreshJournalPage(contentEl, page, changes) {
    if (!contentEl?.dataset.lrbPage) return false;
    if (Object.keys(changes ?? {}).some(key => !["_id", "_stats", "text"].includes(key))) return false;
    if (contentEl.dataset.lrbPage === page.uuid) loreRefBoard_showJournalPage(contentEl, page, page.parent);
    return true;
}

async function loreRefBoard_resolveJournalRef(ref) {
    if (!ref) return null;
    let entry = game.journal.get(ref) ?? null;
    if (!entry && String(ref).includes(".")) {
        try { entry = await fromUuid(ref); } catch { entry = null; }
    }
    if (!entry) {
        try { entry = await fromUuid(`JournalEntry.${ref}`); } catch { entry = null; }
    }
    return entry?.documentName === "JournalEntryPage" ? entry.parent : entry;
}

// place keeps the page and scroll position across redraws
async function loreRefBoard_wirePageNav(contentEl, journalId, place = {}) {
    if (!contentEl || !journalId) return;

    const entry = await loreRefBoard_resolveJournalRef(journalId);
    if (!entry) return;

    const pages = loreRefBoard_getJournalPages(entry);
    const keptIdx = Math.max(0, pages.findIndex(p => p.uuid === place.page));
    if (pages[keptIdx]?.uuid !== place.page) place.top = 0;
    place.page = pages[keptIdx]?.uuid;
    const top = place.top;
    loreRefBoard_bindSecrets(contentEl, pages[0], entry);
    if (pages.length <= 1) return loreRefBoard_keepScroll(contentEl, place);

    // Build nav bar
    const nav = document.createElement("div");
    nav.className = "lrb-page-nav";
    nav.innerHTML = `
        <button class="lrb-pg-prev" title="${game.i18n.localize("lore-reference-board.JournalHelpers.PrevPage")}" disabled>&#8249;</button>
        <select class="lrb-pg-select">
            ${pages.map((p, i) =>
                `<option value="${loreRefBoard_escapeHtml(p.id)}">${i + 1}. ${loreRefBoard_escapeHtml(p.name)}</option>`
            ).join("")}
        </select>
        <button class="lrb-pg-next" title="${game.i18n.localize("lore-reference-board.JournalHelpers.NextPage")}">&#8250;</button>
    `;
    contentEl.parentElement.insertBefore(nav, contentEl);

    const prevBtn = nav.querySelector(".lrb-pg-prev");
    const nextBtn = nav.querySelector(".lrb-pg-next");
    const selectEl = nav.querySelector(".lrb-pg-select");

    let currentIdx = 0;

    const loadPage = async (idx) => {
        currentIdx = idx;
        place.page = pages[idx].uuid;
        prevBtn.disabled = (idx === 0);
        nextBtn.disabled = (idx === pages.length - 1);
        selectEl.value = pages[idx].id;
        contentEl.innerHTML =
            `<p style='color:#888;font-style:italic;padding:8px'>${game.i18n.localize("lore-reference-board.Common.Loading")}</p>`;
        await loreRefBoard_showJournalPage(contentEl, pages[idx], entry);
    };

    selectEl.addEventListener("change", ev => {
        const idx = pages.findIndex(p => p.id === ev.target.value);
        if (idx !== -1) loadPage(idx);
    });
    prevBtn.addEventListener("click", () => {
        if (currentIdx > 0) loadPage(currentIdx - 1);
    });
    nextBtn.addEventListener("click", () => {
        if (currentIdx < pages.length - 1) loadPage(currentIdx + 1);
    });

    prevBtn.disabled = true;
    nextBtn.disabled = (pages.length <= 1);
    if (keptIdx) await loadPage(keptIdx);
    place.top = top;
    loreRefBoard_keepScroll(contentEl, place);
}

// keeps the links and rolls the enricher makes and the rest as one line of text
async function loreRefBoard_enrichedLine(html, relativeTo, secrets) {
    if (!html) return "";
    const enriched = await loreRefBoard_textEditorImpl().enrichHTML(String(html), { relativeTo, secrets, rollData: {} });
    const parts = [];
    const walk = node => {
        for (const child of node.childNodes) {
            if (child.nodeType === child.TEXT_NODE) parts.push(loreRefBoard_escapeHtml(child.nodeValue));
            else if (child.nodeName === "A") parts.push(child.outerHTML);
            else walk(child);
        }
    };
    walk(loreRefBoard_textBody(enriched));
    return parts.join("").replace(/\s+/g, " ").trim();
}

// Render Rolltable/Results
async function _loreRefBoard_renderRollTableHtml(doc) {
    const results = doc.results?.contents ?? [];
    const sorted = results.slice().sort((a, b) => (a.range?.[0] ?? 0) - (b.range?.[0] ?? 0));
    const formula = (doc.formula ?? "").trim();
    const desc = await loreRefBoard_enrichedLine(doc.description, doc, doc.isOwner);

    if (!sorted.length) {
        return `<p class="lrt-rt-empty">${game.i18n.localize("lore-reference-board.JournalHelpers.NoResultsDefined")}</p>`;
    }

    const formulaHtml = formula
        ? `<div class="lrt-rt-formula"><i class="fas fa-dice-d20"></i> ${loreRefBoard_escapeHtml(formula)}</div>`
        : "";
    const descHtml = desc
        ? `<div class="lrt-rt-desc">${desc}</div>`
        : "";

    const rows = (await Promise.all(sorted.map(async r => {
        const rangeMin = r.range?.[0] ?? 0;
        const rangeMax = r.range?.[1] ?? 0;
        const rangeStr = rangeMin === rangeMax ? `${rangeMin}` : `${rangeMin}-${rangeMax}`;
        const imgHtml = r.img
            ? `<img class="lrt-rt-result-img" src="${loreRefBoard_escapeHtml(r.img)}" alt="" />`
            : "";
        const drawnClass = r.drawn ? " lrt-rt-row--drawn" : "";
        const resultHtml = await loreRefBoard_enrichedLine(loreRefBoard_tableResultText(r), r, doc.isOwner);
        return `<tr class="lrt-rt-row${drawnClass}">
            <td class="lrt-rt-range">${loreRefBoard_escapeHtml(rangeStr)}</td>
            <td class="lrt-rt-text"><span class="lrt-rt-text-inner">${imgHtml}<span>${resultHtml}</span></span></td>
        </tr>`;
    }))).join("");

    return `${formulaHtml}${descHtml}<table class="lrt-rt-table"><tbody>${rows}</tbody></table>`;
}

export { _loreRefBoard_renderRollTableHtml, loreRefBoard_bindSecrets, loreRefBoard_enrichedLine, loreRefBoard_enrichJournalPage, loreRefBoard_getJournalPages, loreRefBoard_refreshJournalPage, loreRefBoard_wirePageNav, loreRefBoard_resolveJournalRef };
