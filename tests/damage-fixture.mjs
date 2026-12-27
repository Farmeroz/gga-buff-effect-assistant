import { attacks, makeEffect } from "../engine.mjs";
const c = { rounds: { fight: 2 }, combat: "fight", real: 80, world: 40 };
const effect = (change = 4, stat = "ST", until = "world") =>
  makeEffect({ name: "Strength", stat, change, until, length: 2 }, c, "1");
function fixture() {
  const system = {
    attributes: { ST: { import: 10, value: 10 } },
    thrust: "1d-2",
    swing: "1d",
    melee: {
      a: { name: "Punch", damage: "1d-3 cr" },
      b: { name: "Sword", mode: "Cut", damage: "1d+1 cut", st: "10†" },
      c: { name: "Sword", mode: "Point", damage: "thr+1 imp" },
      d: { name: "Claw", damage: "1d-2(2) cut" },
    },
    ranged: {
      a: { name: "Bolt", damage: "1d+1 cut" },
      b: { name: "Mystery", damage: "1d cr" },
    },
  };
  const state = {
    effects: [effect()],
    rules: attacks(system).map((r, i) => ({
      key: r.key,
      basis: ["thr", "sw", "", "thr", "fixed", ""][i],
      suffix: r.parsed?.[2],
    })),
  };
  return {
    system,
    state,
    getFlag() {
      return this.state;
    },
    _source: { system: structuredClone(system) },
    name: "<actor>",
  };
}
export { c, effect, fixture };
