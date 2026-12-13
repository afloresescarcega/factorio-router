import { routeBelts, splitCount } from "./beltRoutes.js";
import { formatRate, title } from "./format.js";
import { fitsPipeExtent, MAX_PIPE_EXTENT } from "./layout.js";
export { splitCount } from "./beltRoutes.js";
export { formatRate, title } from "./format.js";
import {
  RECIPES,
  MACHINES,
  fluidIngredients,
  isFluidName,
  solidIngredients,
} from "./recipeCatalog.js";
import {
  BELTS,
  PIPE_RATE,
  fluidRateScale,
  numericRate,
  rateExceeds,
  rateScale,
  requiredLanes,
  transportSettings,
} from "./transport.js";
export { BELTS, PIPE_RATE, requiredLanes } from "./transport.js";

export const recipeById = Object.fromEntries(
  RECIPES.map((recipe) => [recipe.id, recipe]),
);
export const MAX_OUTPUTS = RECIPES.length;
export const MAX_MACHINES = 1000;
export const MAX_OUTPUT_RATE = 100000;
export const DEFAULT_CONFIG = {
  outputs: [{ recipe: "electronic-circuit", rate: 60 }],
  assembler: "assembling-machine-2",
  electronicsMachine: "assembling",
  spaceAge: false,
  belt: "transport-belt",
  rateUnit: "items/min",
  inputStackSize: 1,
  outputStackSize: 1,
  layoutMode: "standard",
  maxMachines: 200,
  intermediates: true,
  fromOre: false,
  externalItems: [],
  inputLimits: {},
  machineOverrides: {},
};
const addRate = (map, name, rate) => map.set(name, (map.get(name) || 0) + rate);

const machineFor = (factory) =>
  typeof factory === "string" ? MACHINES[factory] : factory;

export function canCraft(factory, recipe) {
  const machine = machineFor(factory);
  return Boolean(machine && recipe && machine.categories?.includes(recipe.category));
}

export function productivityFor(recipe, factory) {
  if (!recipe?.allowProductivity) return 0;
  return machineFor(factory)?.productivity ?? 0;
}

export function factoryFor(recipe, config = {}) {
  const override = config.machineOverrides?.[recipe.id]?.factory;
  if (override) return override;
  if (recipe.category === "smelting") return "electric-furnace";
  if (recipe.category === "chemistry") return "chemical-plant";
  const electronicsFactory = "electromagnetic-plant";
  if (
    config.spaceAge === true &&
    config.electronicsMachine === electronicsFactory &&
    canCraft(electronicsFactory, recipe)
  )
    return electronicsFactory;
  const assembler = config.assembler ?? DEFAULT_CONFIG.assembler;
  if (canCraft(assembler, recipe)) return assembler;
  if (fluidIngredients(recipe).length > 0) return "assembling-machine-2";
  return assembler;
}

// Deliberately conservative, one-item-hand transfer budgets for this layout,
// below the wiki's measured normal-quality belt transfer rates. Fluid inputs
// arrive by pipe and do not use inserters. These are planning assumptions,
// not a tick simulation: https://wiki.factorio.com/Inserters
export function craftingCapacity(recipe, factory, outputStackSize = 1) {
  return Math.min(
    (MACHINES[factory].speed * 60) / recipe.time,
    (90 * outputStackSize) /
      (recipe.results[0].amount * (1 + productivityFor(recipe, factory))),
    ...solidIngredients(recipe).map(
      (ingredient, index) => (index === 0 || index === 3 ? 90 : 45) / ingredient.amount,
    ),
  );
}

function positive(value, label, max = MAX_OUTPUT_RATE) {
  const number = numericRate(value);
  if (!Number.isFinite(number) || number <= 0 || number > max)
    throw new Error(`${label} must be greater than 0 and at most ${max}.`);
  return number;
}

function compatibleMachineHint(recipe) {
  if (recipe.category === "smelting") return "an electric furnace";
  if (recipe.category === "chemistry") return "a chemical plant";
  if (fluidIngredients(recipe).length > 0)
    return "an assembling machine 2 or higher";
  return "an assembling machine";
}

export function validateUnit(unit, config = {}) {
  const recipe = recipeById[unit.recipe];
  if (!recipe)
    throw new Error(
      `${title(String(unit.recipe))} is not supported. Choose a recipe from the supported catalog; fluid-output and modded recipes need a different layout.`,
    );
  const machine = MACHINES[unit.factory];
  if (machine?.spaceAge && config.spaceAge !== true)
    throw new Error(`Enable Space Age to use ${machine.name}.`);
  if (!machine || !canCraft(machine, recipe))
    throw new Error(
      `${title(String(unit.factory))} cannot be used for ${recipe.name}. Use ${compatibleMachineHint(recipe)}.`,
    );
  const count = positive(unit.count, `Machine count for ${recipe.name}`, MAX_MACHINES);
  if (!Number.isInteger(count))
    throw new Error(`Machine count for ${recipe.name} must be a whole number.`);
  return {
    ...unit,
    count,
    ingredients: recipe.ingredients,
    results: recipe.results,
  };
}

function countDependencies(unit, producers, cache, seen = new Set()) {
  if (cache.has(unit)) return cache.get(unit);
  if (seen.has(unit)) return 0;
  const next = new Set(seen).add(unit);
  let total = 0;
  for (const ingredient of unit.ingredients) {
    const producer = producers.get(ingredient.name);
    if (producer) total += 1 + countDependencies(producer, producers, cache, next);
  }
  cache.set(unit, total);
  return total;
}

function orderedUnits(units) {
  const producers = new Map(units.map((unit) => [unit.results[0].name, unit]));
  if (producers.size !== units.length)
    throw new Error("Combine duplicate recipes into one production step.");
  const ordered = [],
    visited = new Set(),
    visiting = new Set();
  function visit(unit) {
    if (visiting.has(unit))
      throw new Error("Recipe cycles are not supported by this layout.");
    if (visited.has(unit)) return;
    visiting.add(unit);
    for (const ingredient of unit.ingredients)
      if (producers.has(ingredient.name)) visit(producers.get(ingredient.name));
    visiting.delete(unit);
    visited.add(unit);
    ordered.push(unit);
  }
  // Place fluid-consuming branches first (shallowest dependencies first) so
  // piped runs stay close to the west entrances and within Factorio 2.0's
  // 320-tile pipeline extent limit.
  const depCache = new Map();
  const fluidUnits = units
    .filter((unit) => fluidIngredients(unit).length > 0)
    .sort(
      (a, b) =>
        countDependencies(a, producers, depCache) -
        countDependencies(b, producers, depCache),
    );
  const solidUnits = units.filter((unit) => fluidIngredients(unit).length === 0);
  [...fluidUnits, ...solidUnits].forEach(visit);
  return ordered;
}

function normalizeInput(input) {
  if (input.type === "fluid" || isFluidName(input.name))
    return { name: input.name, rate: input.rate, type: "fluid" };
  return { name: input.name, rate: input.rate };
}

function buildTransportEntry(name, rate, inputs, belt, inputStackSize, outputStackSize) {
  if (isFluidName(name)) {
    return {
      name,
      rate,
      type: "fluid",
      pipeCapacity: PIPE_RATE,
      lanes: requiredLanes(rate, PIPE_RATE),
    };
  }
  // Only external supplies use the input stack assumption. Every local
  // producer (including intermediates) uses the configured output inserter.
  const stackSize = inputs.some((input) => input.name === name)
    ? inputStackSize
    : outputStackSize;
  const laneCapacity = BELTS[belt].laneRate * stackSize;
  return {
    name,
    rate,
    stackSize,
    laneCapacity,
    beltCapacity: laneCapacity * 2,
    lanes: requiredLanes(rate, laneCapacity),
  };
}

function computeTransport(units, inputs, belt, inputStackSize, outputStackSize) {
  // A shared belt carries both intermediate consumption and any surplus for export.
  const traffic = new Map();
  for (const unit of units) {
    const recipe = recipeById[unit.recipe];
    const productivity = productivityFor(recipe, unit.factory);
    for (const result of unit.results || recipe.results) {
      addRate(
        traffic,
        result.name,
        unit.crafts * result.amount * (1 + productivity),
      );
    }
  }
  for (const input of inputs) addRate(traffic, input.name, input.rate);
  return [...traffic].map(([name, rate]) =>
    buildTransportEntry(name, rate, inputs, belt, inputStackSize, outputStackSize),
  );
}

function validateExternalInputs(ordered, normalizedInputs) {
  const producedItems = new Set(ordered.map((unit) => unit.results[0].name));
  const consumedItems = new Set(
    ordered.flatMap((unit) => unit.ingredients.map((item) => item.name)),
  );
  for (const input of normalizedInputs) {
    if (producedItems.has(input.name) || !consumedItems.has(input.name))
      throw new Error(`Invalid external input: ${input.name}.`);
  }
}

function machinesPerSection(groups) {
  return groups.reduce((sum, group) => sum + group.required, 0);
}

// Size and place only the candidate's columns and buses. The full blueprint
// is built once, after selecting the smallest feasible number of pipe networks.
function routeProduction(steps, traffic, outputStackSize, layout, fixed) {
  const pipes = traffic.filter((entry) => entry.type === "fluid");
  const minimum = Math.max(1, ...pipes.map((pipe) => pipe.lanes));
  const capacityFor = (unit) => craftingCapacity(recipeById[unit.recipe], unit.factory, outputStackSize);
  function candidate(sections) {
    const issues = [];
    const routing = routeBelts(steps, traffic, sections, capacityFor, MAX_MACHINES);
    const units = steps.map((unit) => sizeUnit(unit, routing, issues));
    const machineCount = units.reduce((sum, unit) => sum + unit.count, 0);
    return { sections, transport: routing.transport, units, machineCount, issues };
  }
  const first = candidate(minimum);
  if (!pipes.length || first.machineCount > MAX_MACHINES) return first;
  if (first.issues.length && (!fixed || minimum === 1)) return first;

  const maxSections = Math.min(
    Math.floor(MAX_MACHINES / steps.length),
    ...steps.map((unit) => Number(unit.count) || MAX_MACHINES),
  );
  for (let n = minimum; n <= maxSections; n++) {
    const plan = n === minimum ? first : candidate(n);
    if (plan.issues.length || plan.machineCount > MAX_MACHINES) continue;
    if (fitsPipeExtent({ ...layout, ...plan })) return plan;
  }
  if (first.issues.length) {
    const pipe = pipes.find((entry) => entry.lanes === minimum);
    first.issues.push(
      `${title(pipe.name)} needs ${formatRate(pipe.rate)}/min at ${formatRate(PIPE_RATE)}/min per pipe. Fixed machine counts cannot be split across ${minimum} or more parallel sections.`,
    );
  } else {
    first.issues.push(`The pipe network exceeds ${MAX_PIPE_EXTENT} tiles. Use compact layout or reduce the target.`);
  }
  return first;
}

function sizeUnit(unit, routing, issues) {
  const { sections, groups } = routing;
  const recipe = recipeById[unit.recipe];
  const machine = MACHINES[unit.factory];
  const beltGroups = groups.get(unit.recipe);
  const perSectionRequired = machinesPerSection(beltGroups);
  const required = perSectionRequired * sections;
  const isAuto = unit.count === undefined || unit.count === "";
  let count = isAuto ? required : Number(unit.count);
  if (isAuto && count > MAX_MACHINES) {
    issues.push(
      `${recipe.name} needs ${required} ${machine.name.toLowerCase()} machines (maximum ${MAX_MACHINES}). Reduce the target or use faster machines or belts.`,
    );
    count = MAX_MACHINES;
  } else if (!Number.isInteger(count) || count < 1 || count > MAX_MACHINES) {
    issues.push(
      `Machine count for ${recipe.name} must be a whole number between 1 and ${MAX_MACHINES}.`,
    );
    count = Math.min(required, MAX_MACHINES);
  } else if (count < required) {
    const detail = sections > 1 ? ` (${perSectionRequired} per section across ${sections} sections)` : "";
    issues.push(
      `${recipe.name} needs at least ${required} ${machine.name.toLowerCase()} machines${detail} for this target.`,
    );
  }
  return {
    ...unit,
    count,
    required,
    perSectionRequired,
    beltGroups,
    sectionCounts: count >= sections ? splitCount(count, sections) : undefined,
    utilization: (unit.crafts * recipe.time) / (machine.speed * 60 * count),
  };
}

function checkInputLimitIssues(
  normalizedInputs,
  inputLimits,
  { rateUnit, belt, inputStackSize },
  issues,
) {
  for (const input of normalizedInputs) {
    const raw = inputLimits?.[input.name];
    if (raw === undefined || raw === "") continue;
    const scale =
      input.type === "fluid"
        ? fluidRateScale(rateUnit)
        : rateScale(rateUnit, belt, inputStackSize);
    const limit = numericRate(raw) * scale;
    if (!Number.isFinite(limit) || limit < 0) {
      issues.push(
        `Supply limit for ${title(input.name)} must be 0 or greater.`,
      );
      continue;
    }
    if (rateExceeds(input.rate, limit))
      issues.push(
        `${title(input.name)} needs ${formatRate(input.rate)}/min, but only ${formatRate(limit)}/min is available.`,
      );
  }
}

const STACK_RESEARCH_NAMES = [
  "",
  "",
  "Stack inserter",
  "Transport belt capacity 1",
  "Transport belt capacity 2",
];

function buildPlanWarnings({
  sections,
  belt,
  hasFluids,
  inputStackSize,
  outputStackSize,
}) {
  const stackBudgetNote =
    outputStackSize > 1 ? `, ${90 * outputStackSize} for stack outputs` : "";
  const warnings = [
    `Sizing includes conservative inserter budgets (90 items/min for fast, 45 for long-handed${stackBudgetNote}). Normal quality, no modules. Actual belt loading can affect throughput; verify the line in Factorio.`,
  ];
  if (sections > 1) {
    warnings.push(
      `Split into ${sections} parallel sections to keep pipes within capacity and the ${MAX_PIPE_EXTENT}-tile reach limit. Feed each section's west entrances at 1/${sections} of the total rate.`,
    );
  }
  if (hasFluids) {
    warnings.push(
      "Fluid ingredients are supplied by pipe (budgeted at 1,200 fluid/s per pipe). Connect each marked fluid pipe entrance.",
    );
  }
  if (belt === "turbo-transport-belt") {
    warnings.push("Green belts require Turbo transport belt research.");
  }
  if (inputStackSize > 1) {
    warnings.push(
      `Supply every external input in stacks of at least ${inputStackSize} items. The blueprint does not stack incoming supplies.`,
    );
  }
  if (outputStackSize > 1) {
    warnings.push(
      `Stack inserters load all machine outputs, including intermediates, in batches of ${outputStackSize}. Requires ${STACK_RESEARCH_NAMES[outputStackSize]} research or higher. Allow time for full batches at startup.`,
    );
  }
  return warnings;
}

export function finishPlan(units, inputs, outputs, config = {}) {
  const validated = units.map((unit) => validateUnit(unit, config));
  return buildPlan(validated, inputs, outputs, config, true);
}

function buildPlan(units, inputs, outputs, config, fixed) {
  const { belt, rateUnit, inputStackSize, outputStackSize } = transportSettings(config);
  const layoutMode = config.layoutMode ?? DEFAULT_CONFIG.layoutMode;
  if (!["standard", "compact"].includes(layoutMode))
    throw new Error("Choose a standard or compact layout.");
  const maxMachines = Number(config.maxMachines ?? 200);
  const steps = orderedUnits(units);
  if (!Array.isArray(outputs) || !outputs.length)
    throw new Error("Add at least one output target.");
  const normalizedInputs = inputs.map(normalizeInput);
  validateExternalInputs(steps, normalizedInputs);
  if (!steps.length) throw new Error("Add at least one production step.");
  const traffic = computeTransport(steps, normalizedInputs, belt, inputStackSize, outputStackSize);
  const layout = { inputs: normalizedInputs, outputs, layoutMode };
  const { transport, sections, units: ordered, machineCount, issues } =
    routeProduction(steps, traffic, outputStackSize, layout, fixed);
  const bottlenecks = transport
    .filter((entry) => entry.type === "fluid" && entry.lanes > 1)
    .sort((a, b) => b.rate - a.rate);
  if (!Number.isInteger(maxMachines) || maxMachines < 1 || maxMachines > MAX_MACHINES)
    issues.push(`Machine budget must be a whole number between 1 and ${MAX_MACHINES}.`);
  if (machineCount > maxMachines)
    issues.push(
      sections > 1
        ? `This line needs ${machineCount} machines across ${sections} parallel sections; your budget is ${maxMachines}. Reduce the target, use a faster belt, or increase the budget.`
        : `This line needs ${machineCount} machines; your budget is ${maxMachines}. Reduce the target or increase the budget.`,
    );
  checkInputLimitIssues(
    normalizedInputs,
    config.inputLimits,
    { rateUnit, belt, inputStackSize },
    issues,
  );
  const hasFluids = normalizedInputs.some((input) => input.type === "fluid");
  const warnings = buildPlanWarnings({
    sections,
    belt,
    hasFluids,
    inputStackSize,
    outputStackSize,
  });
  return {
    units: ordered,
    inputs: normalizedInputs,
    outputs,
    machineCount,
    belt,
    inputStackSize,
    outputStackSize,
    transport,
    sections,
    bottlenecks,
    layoutMode,
    issues,
    warnings,
  };
}

export function planProduction(config) {
  const { belt, rateUnit, outputStackSize, spaceAge } = transportSettings(config);
  const effectiveConfig = { ...config, spaceAge };
  if (
    !Array.isArray(config.outputs) ||
    !config.outputs.length ||
    config.outputs.length > MAX_OUTPUTS
  )
    throw new Error(`Choose between 1 and ${MAX_OUTPUTS} output targets.`);
  if (!MACHINES[config.assembler]?.categories?.includes("crafting"))
    throw new Error("Choose an assembling machine tier.");
  const demand = new Map(),
    factories = new Map(),
    external = new Map(),
    targets = new Map();
  const supplied = new Set(config.externalItems || []);
  if (!config.fromOre)
    ["iron-plate", "copper-plate", "steel-plate", "stone-brick"].forEach(
      (item) => supplied.add(item),
    );

  function requireItem(name, rate, stack = new Set(), isTarget = false) {
    const recipe = recipeById[name];
    const build =
      isTarget ||
      targets.has(name) ||
      (config.intermediates && recipe && !supplied.has(name));
    if (!build) {
      addRate(external, name, rate);
      return;
    }
    if (!recipe)
      throw new Error(`${title(name)} is not in the supported recipe catalog.`);
    if (stack.has(name)) throw new Error(`Recipe cycle at ${recipe.name}.`);
    const factory = factoryFor(recipe, effectiveConfig);
    const machine = MACHINES[factory];
    if (machine?.spaceAge && !spaceAge)
      throw new Error(`Enable Space Age to use ${machine.name}.`);
    if (!machine || !canCraft(machine, recipe))
      throw new Error(`Select a compatible machine for ${recipe.name}.`);
    const crafts = rate /
      (recipe.results[0].amount * (1 + productivityFor(recipe, factory)));
    addRate(demand, name, crafts);
    factories.set(name, factory);
    const next = new Set(stack).add(name);
    for (const ingredient of recipe.ingredients)
      requireItem(ingredient.name, crafts * ingredient.amount, next);
  }
  for (const output of config.outputs) {
    if (!output || !Object.hasOwn(recipeById, output.recipe))
      throw new Error("Choose an output from the supported recipe catalog.");
    const rate = positive(numericRate(output.rate) * rateScale(rateUnit, belt, outputStackSize), "Output rate (items/min)");
    addRate(targets, output.recipe, rate);
  }
  for (const [name, rate] of targets)
    positive(rate, `Output rate for ${title(name)} (items/min)`);
  // A requested output that is also an intermediate must be produced locally.
  for (const item of targets.keys()) supplied.delete(item);
  for (const [name, rate] of targets) requireItem(name, rate, new Set(), true);
  const externalInputs = [...external].map(([name, rate]) =>
    normalizeInput({ name, rate }),
  );
  const units = [...demand].map(([recipe, crafts]) => ({
    recipe,
    crafts,
    factory: factories.get(recipe),
    ingredients: recipeById[recipe].ingredients,
    results: recipeById[recipe].results,
    count: config.machineOverrides?.[recipe]?.count,
  }));
  return buildPlan(
    units,
    externalInputs,
    [...targets].map(([name, rate]) => ({ name, rate })),
    effectiveConfig,
    false,
  );
}
