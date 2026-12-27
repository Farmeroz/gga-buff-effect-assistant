import { withActor } from "./uses.mjs";
import { currentPools } from "./maximum.mjs";
import { castingAPI } from "./casting.mjs";
import { ID, viewOf, stateOf, clock, refresh, report } from "./adapter.mjs";
import {
  effective,
  retained,
  manage,
  summary,
  timing,
  standard,
  active,
} from "./lifecycle.mjs";
import { badge } from "./markers.mjs";
import { promptCheck, entries } from "./checks.mjs";
const esc = (x) =>
  String(x ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
// Only read applied documents. Region, item and system effects keep their own lifecycle.
function externalEffects(actor, gm) {
  const seen = new Set();
  const result = [];
  for (const e of actor.appliedEffects ?? []) {
    if (
      !e ||
      e.disabled ||
      e.isSuppressed ||
      e.active === false ||
      e.flags?.[ID]?.visual ||
      (!gm && (e.visible === false || e.hidden || e.showIcon === 0))
    )
      continue;
    const key = e.uuid || e;
    if (seen.has(key)) continue;
    seen.add(key);
    const origin = String(e.origin || "");
    const source = /(^|\.)Region(\.|$)/.test(origin)
      ? "Region"
      : e.parent?.documentName === "Item" || /(^|\.)Item(\.|$)/.test(origin)
        ? "Item"
        : "Foundry";
    result.push({ name: e.name || "Unnamed effect", source });
  }
  return result;
}
export function roster(g, only) {
  const rows = new Map();
  function add(a, label) {
    if (!a || (only && a.uuid !== only) || (!g.user.isGM && !a.isOwner)) return;
    const external = externalEffects(a, g.user.isGM);
    if (external.length || viewOf(a).effects?.length)
      rows.set(a.uuid, { actor: a, label, external });
  }
  for (const a of g.actors) add(a, a.name);
  for (const scene of g.scenes || []) {
    if (!g.user.isGM && scene.id !== globalThis.canvas?.scene?.id) continue;
    for (const t of scene.tokens || [])
      if (!t.actorLink && (g.user.isGM || !t.hidden))
        add(t.actor, t.name + " · " + scene.name);
  }
  return [...rows.values()].sort((a, b) => a.label.localeCompare(b.label));
}
export function effectRows(rows, c, gm, query = "") {
  const items = [];
  for (const { actor, label } of rows) {
    const list = viewOf(actor).effects || [],
      live = effective(list, c, actor);
    for (const e of list) {
      if (!retained(e, c) || (!gm && !live.includes(e))) continue;
      const text = [label, e.name, e.source, summary(e)].join(" ");
      if (!text.toLowerCase().includes(query.trim().toLowerCase())) continue;
      const status = report(actor)?.outOfRange
        ? "Outside ST range"
        : e.paused
          ? "Suspended"
          : !active(e, c, actor)
            ? "Waiting"
            : !live.includes(e)
              ? "Suppressed"
              : "Active";
      items.push({ actor, label, e, status });
    }
  }
  return items;
}
export function listing(rows, c, gm, query = "") {
  const items = effectRows(rows, c, gm, query);
  const html = items
    .map(({ actor, label, e, status }, i) => {
      const pools = currentPools(actor, e);
      const issue =
        gm && items[i - 1]?.actor !== actor
          ? report(actor)?.progressionError
          : null;
      const skipped =
        gm && items[i - 1]?.actor !== actor ? report(actor)?.unassigned : null;
      const checks =
        items[i - 1]?.actor === actor
          ? ""
          : (gm ? ["Reaction", "Resistance"] : ["Resistance"])
              .filter((k) => entries(actor, k, c).length)
              .map(
                (k) =>
                  `<button type="button" data-row="${i}" data-check="${k}">Roll ${k.toLowerCase()}</button>`,
              )
              .join("");
      const btn = (action, title) =>
        `<button type="button" data-row="${i}" data-op="${action}">${title}</button>`;
      const actions =
        gm && e.cast
          ? btn("cast", "Open in Casting Assistant")
          : gm
            ? `<div class="be-actions">${e.until === "uses" && status === "Active" ? btn("spend", "Use 1") : ""}${standard(e) ? btn("extend", e.until === "round" ? "+1 round" : "+1 min") : ""}${e.paused ? btn("resume", "Resume") : btn("pause", "Suspend")}${btn("remove", "End")}</div>`
            : "";
      return `<section>${skipped?.length ? "<small>ST damage unchanged for " + esc(skipped.join(", ")) + ". Open the wand, choose Review attacks and save a basis for each.</small>" : ""}${issue ? "<small>" + esc(issue) + " Check Review attacks.</small>" : ""}<div class="be-line">${badge(e)}<strong>${esc(label)} · ${esc(e.name)}</strong></div><div>${esc(summary(e))} · ${esc(status)}</div><small>${esc(timing(e, c))}${e.source ? " · " + esc(e.source) : ""}</small>${pools ? "<div>" + esc(pools) + "</div>" : ""}${checks ? '<div class="be-actions">' + checks + "</div>" : ""}${actions}</section>`;
    })
    .join("");
  const term = query.trim().toLowerCase();
  const other = rows
    .flatMap(({ label, external }) =>
      (external || [])
        .filter(({ name, source }) =>
          [label, name, source].join(" ").toLowerCase().includes(term),
        )
        .map(
          ({ name, source }) =>
            `<section><strong>${esc(label)} &ndash; ${esc(name)}</strong> <small>${esc(source)}</small></section>`,
        ),
    )
    .join("");
  // Keep the action indices confined to effects managed by this module.
  const combined = other
    ? (html ? "<h3>Buff Assistant</h3>" + html : "") +
      '<div class="be-external"><h3>Other active effects (read-only)</h3><small>Managed by Foundry, GGA or another module.</small>' +
      other +
      "</div>"
    : html;
  return { items, html: combined || "<p>No matching effects.</p>" };
}
export async function operate(row, action, validate) {
  return withActor(row.actor, () => applyOperation(row, action, validate));
}
async function applyOperation(row, action, validate) {
  if (!game.user.isGM) throw Error("GM only.");
  if (row.e.cast)
    return castingAPI().activeEffects(row.e.cast.caster, row.e.cast.id);
  const { actor, e } = row,
    c = clock(),
    state = stateOf(actor);
  const match = state.effects?.find((x) => x.id === e.id);
  if (!match || JSON.stringify(match) !== JSON.stringify(e))
    throw Error("Effect changed. Check the current list.");
  if (
    action === "spend" &&
    (report(actor)?.outOfRange ||
      !effective(viewOf(actor).effects || [], c, actor).some(
        (x) => x.id === e.id,
      ))
  )
    throw Error("This effect is not active.");
  const next = manage(e, action, c);
  const updated = {
    ...state,
    effects: state.effects.flatMap((x) =>
      x === match ? (next ? [next] : []) : [x],
    ),
  };
  if (action === "resume") validate(actor, updated, c);
  await actor.setFlag(ID, "state", updated);
  refresh(actor);
}
let showing = false;
export async function manager(validate, only, label) {
  if (showing)
    return ui.notifications.info("Close the current effects manager first.");
  showing = true;
  let timer;
  try {
    const gm = game.user.isGM;
    const content = document.createElement("div");
    content.innerHTML =
      '<div class="be-panel"><input type="search" aria-label="Filter effects" placeholder="Search actors, effects or sources"><div class="be-list"></div></div>';
    await foundry.applications.api.DialogV2.wait({
      window: {
        title: only
          ? "Effects - " + esc(label)
          : gm
            ? "Active Effects Manager"
            : "My effects",
      },
      position: { width: 510 },
      content,
      modal: false,
      rejectClose: false,
      buttons: [{ action: "close", label: "Close" }],
      render: (_, dialog) => {
        if (timer) return;
        const root = dialog.element.querySelector(".be-panel"),
          filter = root.querySelector("input"),
          box = root.querySelector(".be-list");
        let current,
          last = "",
          working = false;
        function draw() {
          if (working) return;
          const view = listing(roster(game, only), clock(), gm, filter.value);
          if (view.html !== last) {
            last = view.html;
            box.innerHTML = last;
          }
          current = view.items;
        }
        filter.oninput = draw;
        box.onclick = async (event) => {
          const b = event.target.closest("button[data-op],button[data-check]");
          if (!b || working || (!gm && !b.dataset.check)) return;
          working = true;
          try {
            if (b.dataset.check)
              return await promptCheck(
                current[Number(b.dataset.row)].actor,
                b.dataset.check,
              );
            await operate(
              current[Number(b.dataset.row)],
              b.dataset.op,
              validate,
            );
          } catch (error) {
            ui.notifications.warn(esc(error.message));
          } finally {
            working = false;
            last = "";
            draw();
          }
        };
        draw();
        timer = setInterval(draw, 1000);
      },
    });
  } finally {
    clearInterval(timer);
    showing = false;
  }
}
