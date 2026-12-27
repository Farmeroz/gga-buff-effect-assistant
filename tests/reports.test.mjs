import test from "node:test";
import assert from "node:assert/strict";
import { fixture, c } from "./damage-fixture.mjs";
import { derive, restore } from "../adapter.mjs";
import { listing, roster } from "../manager.mjs";
globalThis.Hooks = { on() {}, once() {} };
const { panel, updated } = await import("../main.mjs");
function world(gm = true) {
  const a = fixture();
  a.state.effects = [];
  a.isOwner = true;
  a.uuid = "Actor.x";
  a.appliedEffects = [
    Object.freeze({
      name: "Bad Footing",
      uuid: "ActiveEffect.x",
      origin: "Scene.s.Region.r.RegionBehavior.b",
    }),
  ];
  const g = { actors: [a], user: { isGM: gm }, scenes: [] };
  return {
    a,
    g,
    show: (term = "", only) => listing(roster(g, only), c, gm, term),
  };
}
test("Region-only actor appears without any manager actions and disappears on exit", () => {
  const { show, a } = world();
  const view = show("region");
  assert.match(view.html, /Other active effects \(read-only\)/);
  assert.match(view.html, /Bad Footing/);
  assert.doesNotMatch(view.html, /button|data-op|data-check|RegionBehavior/);
  assert.equal(view.items.length, 0);
  assert.match(show("FOOT").html, /Bad Footing/);
  assert.doesNotMatch(show("", "Actor.other").html, /Bad Footing/);
  a.appliedEffects = [];
  assert.match(show().html, /No matching effects/);
});
test("Read-only rows never shift action targets or duplicate visual markers", () => {
  const { a, show } = world();
  a.state.effects = fixture().state.effects;
  a.appliedEffects.push(
    { ...a.appliedEffects[0] },
    { name: "<Shield>", parent: { documentName: "Item" } },
    {
      name: "Marker",
      flags: { "gga-buff-effect-assistant": { visual: true } },
    },
    { name: "Disabled", disabled: true },
    { name: "Suppressed", isSuppressed: true },
    { name: "Inactive", active: false },
  );
  const { html, items } = show();
  assert.equal(items.length, 1);
  assert.equal(items[0].actor, a);
  assert.equal(html.match(/Bad Footing/g).length, 1);
  assert.match(html, /data-row="0" data-op="remove"/);
  assert.doesNotMatch(html, /Marker|Disabled|Suppressed|Inactive|<Shield>/);
  assert.match(show("item").html, /&lt;Shield&gt;/);
  assert.equal(show("footing").items.length, 0);
});
test("Owned actors only, hidden effects excluded and unlinked tokens stay separate", () => {
  const { a, g, show } = world(false);
  a.appliedEffects.push(
    { name: "Secret", visible: false },
    { name: "Hidden", hidden: true },
    { name: "Maneuver", showIcon: 0 },
  );
  g.actors.push({ ...a, isOwner: false, uuid: "Actor.y", name: "Private" });
  assert.match(show().html, /Bad Footing/);
  assert.doesNotMatch(show().html, /Secret|Hidden|Maneuver|Private|data-op/);
  const gm = world();
  gm.g.scenes = [
    {
      name: "Cave",
      tokens: [
        { actorLink: true, actor: gm.a },
        {
          actorLink: false,
          name: "Guard",
          actor: { ...gm.a, uuid: "Scene.s.Token.t.Actor.x" },
        },
      ],
    },
  ];
  assert.equal(gm.show().html.match(/Bad Footing/g).length, 2);
  assert.match(gm.show("Guard").html, /Cave/);
});
function axe() {
  const a = fixture();
  Object.assign(a.system, {
    attributes: { ST: { value: 12, import: 12 } },
    thrust: "1d-1",
    swing: "1d+2",
    melee: { a: { name: "Axe", mode: "Swung", damage: "1d+4 cut", st: "11" } },
    ranged: {},
  });
  a._source.system = structuredClone(a.system);
  a.state.rules = [];
  return a;
}
const hit = actor => actor.system.melee.a.damage;
function save(a, basis) {
  const f = new FormData();
  f.set("b0-0", basis);
  a.state = updated(a.state, a._source.system, f, 0, null, c, a);
}
test("#2 axe damage follows the saved choice on ST 12 to 16 and back", () => {
  const a = axe();
  derive(a, c);
  assert.equal(a.system.swing, "2d+2");
  assert.equal(hit(a), "1d+4 cut");
  restore(a);
  save(a, "sw");
  derive(a, c);
  assert.equal(a.system.melee.a.damage, "2d+4 cut");
  assert.equal(hit(a), "2d+4 cut");
  restore(a);
  assert.equal(hit(a), "1d+4 cut");
  save(a, "fixed");
  derive(a, c);
  assert.equal(hit(a), "1d+4 cut");
});
test("#2 unresolved attack remains visible to GM until reviewed, without guessing", () => {
  const a = axe(),
    rows = [{ actor: a, label: "Hero" }];
  derive(a, c);
  assert.match(panel([a], c), /Review attacks.*1 unassigned/);
  assert.match(panel([a], c), /If ST-based, choose Swing/i);
  assert.match(listing(rows, c, true).html, /Axe Swung/);
  assert.doesNotMatch(listing(rows, c, false).html, /Axe Swung/);
  restore(a);
  save(a, "sw");
  derive(a, c);
  assert.doesNotMatch(listing(rows, c, true).html, /Axe Swung/);
  assert.doesNotMatch(panel([a], c), /choose Swing/i);
});
