import { HelmodFactory } from "./helmodFactory.js";
import { decodeBlueprint } from "./blueprintFactory.js";
import { planHelmodString, processHelmodString } from "./main.js";
import { createLayout } from "./layout.js";

const encode = (units) =>
  HelmodFactory.encodeHelmod({
    blocks: units.map(([name, factory, count]) => ({
      type: "recipe",
      name,
      factory: { name: factory, count },
    })),
  });

test("Helmod is an optional adapter to the shared 2.0 layout", () => {
  const encoded = encode([["iron-gear-wheel", "assembling-machine-1", 1.2]]);
  const plan = planHelmodString(encoded);
  expect(plan.units[0].count).toBe(2);
  const blueprint = decodeBlueprint(processHelmodString(encoded)).blueprint;
  expect(blueprint.version).toBe(562949953421312);
  expect(
    blueprint.entities.filter((e) => e.recipe === "iron-gear-wheel"),
  ).toHaveLength(2);
  expect(blueprint.entities.some((e) => e.direction === 12)).toBe(true);
});

test("Helmod compact exports use the selected layout and preserve machine counts", () => {
  const encoded = encode([["iron-gear-wheel", "assembling-machine-1", 3]]);
  const plan = planHelmodString(encoded, { layoutMode: "compact" });
  expect(plan.layoutMode).toBe("compact");
  const compact = decodeBlueprint(
    processHelmodString(encoded, { layoutMode: "compact" }),
  );
  expect(compact).toEqual(createLayout(plan, { compact: true }).blueprint);
  expect(
    compact.blueprint.entities.filter((entity) => entity.recipe),
  ).toHaveLength(3);
  expect(compact).not.toEqual(decodeBlueprint(processHelmodString(encoded)));
});

test.each(["", "invalid export !!!"])(
  "reports corrupt Helmod input %j",
  (input) => {
    expect(() => planHelmodString(input)).toThrow(/Invalid Helmod export/);
  },
);

test("rejects unknown recipes, incompatible machines, and unbounded counts", () => {
  expect(() =>
    planHelmodString(encode([["fake-recipe", "assembling-machine-1", 1]])),
  ).toThrow(/not supported/);
  expect(() =>
    planHelmodString(encode([["iron-plate", "stone-furnace", 1]])),
  ).toThrow(/electric furnace/);
  expect(() =>
    planHelmodString(
      encode([["iron-gear-wheel", "assembling-machine-1", Infinity]]),
    ),
  ).toThrow(/Invalid machine count/);
  expect(() =>
    planHelmodString(
      encode([["iron-gear-wheel", "assembling-machine-1", 1001]]),
    ),
  ).toThrow(/Invalid machine count/);
});

test("Helmod imports that exceed a single belt lane auto-split into parallel sections", () => {
  const encoded = encode([["copper-cable", "assembling-machine-2", 10]]);
  const plan = planHelmodString(encoded);
  expect(plan.issues).toEqual([]);
  expect(plan.sections).toBe(2);
  expect(plan.units[0].sectionCounts).toEqual([5, 5]);
  const blueprint = decodeBlueprint(processHelmodString(encoded)).blueprint;
  expect(
    blueprint.entities.filter((e) => e.recipe === "copper-cable"),
  ).toHaveLength(10);

  // Odd fixed counts do not split unevenly into under-sized slices (e.g. 5/4);
  // 9 machines split cleanly into 3 equal sections of 3 machines (270/min each).
  const odd = encode([["copper-cable", "assembling-machine-2", 9]]);
  const oddPlan = planHelmodString(odd);
  expect(oddPlan.issues).toEqual([]);
  expect(oddPlan.sections).toBe(3);
  expect(oddPlan.units[0].sectionCounts).toEqual([3, 3, 3]);
  expect(oddPlan.transport.find((entry) => entry.name === "copper-cable").perSectionRate).toBe(270);
  const oddLayout = createLayout(oddPlan);
  const oddOutputs = oddLayout.annotations.filter((a) => a.kind === "output");
  expect(oddOutputs).toHaveLength(3);
  expect(oddOutputs.every((a) => a.rate === 270)).toBe(true);

  // Coprime fixed counts that cannot split evenly across sections report an issue.
  const coprime = encode([
    ["copper-cable", "assembling-machine-2", 9],
    ["electronic-circuit", "assembling-machine-2", 10],
  ]);
  const coprimePlan = planHelmodString(coprime);
  expect(coprimePlan.issues.join(" ")).toMatch(/cannot be split across 2 or more parallel sections/i);
  expect(() => processHelmodString(coprime)).toThrow(/cannot be split/i);
});

test("does not silently export an underproduced intermediate", () => {
  const encoded = encode([
    ["copper-cable", "assembling-machine-1", 1],
    ["electronic-circuit", "assembling-machine-1", 3],
  ]);
  expect(() => planHelmodString(encoded)).toThrow(
    /cannot supply enough copper-cable/,
  );
});

test("combines repeated recipe counts and rejects empty exports", () => {
  expect(
    planHelmodString(
      encode([
        ["iron-gear-wheel", "assembling-machine-1", 1],
        ["iron-gear-wheel", "assembling-machine-1", 2],
      ]),
    ).machineCount,
  ).toBe(3);
  expect(() =>
    planHelmodString(HelmodFactory.encodeHelmod({ name: "empty" })),
  ).toThrow(/No recipes with factories/);
});

test("EM plant Helmod imports infer Space Age and balance productivity outputs", () => {
  const encoded = encode([
    ["electronic-circuit", "electromagnetic-plant", 2],
  ]);
  const plan = planHelmodString(encoded);

  expect(plan.spaceAge).toBe(true);
  expect(plan.units[0].factory).toBe("electromagnetic-plant");
  expect(plan.outputs).toEqual([{ name: "electronic-circuit", rate: 45 }]);
  expect(plan.inputs).toEqual([
    { name: "iron-plate", rate: 30 },
    { name: "copper-cable", rate: 90 },
  ]);
});

test("Helmod modules, beacons, and non-normal quality are reported as ignored", () => {
  const encoded = HelmodFactory.encodeHelmod({
    type: "recipe",
    name: "electronic-circuit",
    quality: "uncommon",
    factory: {
      name: "electromagnetic-plant",
      count: 2,
      quality: "rare",
      modules: { 1: { name: "productivity-module-3", quality: "normal" } },
    },
    beacons: { 1: { name: "beacon", count: 1, modules: { 1: { name: "speed-module-3" } } } },
  });
  const plan = planHelmodString(encoded);
  expect(plan.spaceAge).toBe(true);
  expect(plan.warnings.join(" ")).toMatch(/modules, beacons, and non-normal quality settings were ignored/);
});

test("Helmod placeholder beacons and empty module maps are not reported as ignored", () => {
  const encoded = HelmodFactory.encodeHelmod({
    type: "recipe",
    name: "iron-gear-wheel",
    factory: { name: "assembling-machine-1", count: 1, modules: {} },
    beacon: { name: "beacon", count: 0, combo: 4, modules: {} },
    summary: { beacons: { beacon: { name: "beacon", count: 0 } }, modules: {} },
  });
  const plan = planHelmodString(encoded);
  expect(plan.warnings.join(" ")).not.toMatch(/were ignored/);
});

test("Helmod imports processing units with fluid supply and rejects assembling-machine-1", () => {
  expect(() =>
    planHelmodString(encode([["processing-unit", "assembling-machine-1", 2]])),
  ).toThrow(/assembling machine 2 or higher/);

  const encoded = encode([["processing-unit", "electromagnetic-plant", 2]]);
  const plan = planHelmodString(encoded);
  expect(plan.spaceAge).toBe(true);
  expect(plan.outputs).toEqual([{ name: "processing-unit", rate: 13.5 }]);
  expect(plan.inputs).toEqual([
    { name: "electronic-circuit", rate: 180 },
    { name: "advanced-circuit", rate: 18 },
    { name: "sulfuric-acid", rate: 45, type: "fluid" },
  ]);
  const blueprint = decodeBlueprint(processHelmodString(encoded)).blueprint;
  expect(blueprint.entities.some((e) => e.name === "pipe")).toBe(true);
  expect(blueprint.entities.some((e) => e.name === "pipe-to-ground")).toBe(true);
});

test("Helmod imports plastic bars on chemical plants and rejects assemblers", () => {
  expect(() =>
    planHelmodString(encode([["plastic-bar", "assembling-machine-2", 2]])),
  ).toThrow(/chemical plant/);

  const encoded = encode([["plastic-bar", "chemical-plant", 2]]);
  const plan = planHelmodString(encoded);
  expect(plan.outputs).toEqual([{ name: "plastic-bar", rate: 180 }]);
  expect(plan.inputs).toEqual([
    { name: "coal", rate: 90 },
    { name: "petroleum-gas", rate: 1800, type: "fluid" },
  ]);
  const blueprint = decodeBlueprint(processHelmodString(encoded)).blueprint;
  expect(blueprint.entities.filter((e) => e.name === "chemical-plant")).toHaveLength(2);
  expect(blueprint.entities.some((e) => e.name === "pipe")).toBe(true);
});

test("Helmod imports sulfur, flying robot frames, and late-game science packs", () => {
  const sulfurEncoded = encode([["sulfur", "chemical-plant", 1]]);
  const sulfurPlan = planHelmodString(sulfurEncoded);
  expect(sulfurPlan.outputs).toEqual([{ name: "sulfur", rate: 90 }]);
  expect(sulfurPlan.inputs).toEqual([
    { name: "water", rate: 1350, type: "fluid" },
    { name: "petroleum-gas", rate: 1350, type: "fluid" },
  ]);
  expect(decodeBlueprint(processHelmodString(sulfurEncoded)).blueprint.entities.some((e) => e.recipe === "sulfur")).toBe(true);

  const frameEncoded = encode([["flying-robot-frame", "assembling-machine-2", 2]]);
  const framePlan = planHelmodString(frameEncoded);
  expect(framePlan.outputs).toEqual([{ name: "flying-robot-frame", rate: 4.5 }]);
  expect(decodeBlueprint(processHelmodString(frameEncoded)).blueprint.entities.filter((e) => e.recipe === "flying-robot-frame")).toHaveLength(2);

  for (const science of ["chemical-science-pack", "production-science-pack", "utility-science-pack"]) {
    const encoded = encode([[science, "assembling-machine-2", 2]]);
    const blueprint = decodeBlueprint(processHelmodString(encoded)).blueprint;
    expect(blueprint.entities.filter((e) => e.recipe === science)).toHaveLength(2);
  }
});

test("C6: detects Space Age factories and ignored settings at odd nesting depths", () => {
  const recipe = {
    type: "recipe",
    name: "electronic-circuit",
    quality: "legendary",
    beacons: { 1: { name: "beacon", count: 4 } },
    factory: { name: "electromagnetic-plant", count: 2 },
  };
  for (const wrapped of [{ root: recipe }, { blocks: { 1: { recipe } } }]) {
    const plan = planHelmodString(HelmodFactory.encodeHelmod(wrapped));
    expect(plan.spaceAge).toBe(true);
    expect(plan.warnings.join(" ")).toMatch(/modules, beacons, and non-normal quality/);
  }
});

test("C8: rejects Helmod imports whose net output exceeds planProduction's 100,000 items/min limit", () => {
  const encoded = encode([["copper-cable", "electromagnetic-plant", 1000]]);
  expect(() => planHelmodString(encoded, { outputStackSize: 4 })).toThrow(/100000/);
});
