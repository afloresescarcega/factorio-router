import { RECIPES, solidIngredients } from "./recipeCatalog.js";
import { DEFAULT_CONFIG, MAX_MACHINES, MAX_OUTPUTS, craftingCapacity, formatRate, planProduction, recipeById } from "./planner.js";
import { BELTS, RATE_UNITS, convertRateUnit, fluidRateScale, rateExceeds, rateScale, requiredLanes, transportSettings } from "./transport.js";
import { createLayout } from "./layout.js";

const plan = (patch) => planProduction({ ...DEFAULT_CONFIG, ...patch });
const outputs = (recipe, rate) => [{ recipe, rate }];

test("Wube's four belt tiers have the expected full-belt throughput", () => {
  expect(Object.keys(BELTS).map((belt) => rateScale("belts", belt, 1) / 60)).toEqual([15, 30, 45, 60]);
  expect(Object.keys(BELTS).map((belt) => rateScale("belts", belt, 4) / 60)).toEqual([60, 120, 180, 240]);
});

test("small belt fractions remain visible instead of rounding to zero", () => {
  expect(formatRate(60 / 14400)).toBe("0.00417");
  expect(formatRate(0)).toBe("0");
  expect(formatRate(7200)).toBe("7,200");
});

test("floating-point tolerances do not accept zero supply or miss a deliberate tiny lane split", () => {
  expect(plan({ outputs: outputs("copper-cable", 1e-8), inputLimits: { "copper-plate": 0 } }).issues.join()).toMatch(/only 0\/min/);
  expect(requiredLanes(450, 450)).toBe(1);
  expect(requiredLanes(900 + 1e-13, 450)).toBe(2);
  expect(plan({ outputs: outputs("copper-cable", 450) }).sections).toBe(1);
  const split = plan({ outputs: outputs("copper-cable", 450 + 1e-7) });
  expect(split.issues).toEqual([]);
  expect(split.sections).toBe(1);
  expect(split.transport[0]).toMatchObject({ lanes: 2, belts: 1 });
  expect(plan({ outputs: outputs("copper-cable", 900 + 1e-7) }).transport[0].belts).toBe(2);
});

test("Space Age defaults off and gates turbo belts and belt stacking with actionable errors", () => {
  expect(transportSettings({}).spaceAge).toBe(false);
  expect(transportSettings({ spaceAge: true }).spaceAge).toBe(true);
  expect(() => transportSettings({ belt: "turbo-transport-belt" })).toThrow(/Enable Space Age to use Green belts/);
  expect(() => transportSettings({ inputStackSize: 2 })).toThrow(/Enable Space Age to use input belt stacking/);
  expect(() => transportSettings({ outputStackSize: 2 })).toThrow(/Enable Space Age to use output belt stacking/);
});

test("stack changes recalculate automatic counts and still reject insufficient manual counts", () => {
  const config = { spaceAge: true, belt: "turbo-transport-belt", outputs: outputs("copper-cable", 720) };
  expect(plan(config).units[0].count).toBe(8);
  expect(plan({ ...config, outputStackSize: 4 }).units[0].count).toBe(4);
  expect(plan({ ...config, outputStackSize: 4, machineOverrides: { "copper-cable": { count: 3 } } }).issues.join()).toMatch(/needs at least 4/);
  expect(plan({ ...config, inputStackSize: 4 }).units[0].count).toBe(8);
});

test.each(Object.keys(BELTS))("%s: every stack pairing and unit adds a belt only above the independent full-belt limits", (belt) => {
  for (let inputStackSize = 1; inputStackSize <= 4; inputStackSize++) {
    for (let outputStackSize = 1; outputStackSize <= 4; outputStackSize++) {
      for (const rateUnit of RATE_UNITS) {
        // Cable produces two items from one plate. Either side can bottleneck.
        const maximum = 2 * Math.min(BELTS[belt].laneRate * inputStackSize * 2, BELTS[belt].laneRate * outputStackSize);
        const scale = rateScale(rateUnit, belt, outputStackSize);
        const config = { spaceAge: true, belt, inputStackSize, outputStackSize, rateUnit, outputs: outputs("copper-cable", maximum / scale) };
        const valid = plan(config);
        expect(valid.issues, JSON.stringify(config)).toEqual([]);
        expect(valid.sections).toBe(1);
        expect(valid.outputs[0].rate).toBeCloseTo(maximum, 7);
        expect(valid.inputs[0].rate).toBeCloseTo(maximum / 2, 7);
        const batched = plan({ ...config, outputs: outputs("copper-cable", (maximum + 0.01) / scale) });
        expect(batched.issues, JSON.stringify(config)).toEqual([]);
        expect(valid.transport.every((entry) => entry.belts === 1)).toBe(true);
        expect(batched.sections).toBe(1);
        expect(batched.transport.some((entry) => entry.belts === 2)).toBe(true);
        for (const entry of batched.transport) {
          expect(entry.beltRates.every((rate) => !rateExceeds(rate, entry.beltCapacity))).toBe(true);
          expect(entry.beltRates.reduce((sum, rate) => sum + rate, 0)).toBeCloseTo(entry.rate, 7);
        }
      }
    }
  }
});

test("stacked inputs do not grant stacked capacity to intermediate producers", () => {
  const config = { spaceAge: true, inputStackSize: 4, outputs: outputs("electronic-circuit", 400) };
  const batched = plan(config);
  expect(batched.issues).toEqual([]);
  expect(batched.sections).toBe(1);
  expect(batched.transport.find((entry) => entry.name === "copper-cable").belts).toBe(2);
  const stacked = plan({ ...config, outputStackSize: 2 });
  expect(stacked.issues).toEqual([]);
  expect(stacked.transport.every((entry) => entry.belts === 1)).toBe(true);
  const supplied = plan({ ...config, externalItems: ["copper-cable"] });
  expect(supplied.issues).toEqual([]);
  expect(supplied.sections).toBe(1);
  expect(supplied.transport.find((item) => item.name === "copper-cable").stackSize).toBe(4);
});

test("stacked outputs do not increase external supply capacity or input inserter speed", () => {
  const batched = plan({ spaceAge: true, outputStackSize: 4, outputs: outputs("iron-gear-wheel", 600) });
  expect(batched.issues).toEqual([]);
  expect(batched.sections).toBe(1);
  expect(batched.transport.find((entry) => entry.name === "iron-plate").belts).toBe(2);
  for (const recipe of RECIPES) {
    const factory =
      recipe.category === "smelting"
        ? "electric-furnace"
        : recipe.category === "chemistry"
          ? "chemical-plant"
          : "assembling-machine-3";
    const crafts = craftingCapacity(recipe, factory, 4);
    solidIngredients(recipe).forEach((item, i) => expect(crafts * item.amount).toBeLessThanOrEqual(i === 0 || i === 3 ? 90 : 45));
    expect(crafts * recipe.results[0].amount).toBeLessThanOrEqual(360);
  }
});

test("requested surplus and intermediate consumption share the same capacity budget", () => {
  const config = { spaceAge: true, outputStackSize: 2, outputs: [...outputs("electronic-circuit", 200), ...outputs("copper-cable", 1200)] };
  const single = plan(config);
  expect(single.issues).toEqual([]);
  expect(single.transport.find((entry) => entry.name === "copper-cable").belts).toBe(1);
  const splitSurplus = plan({ ...config, outputs: [...outputs("electronic-circuit", 200), ...outputs("copper-cable", 1201)] });
  expect(splitSurplus.issues).toEqual([]);
  expect(splitSurplus.sections).toBe(1);
  expect(splitSurplus.transport.find((entry) => entry.name === "copper-cable").belts).toBe(2);
  // Duplicate rows are merged before checking throughput.
  const splitMerged = plan({ outputs: [...outputs("copper-cable", 450), ...outputs("copper-cable", 451)] });
  expect(splitMerged.issues).toEqual([]);
  expect(splitMerged.transport[0].belts).toBe(2);
});

test.each(RATE_UNITS)("%s supply limits use the input stack height, not the output height", (rateUnit) => {
  const config = {
    spaceAge: true,
    rateUnit, belt: "turbo-transport-belt", inputStackSize: 2, outputStackSize: 4,
    outputs: outputs("copper-cable", 720 / rateScale(rateUnit, "turbo-transport-belt", 4)),
    inputLimits: { "copper-plate": 360 / rateScale(rateUnit, "turbo-transport-belt", 2) },
  };
  expect(plan(config).issues).toEqual([]);
  expect(plan({ ...config, inputLimits: { "copper-plate": Number(config.inputLimits["copper-plate"]) / 2 } }).issues.join()).toMatch(/only 180\/min/);
});

test("unit switching preserves rates, zero/blank supply limits, and machine counts", () => {
  let config = {
    ...DEFAULT_CONFIG, spaceAge: true, belt: "turbo-transport-belt", inputStackSize: 3, outputStackSize: 4,
    outputs: outputs("copper-cable", 720), inputLimits: { "copper-plate": 360, coal: "", stone: 0 },
  };
  const before = plan(config);
  for (const rateUnit of ["items/s", "belts", "items/min", "belts", "items/s", "items/min"]) {
    config = convertRateUnit(config, rateUnit);
    expect(plan(config)).toEqual(before);
    expect(config.inputLimits.coal).toBe("");
    expect(config.inputLimits.stone).toBe(0);
  }
});

test("belt multiples follow belt/stack choices, while item rates remain fixed", () => {
  const config = { rateUnit: "belts", outputs: outputs("copper-cable", 0.25) };
  expect(plan(config).outputs[0].rate).toBe(225);
  expect(plan({ ...config, spaceAge: true, belt: "turbo-transport-belt", outputStackSize: 4 }).outputs[0].rate).toBe(3600);
  expect(plan({ ...config, spaceAge: true, rateUnit: "items/s", belt: "turbo-transport-belt", outputStackSize: 4 }).outputs[0].rate).toBe(15);
  const twoBelts = plan({ ...config, outputs: outputs("copper-cable", 2) });
  expect(twoBelts.issues).toEqual([]);
  expect(twoBelts.sections).toBe(1);
  expect(createLayout(twoBelts).annotations.filter((port) => port.kind === "output")).toHaveLength(2);
});

test.each([0, -1, 1.5, 5, Infinity, NaN, "", " ", "bad", null, true, [], {}])("rejects invalid stack height %j at both boundaries", (value) => {
  for (const key of ["inputStackSize", "outputStackSize"])
    expect(() => plan({ [key]: value })).toThrow(/stack size/);
});

test.each(["items/hour", "belt/s", "", "__proto__"])("rejects unsupported rate unit %s", (rateUnit) => {
  expect(() => plan({ rateUnit })).toThrow(/rate units/);
});

test.each(RATE_UNITS)("%s rejects invalid output edits, overflow and invalid supply", (rateUnit) => {
  for (const value of [0, -1, "", " ", "no", Infinity, NaN, true, null, [], {}, 1e300]) {
    expect(() => plan({ rateUnit, outputs: outputs("copper-cable", value) })).toThrow(/Output rate/);
  }
  for (const value of [-1, Infinity, NaN, "bad", " ", true, null, [], {}]) {
    expect(plan({ rateUnit, outputs: outputs("copper-cable", 0.01), inputLimits: { "copper-plate": value } }).issues.join()).toMatch(/Supply limit/);
  }
  const converted = convertRateUnit({ ...DEFAULT_CONFIG, outputs: outputs("copper-cable", "") }, rateUnit);
  expect(converted.outputs[0].rate).toBe("");
  expect(() => plan(converted)).toThrow(/Output rate/);
});

test("all catalog outputs conserve materials and retain machine and target-count limits", () => {
  const config = { spaceAge: true, belt: "turbo-transport-belt", inputStackSize: 4, outputStackSize: 4, fromOre: true, outputs: RECIPES.map((recipe) => ({ recipe: recipe.id, rate: 0.01 })) };
  const result = plan(config);
  expect(result.outputs).toHaveLength(MAX_OUTPUTS);
  expect(result.units).toHaveLength(RECIPES.length);
  expect(result.issues).toEqual([]);
  const balance = new Map(result.inputs.map((input) => [input.name, input.rate]));
  for (const unit of result.units) {
    for (const item of recipeById[unit.recipe].ingredients) balance.set(item.name, (balance.get(item.name) || 0) - item.amount * unit.crafts);
    for (const item of recipeById[unit.recipe].results) balance.set(item.name, (balance.get(item.name) || 0) + item.amount * unit.crafts);
  }
  for (const item of result.outputs) balance.set(item.name, balance.get(item.name) - item.rate);
  for (const amount of balance.values()) expect(amount).toBeCloseTo(0, 8);
  expect(plan({ ...config, maxMachines: 44 }).issues.join()).toMatch(/budget/);
  expect(() => plan({ ...config, outputs: [...config.outputs, config.outputs[0]] })).toThrow(/output targets/);
  expect(plan({ ...config, maxMachines: MAX_MACHINES + 1 }).issues.join()).toMatch(new RegExp(`between 1 and ${MAX_MACHINES}`));
  expect(plan({ ...config, machineOverrides: { "copper-cable": { count: 200 } } }).issues.join()).toMatch(/budget/);
  expect(() => transportSettings({ belt: "__proto__" })).toThrow(/supported belt/);
  expect(() => fluidRateScale("items/hour")).toThrow(/rate units/);
});

test("fluid supply limits convert between fluid/min and fluid/s without belt scaling", () => {
  let config = {
    ...DEFAULT_CONFIG,
    spaceAge: true,
    belt: "turbo-transport-belt",
    inputStackSize: 4,
    outputStackSize: 4,
    outputs: outputs("processing-unit", 60),
    inputLimits: { "sulfuric-acid": 300, "petroleum-gas": 2400, coal: 120 },
  };
  const before = plan(config);
  expect(before.issues).toEqual([]);
  config = convertRateUnit(config, "items/s");
  expect(config.inputLimits["sulfuric-acid"]).toBe(5);
  expect(config.inputLimits["petroleum-gas"]).toBe(40);
  expect(plan(config)).toEqual(before);
  config = convertRateUnit(config, "belts");
  expect(config.inputLimits["sulfuric-acid"]).toBe(5);
  expect(config.inputLimits["petroleum-gas"]).toBe(40);
  expect(plan(config)).toEqual(before);
  config = convertRateUnit(config, "items/min");
  expect(config.inputLimits["sulfuric-acid"]).toBe(300);
  expect(config.inputLimits["petroleum-gas"]).toBe(2400);
  expect(plan(config)).toEqual(before);
});

test("requiredLanes is the exact minimal k satisfying !rateExceeds(rate / k, capacity)", () => {
  for (const [rate, cap, expected] of [
    [12150.000000000173, 1350, 9],
    [28.2597000000004, 1.009275, 29],
  ]) {
    const k = requiredLanes(rate, cap);
    expect(k).toBe(expected);
    expect(rateExceeds(rate / k, cap)).toBe(false);
    if (k > 1) expect(rateExceeds(rate / (k - 1), cap)).toBe(true);
  }
});
