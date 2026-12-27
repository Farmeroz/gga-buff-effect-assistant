import test from "node:test";
import assert from "node:assert/strict";
import { fixture, c, effect } from "./damage-fixture.mjs";
import { derive, restore } from "../adapter.mjs";
import { suggestions } from "../source.mjs";
globalThis.Hooks = { on() {}, once() {} };
const { updated, panel } = await import("../main.mjs");

function axe(st, swing, thrust, damage, per) {
  const a = fixture();
  Object.assign(a.system, {
    attributes: { ST: { value: st, import: st } },
    swing,
    thrust,
    melee: { a: { name: "Axe", mode: "Swung", damage } },
    ranged: {},
  });
  a._source.system = structuredClone(a.system);
  const f = new FormData();
  f.set("b0-0", "sw");
  if (per != null) f.set("p0-0", String(per));
  a.state = updated(a.state, a.system, f, 0, null, c, a);
  return a;
}
for (const [change, per, expected] of [
  [4, 2, "2d+8 cut"],
  [8, 2, "3d+10 cut"],
  [-1, 2, "1d+5 cut"],
  [4, 0, "2d+6 cut"],
  [4, null, "2d+6 cut"],
  [4, 1, "2d+7 cut"],
])
  test(
    "ST change " +
      change +
      " and reviewed per die " +
      per +
      " give " +
      expected,
    () => {
      const a = axe(12, "1d+2", "1d-1", "1d+6 cut", per);
      a.state.effects = [effect(change)];
      derive(a, c);
      assert.equal(a.system.melee.a.damage, expected);
      restore(a);
      assert.deepEqual(a.system, a._source.system);
    },
  );
test("Losing dice reverses the change, including after stacked effects expire", () => {
  const a = axe(16, "2d+2", "1d+1", "2d+8 cut", 2);
  a.state.effects = [effect(-4)];
  derive(a, c);
  assert.equal(a.system.melee.a.damage, "1d+6 cut");
  restore(a);
  a.state.effects.push({ ...effect(4), id: "second", name: "Counter" });
  derive(a, c);
  assert.equal(a.system.melee.a.damage, "2d+8 cut");
  restore(a);
  derive(a, { ...c, world: 500 });
  assert.equal(a.system.melee.a.damage, "2d+8 cut");
  assert.match(panel([a], c), /Only dice gained or lost/);
});
test("GCS Weapon Master skill conditions cannot set a rate on an imported axe", () => {
  const a = axe(12, "1d+2", "1d-1", "1d+6 cut", 0);
  const w = {
    id: "w1",
    usage: "Swung",
    defaults: [{ type: "skill", name: "Axe" }],
    calc: { level: 16, damage: "1d+6 cut" },
    damage: { st: "sw", base: "2" },
  };
  const source = {
    skills: [{ name: "Axe", calc: { level: 16, rsl: "DX+3" } }],
    equipment: [{ name: "Axe", weapons: [w] }],
    traits: [
      {
        name: "Weapon Master (Axe)",
        features: [
          {
            type: "weapon_bonus",
            per_die: true,
            amount: 2,
            selection_type: "weapons_with_required_skill",
            name: { compare: "is", qualifier: "Axe" },
          },
        ],
      },
    ],
  };
  assert.deepEqual(suggestions(a.system, source), [
    { index: 0, basis: "sw", per: 0 },
  ]);
});
