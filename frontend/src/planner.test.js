import {
  canCraft,
  craftingCapacity,
  DEFAULT_CONFIG,
  factoryFor,
  finishPlan,
  planProduction,
  productivityFor,
  recipeById,
} from "./planner.js";
import { RECIPES } from "./recipeCatalog.js";
import { BELTS, rateExceeds } from "./transport.js";
import { createLayout } from "./layout.js";

const plan = (patch) => planProduction({ ...DEFAULT_CONFIG, ...patch });
const rate = (items, name) => items.find((item) => item.name === name)?.rate;

test("sizes a circuit line from recipe times and expands cable demand", () => {
  const result = plan({});
  expect(result.issues).toEqual([]);
  expect(result.units.map((unit) => unit.recipe)).toEqual([
    "copper-cable",
    "electronic-circuit",
  ]);
  expect(rate(result.inputs, "copper-plate")).toBe(90);
  expect(rate(result.inputs, "iron-plate")).toBe(60);
  expect(result.units.map((unit) => unit.count)).toEqual([2, 4]);
});

test("catalog uses Space Age recipe categories and machine metadata", () => {
  expect(recipeById["copper-cable"].category).toBe("electronics");
  expect(recipeById["transport-belt"].category).toBe("pressing");
  expect(recipeById["iron-plate"].category).toBe("smelting");
  expect(recipeById["assembling-machine-3"].ingredients).toEqual([
    { name: "assembling-machine-2", amount: 2 },
    { name: "speed-module", amount: 4 },
  ]);
  expect(factoryFor(recipeById["copper-cable"], DEFAULT_CONFIG)).toBe(
    "assembling-machine-2",
  );
  expect(
    factoryFor(recipeById["copper-cable"], {
      ...DEFAULT_CONFIG,
      spaceAge: true,
      electronicsMachine: "electromagnetic-plant",
    }),
  ).toBe("electromagnetic-plant");
  expect(canCraft("electromagnetic-plant", recipeById["copper-cable"])).toBe(
    true,
  );
  expect(canCraft("electromagnetic-plant", recipeById["transport-belt"])).toBe(
    false,
  );
});

test("sizes EM plant production with recipe productivity and transfer limits", () => {
  const result = plan({
    spaceAge: true,
    electronicsMachine: "electromagnetic-plant",
    outputs: [{ recipe: "electronic-circuit", rate: 60 }],
  });
  const circuit = result.units.find((unit) => unit.recipe === "electronic-circuit");
  expect(circuit.factory).toBe("electromagnetic-plant");
  expect(circuit.crafts).toBeCloseTo(40);
  // The 45/min cable input hand-capacity is the limiting inserter bound.
  expect(craftingCapacity(recipeById["electronic-circuit"], circuit.factory)).toBe(15);
  expect(circuit.required).toBe(3);
  expect(circuit.count).toBe(3);
  expect(rate(result.transport, "copper-cable")).toBe(120);
  expect(rate(result.transport, "electronic-circuit")).toBe(60);
  expect(rate(result.inputs, "copper-plate")).toBe(40);
});

test("productivity applies only to recipes that allow it", () => {
  expect(productivityFor(recipeById["copper-cable"], "electromagnetic-plant")).toBe(0.5);
  expect(productivityFor(recipeById["medium-electric-pole"], "electromagnetic-plant")).toBe(0);
  const result = plan({
    spaceAge: true,
    electronicsMachine: "electromagnetic-plant",
    outputs: [{ recipe: "medium-electric-pole", rate: 60 }],
  });
  const pole = result.units.find((unit) => unit.recipe === "medium-electric-pole");
  expect(pole.factory).toBe("electromagnetic-plant");
  expect(pole.crafts).toBe(60);
});

test("layout mode defaults to standard and does not change production sizing", () => {
  const standard = plan({});
  const compact = plan({ layoutMode: "compact" });
  expect(standard.layoutMode).toBe("standard");
  expect(compact).toEqual({ ...standard, layoutMode: "compact" });
  expect(plan({ layoutMode: undefined }).layoutMode).toBe("standard");
  expect(() => plan({ layoutMode: "unknown" })).toThrow(
    /standard or compact layout/,
  );
});

test("merges shared intermediate demand and preserves requested surplus output", () => {
  const result = plan({
    outputs: [
      { recipe: "electronic-circuit", rate: 60 },
      { recipe: "copper-cable", rate: 120 },
    ],
  });
  expect(
    result.units.find((unit) => unit.recipe === "copper-cable").crafts,
  ).toBe(150);
  expect(rate(result.inputs, "copper-plate")).toBe(150);
  expect(rate(result.outputs, "copper-cable")).toBe(120);
});

test("supports supplying intermediates and starting with ore", () => {
  const supplied = plan({ externalItems: ["copper-cable"] });
  expect(supplied.units).toHaveLength(1);
  expect(rate(supplied.inputs, "copper-cable")).toBe(180);
  const ore = plan({ fromOre: true });
  expect(
    ore.units.filter((unit) => unit.factory === "electric-furnace"),
  ).toHaveLength(2);
  expect(rate(ore.inputs, "iron-ore")).toBe(60);
  expect(rate(ore.inputs, "copper-ore")).toBe(90);
});

test("output order does not affect shared producers when auto-expansion is disabled", () => {
  const outputs = [
    { recipe: "electronic-circuit", rate: 60 },
    { recipe: "copper-cable", rate: 60 },
  ];
  const a = plan({ intermediates: false, outputs });
  const b = plan({ intermediates: false, outputs: [...outputs].reverse() });
  expect(a.units.map((unit) => [unit.recipe, unit.crafts])).toEqual(
    b.units.map((unit) => [unit.recipe, unit.crafts]),
  );
  expect(rate(a.inputs, "copper-cable")).toBeUndefined();
  expect(rate(a.inputs, "copper-plate")).toBe(120);
});

test("only busy materials get extra belts, even when supply, intermediates and outputs share steps", () => {
  const result = plan({
    outputs: [{ recipe: "electronic-circuit", rate: 600 }, { recipe: "copper-cable", rate: 200 }],
  });
  expect(result.issues).toEqual([]);
  expect(result.sections).toBe(1);
  const traffic = Object.fromEntries(result.transport.map((t) => [t.name, t]));
  expect(traffic["iron-plate"].beltRates).toEqual([600]);
  expect(traffic["copper-plate"].beltRates).toHaveLength(2);
  expect(traffic["copper-cable"].beltRates).toHaveLength(3);
  expect(traffic["electronic-circuit"].beltRates).toEqual([600]);
  for (const entry of result.transport) {
    expect(entry.beltRates.reduce((a, b) => a + b)).toBeCloseTo(entry.rate);
    expect(Math.max(...entry.beltRates)).toBeLessThanOrEqual(900);
  }
});

test("blocks export for supply and machine constraints, and uses all of a full yellow cable belt", () => {
  for (const patch of [
    { inputLimits: { "iron-plate": 0 } },
    { maxMachines: 1 },
  ]) {
    const result = plan(patch);
    expect(result.issues.length).toBeGreaterThan(0);
    expect(() => createLayout(result)).toThrow();
  }
  const batched = plan({
    outputs: [{ recipe: "electronic-circuit", rate: 300 }],
  });
  expect(batched.issues).toEqual([]);
  expect(batched.sections).toBe(1);
  expect(batched.bottlenecks).toEqual([]);
  expect(batched.transport.find((entry) => entry.name === "copper-cable").beltRates).toEqual([900]);
  expect(createLayout(batched).sections).toBe(1);

  const single = plan({
    outputs: [{ recipe: "electronic-circuit", rate: 300 }],
    belt: "express-transport-belt",
  });
  expect(single.issues).toEqual([]);
  expect(single.sections).toBe(1);
});

test("40 cable/s fits on both sides of one green belt for 4 advanced circuits/s from ore", () => {
  const result = plan({
    spaceAge: true,
    outputs: [{ recipe: "advanced-circuit", rate: 4 }],
    rateUnit: "items/s",
    belt: "turbo-transport-belt",
    fromOre: true,
    layoutMode: "compact",
  });
  expect(result.issues).toEqual([]);
  expect(result.sections).toBe(1);
  expect(result.bottlenecks).toEqual([]);
  expect(result.machineCount).toBe(142);
  expect(result.transport.find((entry) => entry.name === "copper-cable")).toMatchObject({
    rate: 2400, laneCapacity: 1800, beltCapacity: 3600, lanes: 2, belts: 1,
  });
});

test("uses one red belt for 21 cable/s and avoids rounding up every smelting step", () => {
  const result = plan({
    outputs: [{ recipe: "electronic-circuit", rate: 7 }],
    rateUnit: "items/s",
    belt: "fast-transport-belt",
    fromOre: true,
    layoutMode: "compact",
  });
  expect(result.issues).toEqual([]);
  expect(result.sections).toBe(1);
  expect(result.bottlenecks).toEqual([]);
  expect(result.machineCount).toBe(71);
  expect(
    Object.fromEntries(result.units.map((u) => [u.recipe, u.sectionCounts])),
  ).toEqual({
    "iron-plate": [12],
    "copper-plate": [17],
    "copper-cable": [14],
    "electronic-circuit": [28],
  });
  for (const entry of result.transport) {
    expect(entry.perSectionRate).toBeLessThanOrEqual(entry.beltCapacity);
  }
});

test("machine overrides use their own crafting speed and remain editable when invalid", () => {
  const result = plan({
    outputs: [{ recipe: "electronic-circuit", rate: 180 }],
    belt: "fast-transport-belt",
    machineOverrides: {
      "electronic-circuit": { factory: "assembling-machine-1", count: 2 },
    },
  });
  expect(
    result.units.find((unit) => unit.recipe === "electronic-circuit").required,
  ).toBe(12);
  expect(result.issues.join()).toMatch(/needs at least 12/);
  expect(
    plan({ machineOverrides: { "copper-cable": { count: -1 } } }).issues.join(),
  ).toMatch(/whole number/);
});

test.each([0, -1, "", Infinity, NaN, "bad"])(
  "rejects invalid output rate %j without generating entities",
  (value) => {
    expect(() =>
      plan({ outputs: [{ recipe: "electronic-circuit", rate: value }] }),
    ).toThrow(/Output rate/);
  },
);

test("rejects unsupported recipes and machine categories", () => {
  expect(() =>
    plan({ outputs: [{ recipe: "sulfuric-acid", rate: 60 }] }),
  ).toThrow(/supported recipe/);
  expect(() => plan({ assembler: "stone-furnace" })).toThrow(
    /assembling machine/,
  );
});

test("rejects Space Age machines and transport settings while Space Age is off", () => {
  expect(() =>
    plan({
      machineOverrides: {
        "electronic-circuit": { factory: "electromagnetic-plant" },
      },
    }),
  ).toThrow(/Enable Space Age to use Electromagnetic plant/);
  expect(() => plan({ belt: "turbo-transport-belt" })).toThrow(
    /Enable Space Age/,
  );
  expect(() => plan({ inputStackSize: 2 })).toThrow(/Enable Space Age/);
  expect(() => plan({ outputStackSize: 2 })).toThrow(/Enable Space Age/);
});

test("every production plan conserves materials at its target crafting rate", () => {
  const result = plan({
    outputs: [
      { recipe: "logistic-science-pack", rate: 30 },
      { recipe: "automation-science-pack", rate: 30 },
    ],
    fromOre: true,
    spaceAge: true,
    electronicsMachine: "electromagnetic-plant",
  });
  const balance = new Map(result.inputs.map((item) => [item.name, item.rate]));
  for (const unit of result.units) {
    const recipe = recipeById[unit.recipe];
    for (const item of recipe.ingredients)
      balance.set(
        item.name,
        (balance.get(item.name) || 0) - item.amount * unit.crafts,
      );
    for (const item of recipe.results)
      balance.set(
        item.name,
        (balance.get(item.name) || 0) +
          item.amount * unit.crafts * (1 + productivityFor(recipe, unit.factory)),
      );
  }
  for (const item of result.outputs)
    balance.set(item.name, balance.get(item.name) - item.rate);
  for (const amount of balance.values()) expect(amount).toBeCloseTo(0, 8);
});

test("plans processing units with sulfuric-acid fluid supply and compatible machines", () => {
  const result = plan({
    outputs: [{ recipe: "processing-unit", rate: 15 }],
    assembler: "assembling-machine-2",
    belt: "express-transport-belt",
  });
  expect(result.issues).toEqual([]);
  const pu = result.units.find((unit) => unit.recipe === "processing-unit");
  expect(pu.factory).toBe("assembling-machine-2");
  expect(pu.count).toBe(4);
  expect(craftingCapacity(recipeById["processing-unit"], "assembling-machine-2")).toBe(4.5);
  const acid = result.inputs.find((input) => input.name === "sulfuric-acid");
  expect(acid).toEqual({ name: "sulfuric-acid", rate: 75, type: "fluid" });
  expect(result.transport.find((entry) => entry.name === "sulfuric-acid")).toEqual({
    name: "sulfuric-acid",
    rate: 75,
    type: "fluid",
    pipeCapacity: 72000,
    lanes: 1,
    perSectionRate: 75,
  });
  expect(result.warnings.join(" ")).toMatch(/supplied by pipe/);

  // Assembling machine 1 cannot handle fluids: default falls back to AM2, explicit override is rejected.
  expect(
    factoryFor(recipeById["processing-unit"], {
      ...DEFAULT_CONFIG,
      assembler: "assembling-machine-1",
    }),
  ).toBe("assembling-machine-2");
  expect(canCraft("assembling-machine-1", recipeById["processing-unit"])).toBe(false);
  expect(canCraft("assembling-machine-2", recipeById["processing-unit"])).toBe(true);
  expect(canCraft("electromagnetic-plant", recipeById["processing-unit"])).toBe(true);
  expect(() =>
    plan({
      outputs: [{ recipe: "processing-unit", rate: 10 }],
      machineOverrides: { "processing-unit": { factory: "assembling-machine-1" } },
    }),
  ).toThrow(/Select a compatible machine/);

  // Space Age electromagnetic plant applies built-in 50% productivity to processing units.
  const em = plan({
    spaceAge: true,
    electronicsMachine: "electromagnetic-plant",
    belt: "express-transport-belt",
    outputs: [{ recipe: "processing-unit", rate: 27 }],
  });
  expect(em.issues).toEqual([]);
  const emPu = em.units.find((unit) => unit.recipe === "processing-unit");
  expect(emPu.factory).toBe("electromagnetic-plant");
  expect(emPu.crafts).toBeCloseTo(18);
  expect(emPu.count).toBe(4);
  expect(rate(em.inputs, "sulfuric-acid")).toBeCloseTo(90);

  // Fluid supply limits are enforced and pipe capacity blocks extreme fluid rates without belt limits.
  expect(
    plan({
      outputs: [{ recipe: "processing-unit", rate: 15 }],
      belt: "express-transport-belt",
      inputLimits: { "sulfuric-acid": 50 },
    }).issues.join(" "),
  ).toMatch(/Sulfuric acid needs 75\/min, but only 50\/min is available/);

  const overPipe = finishPlan(
    [{ recipe: "processing-unit", factory: "assembling-machine-2", count: 1, crafts: 1 }],
    [{ name: "sulfuric-acid", rate: 72001, type: "fluid" }],
    [{ name: "processing-unit", rate: 1 }],
    DEFAULT_CONFIG,
  );
  expect(overPipe.issues.join(" ")).toMatch(/72,000\/min per pipe/);

  const splitPipe = finishPlan(
    [{ recipe: "processing-unit", factory: "assembling-machine-2", count: 2, crafts: 2 }],
    [
      { name: "sulfuric-acid", rate: 72001, type: "fluid" },
      { name: "electronic-circuit", rate: 40 },
      { name: "advanced-circuit", rate: 4 },
    ],
    [{ name: "processing-unit", rate: 2 }],
    DEFAULT_CONFIG,
  );
  expect(splitPipe.issues).toEqual([]);
  expect(splitPipe.sections).toBe(2);
  expect(splitPipe.bottlenecks[0].name).toBe("sulfuric-acid");

  // Both full-load and partial-load fixed counts fit a single two-lane belt.
  const fullOdd = finishPlan(
    [{ recipe: "copper-cable", factory: "assembling-machine-2", count: 9, crafts: 405 }],
    [{ name: "copper-plate", rate: 405 }],
    [{ name: "copper-cable", rate: 810 }],
    DEFAULT_CONFIG,
  );
  expect(fullOdd.issues).toEqual([]);
  expect(fullOdd.sections).toBe(1);
  expect(fullOdd.units[0].sectionCounts).toEqual([9]);

  const headroomOdd = finishPlan(
    [{ recipe: "copper-cable", factory: "assembling-machine-2", count: 9, crafts: 300 }],
    [{ name: "copper-plate", rate: 300 }],
    [{ name: "copper-cable", rate: 600 }],
    DEFAULT_CONFIG,
  );
  expect(headroomOdd.issues).toEqual([]);
  expect(headroomOdd.sections).toBe(1);
  expect(headroomOdd.units[0].sectionCounts).toEqual([9]);
});

test("builds plastic bars in chemical plants as an intermediate and supports external override", () => {
  const result = plan({
    outputs: [{ recipe: "processing-unit", rate: 15 }],
    assembler: "assembling-machine-2",
    belt: "express-transport-belt",
  });
  expect(result.issues).toEqual([]);
  const plastic = result.units.find((unit) => unit.recipe === "plastic-bar");
  expect(plastic).toBeDefined();
  expect(plastic.factory).toBe("chemical-plant");
  expect(plastic.crafts).toBeCloseTo(30);
  expect(plastic.count).toBe(1);
  // Output inserter caps unstacked plastic at 90/min (45 crafts/min); stacked hits 60 crafts/min speed limit.
  expect(craftingCapacity(recipeById["plastic-bar"], "chemical-plant", 1)).toBe(45);
  expect(craftingCapacity(recipeById["plastic-bar"], "chemical-plant", 2)).toBe(60);
  expect(result.inputs.find((input) => input.name === "petroleum-gas")).toEqual({
    name: "petroleum-gas",
    rate: 600,
    type: "fluid",
  });
  expect(rate(result.inputs, "coal")).toBeCloseTo(30);
  expect(rate(result.inputs, "plastic-bar")).toBeUndefined();

  // Supplying plastic externally removes the chemical plant step and its coal/petroleum-gas demand.
  const externalPlastic = plan({
    outputs: [{ recipe: "processing-unit", rate: 15 }],
    assembler: "assembling-machine-2",
    belt: "express-transport-belt",
    externalItems: ["plastic-bar"],
  });
  expect(externalPlastic.units.some((unit) => unit.recipe === "plastic-bar")).toBe(false);
  expect(rate(externalPlastic.inputs, "plastic-bar")).toBeCloseTo(60);
  expect(rate(externalPlastic.inputs, "petroleum-gas")).toBeUndefined();
  expect(rate(externalPlastic.inputs, "coal")).toBeUndefined();

  // Chemical plant is required for chemistry recipes; assemblers are rejected.
  expect(factoryFor(recipeById["plastic-bar"], DEFAULT_CONFIG)).toBe("chemical-plant");
  expect(canCraft("chemical-plant", recipeById["plastic-bar"])).toBe(true);
  expect(canCraft("assembling-machine-2", recipeById["plastic-bar"])).toBe(false);
  expect(() =>
    plan({
      outputs: [{ recipe: "plastic-bar", rate: 60 }],
      machineOverrides: { "plastic-bar": { factory: "assembling-machine-2" } },
    }),
  ).toThrow(/Select a compatible machine/);

  // Petroleum gas supply limits are enforced as fluids.
  expect(
    plan({
      outputs: [{ recipe: "plastic-bar", rate: 60 }],
      inputLimits: { "petroleum-gas": 400 },
    }).issues.join(" "),
  ).toMatch(/Petroleum gas needs 600\/min, but only 400\/min is available/);
});

test("plans chemical, production, and utility science packs with all buildable intermediates", () => {
  const allScience = plan({
    outputs: [
      { recipe: "automation-science-pack", rate: 30 },
      { recipe: "logistic-science-pack", rate: 30 },
      { recipe: "military-science-pack", rate: 30 },
      { recipe: "chemical-science-pack", rate: 30 },
      { recipe: "production-science-pack", rate: 30 },
      { recipe: "utility-science-pack", rate: 30 },
    ],
    assembler: "assembling-machine-3",
    belt: "express-transport-belt",
    fromOre: true,
    maxMachines: 500,
  });
  expect(allScience.issues).toEqual([]);
  const unitNames = new Set(allScience.units.map((unit) => unit.recipe));
  for (const expected of [
    "chemical-science-pack",
    "production-science-pack",
    "utility-science-pack",
    "engine-unit",
    "electric-engine-unit",
    "sulfur",
    "battery",
    "rail",
    "productivity-module",
    "low-density-structure",
    "flying-robot-frame",
  ]) {
    expect(unitNames.has(expected), expected).toBe(true);
  }
  const inputMap = Object.fromEntries(
    allScience.inputs.map((input) => [input.name, input]),
  );
  expect(Object.keys(inputMap).sort()).toEqual([
    "coal",
    "copper-ore",
    "iron-ore",
    "lubricant",
    "petroleum-gas",
    "stone",
    "sulfuric-acid",
    "water",
  ]);
  for (const fluid of ["lubricant", "petroleum-gas", "sulfuric-acid", "water"]) {
    expect(inputMap[fluid].type).toBe("fluid");
  }
  // Conservation check across the entire 6-science dependency DAG.
  const balance = new Map(allScience.inputs.map((item) => [item.name, item.rate]));
  for (const unit of allScience.units) {
    const recipe = recipeById[unit.recipe];
    for (const item of recipe.ingredients)
      balance.set(item.name, (balance.get(item.name) || 0) - item.amount * unit.crafts);
    for (const item of recipe.results)
      balance.set(item.name, (balance.get(item.name) || 0) + item.amount * unit.crafts);
  }
  for (const item of allScience.outputs)
    balance.set(item.name, balance.get(item.name) - item.rate);
  for (const amount of balance.values()) expect(amount).toBeCloseTo(0, 8);
});

test("sizes sulfur, battery, electric engine unit, productivity module, and flying robot frame correctly", () => {
  // Sulfur uses a chemical plant with two fluid inputs (water + petroleum-gas) and zero solids.
  const sulfurPlan = plan({ outputs: [{ recipe: "sulfur", rate: 60 }] });
  expect(sulfurPlan.issues).toEqual([]);
  expect(sulfurPlan.units[0].factory).toBe("chemical-plant");
  expect(sulfurPlan.units[0].count).toBe(1);
  expect(sulfurPlan.inputs).toEqual([
    { name: "water", rate: 900, type: "fluid" },
    { name: "petroleum-gas", rate: 900, type: "fluid" },
  ]);

  // Electric engine unit requires assembling machine 2 or higher for lubricant.
  expect(
    factoryFor(recipeById["electric-engine-unit"], {
      ...DEFAULT_CONFIG,
      assembler: "assembling-machine-1",
    }),
  ).toBe("assembling-machine-2");
  expect(canCraft("assembling-machine-1", recipeById["electric-engine-unit"])).toBe(false);
  expect(canCraft("assembling-machine-2", recipeById["electric-engine-unit"])).toBe(true);

  // Productivity module is in the electronics category (craftable in EM plant) with NO productivity bonus.
  expect(canCraft("electromagnetic-plant", recipeById["productivity-module"])).toBe(true);
  expect(productivityFor(recipeById["productivity-module"], "electromagnetic-plant")).toBe(0);
  const modPlan = plan({
    spaceAge: true,
    electronicsMachine: "electromagnetic-plant",
    outputs: [{ recipe: "productivity-module", rate: 8 }],
    intermediates: false,
  });
  expect(modPlan.units[0].factory).toBe("electromagnetic-plant");
  expect(modPlan.units[0].crafts).toBe(8);
  expect(modPlan.units[0].count).toBe(1);

  // Flying robot frame uses 4 solid ingredients (slots 0 & 3 fast inserters, 1 & 2 long-handed).
  expect(craftingCapacity(recipeById["flying-robot-frame"], "assembling-machine-3")).toBe(3.75);
});

test("C2: machine sizing uses rateExceeds tolerance and never produces utilization > 1", () => {
  const rate = 37.5 * (1 + 5e-10);
  const result = plan({ outputs: [{ recipe: "iron-plate", rate }] });
  const unit = result.units[0];
  expect(result.issues).toEqual([]);
  expect(unit.count).toBe(2);
  expect(unit.utilization).toBeLessThanOrEqual(1);
  expect(
    rateExceeds(
      unit.crafts,
      unit.count * craftingCapacity(recipeById["iron-plate"], unit.factory),
    ),
  ).toBe(false);
});

test("C3: merged duplicate outputs cannot bypass the 100,000 items/min output cap", () => {
  expect(() =>
    plan({
      outputs: [
        { recipe: "copper-cable", rate: 60000 },
        { recipe: "copper-cable", rate: 60000 },
      ],
    }),
  ).toThrow(/at most 100000/);
});

test("C4: direct finishPlan rejects empty outputs, unused/overlapping inputs, and unsplit config.sections", () => {
  const unit = {
    recipe: "copper-cable",
    factory: "assembling-machine-2",
    count: 1,
    crafts: 300,
  };
  expect(() =>
    finishPlan([unit], [{ name: "copper-plate", rate: 300 }], [], DEFAULT_CONFIG),
  ).toThrow(/output target/);
  expect(() =>
    finishPlan(
      [unit],
      [
        { name: "copper-plate", rate: 300 },
        { name: "coal", rate: 10 },
      ],
      [{ name: "copper-cable", rate: 600 }],
      DEFAULT_CONFIG,
    ),
  ).toThrow(/external input/);
  expect(() =>
    finishPlan(
      [unit],
      [
        { name: "copper-plate", rate: 300 },
        { name: "copper-cable", rate: 10 },
      ],
      [{ name: "copper-cable", rate: 600 }],
      DEFAULT_CONFIG,
    ),
  ).toThrow(/external input/);
  const unsplit = finishPlan(
    [unit],
    [{ name: "copper-plate", rate: 300 }],
    [{ name: "copper-cable", rate: 600 }],
    { ...DEFAULT_CONFIG, sections: 2 },
  );
  expect(unsplit.issues.length).toBeGreaterThan(0);
  expect(() => createLayout(unsplit)).toThrow();
});

test("C1/C4/C5: seeded randomized plans conserve mass, keep inputs disjoint, order producers first, and sum sectionCounts", () => {
  let seed = 1337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const pick = (items) => items[Math.floor(rand() * items.length)];
  const belts = Object.keys(BELTS);
  for (let i = 0; i < 60; i++) {
    const spaceAge = rand() < 0.6;
    const belt = spaceAge ? pick(belts) : pick(belts.filter((b) => b !== "turbo-transport-belt"));
    const chosen = new Set();
    const outputs = [];
    const targetCount = 1 + Math.floor(rand() * 4);
    for (let j = 0; j < targetCount; j++) {
      const id = pick(RECIPES).id;
      if (chosen.has(id)) continue;
      chosen.add(id);
      outputs.push({ recipe: id, rate: Number((1 + rand() * 250).toFixed(2)) });
    }
    const result = plan({
      spaceAge,
      belt,
      inputStackSize: spaceAge ? pick([1, 2, 3, 4]) : 1,
      outputStackSize: spaceAge ? pick([1, 2, 3, 4]) : 1,
      assembler: pick(["assembling-machine-1", "assembling-machine-2", "assembling-machine-3"]),
      electronicsMachine: spaceAge ? pick(["assembling", "electromagnetic-plant"]) : "assembling",
      intermediates: rand() < 0.8,
      fromOre: rand() < 0.5,
      maxMachines: 1000,
      outputs,
    });
    const produced = new Set(result.units.map((u) => u.results[0].name));
    for (const input of result.inputs) expect(produced.has(input.name)).toBe(false);
    const indexByItem = new Map(result.units.map((u, idx) => [u.results[0].name, idx]));
    const balance = new Map(result.inputs.map((item) => [item.name, item.rate]));
    for (const [idx, unit] of result.units.entries()) {
      const recipe = recipeById[unit.recipe];
      for (const ing of recipe.ingredients) {
        if (indexByItem.has(ing.name)) expect(indexByItem.get(ing.name)).toBeLessThan(idx);
        balance.set(ing.name, (balance.get(ing.name) || 0) - ing.amount * unit.crafts);
      }
      for (const res of recipe.results) {
        balance.set(
          res.name,
          (balance.get(res.name) || 0) +
            res.amount * unit.crafts * (1 + productivityFor(recipe, unit.factory)),
        );
      }
      if (!result.issues.length) {
        expect(unit.sectionCounts).toHaveLength(result.sections);
        expect(unit.sectionCounts.reduce((a, b) => a + b, 0)).toBe(unit.count);
        expect(unit.utilization).toBeLessThanOrEqual(1 + 64 * Number.EPSILON);
      }
    }
    for (const out of result.outputs) balance.set(out.name, balance.get(out.name) - out.rate);
    for (const residual of balance.values()) expect(Math.abs(residual)).toBeLessThan(1e-7);
  }
});
