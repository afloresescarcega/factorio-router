import {
  MACHINES,
  RECIPES,
  fluidIngredients,
  solidIngredients,
} from "./recipeCatalog.js";
import { BELTS, DEFAULT_CONFIG, planProduction } from "./planner.js";
import {
  createLayout,
  entitySize,
  fluidMachineDirection,
  machineGeometry,
} from "./layout.js";
import { encodeBlueprint, decodeBlueprint } from "./blueprintFactory.js";
import { validateBlueprintString } from "../validator/validate.mjs";

const vector = { 0: [0, -1], 4: [1, 0], 8: [0, 1], 12: [-1, 0] };
const opposite = (direction) => (direction + 8) % 16;
const rotateOffset = ([px, py], direction) => {
  if (direction === 4) return [-py, px];
  if (direction === 8) return [-px, -py];
  if (direction === 12) return [py, -px];
  return [px, py];
};
const isPipe = (entity) =>
  entity && (entity.name === "pipe" || entity.name === "pipe-to-ground");
const PIPE_UNDERGROUND_REACH = 10;
// Base Factorio 2.0.72 input fluid-box connections (direction, local offset).
const MACHINE_FLUID_INPUTS = {
  "assembling-machine-2": [{ direction: 0, position: [0, -1] }],
  "assembling-machine-3": [{ direction: 0, position: [0, -1] }],
  "chemical-plant": [
    { direction: 0, position: [-1, -1] },
    { direction: 0, position: [1, -1] },
  ],
  "electromagnetic-plant": [{ direction: 12, position: [-1.5, 0.5] }],
};
const key = (x, y) => `${x},${y}`;
const build = (patch, options) =>
  createLayout(planProduction({ ...DEFAULT_CONFIG, ...patch }), options);
const undergroundReach = {
  "underground-belt": 5,
  "fast-underground-belt": 7,
  "express-underground-belt": 9,
  "turbo-underground-belt": 11,
};
const isTransport = (entity) =>
  entity && (entity.name.includes("belt") || entity.name.endsWith("splitter"));

function measuredFootprint(layout) {
  const edges = layout.blueprint.blueprint.entities.map((entity) => {
    const [width, height] = entitySize(entity);
    return {
      left: entity.position.x - width / 2,
      right: entity.position.x + width / 2,
      top: entity.position.y - height / 2,
      bottom: entity.position.y + height / 2,
    };
  });
  const width =
    Math.max(...edges.map((edge) => edge.right)) -
    Math.min(...edges.map((edge) => edge.left));
  const height =
    Math.max(...edges.map((edge) => edge.bottom)) -
    Math.min(...edges.map((edge) => edge.top));
  return { width, height, area: width * height };
}
const footprint = (layout) => measuredFootprint(layout).area;

function machineCounts(layout) {
  return layout.blueprint.blueprint.entities
    .filter((entity) => MACHINES[entity.name])
    .reduce((counts, entity) => {
      const id = `${entity.name}:${entity.recipe || "smelting"}`;
      counts[id] = (counts[id] || 0) + 1;
      return counts;
    }, {});
}

function inspect(layout) {
  expect(layout.footprint).toEqual(measuredFootprint(layout));
  const entities = layout.blueprint.blueprint.entities;
  const tiles = new Map();
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const entity of entities) {
    const [w, h] = entitySize(entity);
    const { x, y } = entity.position;
    expect(Number.isInteger(x - w / 2)).toBe(true);
    expect(Number.isInteger(y - h / 2)).toBe(true);
    minX = Math.min(minX, x - w / 2);
    maxX = Math.max(maxX, x + w / 2);
    minY = Math.min(minY, y - h / 2);
    maxY = Math.max(maxY, y + h / 2);
    for (let dx = 0; dx < w; dx++)
      for (let dy = 0; dy < h; dy++) {
        const tile = key(x - w / 2 + dx + 0.5, y - h / 2 + dy + 0.5);
        expect(tiles.has(tile), `collision at ${tile}`).toBe(false);
        tiles.set(tile, entity);
      }
  }
  // E2: Preview bounds strictly enclose all entities.
  expect(layout.bounds.left).toBeLessThan(minX);
  expect(layout.bounds.right).toBeGreaterThan(maxX);
  expect(layout.bounds.top).toBeLessThan(minY);
  expect(layout.bounds.bottom).toBeGreaterThan(maxY);
  // Build a directed transport graph from the exported entities alone.
  const next = new Map(),
    pairedOutputs = new Set();
  for (const entity of entities.filter(isTransport)) {
    const [dx, dy] = vector[entity.direction];
    const { x, y } = entity.position;
    let destinations;
    if (entity.type === "input") {
      const matches = [];
      for (
        let distance = 1;
        distance <= undergroundReach[entity.name];
        distance++
      ) {
        const target = tiles.get(key(x + dx * distance, y + dy * distance));
        if (
          target?.type === "output" &&
          target.direction === entity.direction &&
          target.name === entity.name
        ) {
          matches.push(target);
          break;
        }
      }
      expect(matches, `unpaired underground ${x},${y}`).toHaveLength(1);
      expect(
        pairedOutputs.has(matches[0].entity_number),
        `underground output paired twice at ${x},${y}`,
      ).toBe(false);
      pairedOutputs.add(matches[0].entity_number);
      destinations = matches;
    } else if (entity.name.endsWith("splitter")) {
      destinations = [
        tiles.get(key(x + dx - dy * 0.5, y + dy + dx * 0.5)),
        tiles.get(key(x + dx + dy * 0.5, y + dy - dx * 0.5)),
      ];
    } else destinations = [tiles.get(key(x + dx, y + dy))];
    next.set(
      entity.entity_number,
      destinations.filter(
        (e) =>
          isTransport(e) &&
          e.direction !== (entity.direction + 8) % 16,
      ),
    );
  }
  for (const entity of entities.filter((e) => e.type === "output"))
    expect(
      pairedOutputs.has(entity.entity_number),
      `unpaired underground output ${entity.entity_number}`,
    ).toBe(true);
  function reachable(starts) {
    const seen = new Set(),
      queue = [...starts];
    while (queue.length) {
      const entity = queue.pop();
      if (!entity || seen.has(entity.entity_number)) continue;
      seen.add(entity.entity_number);
      queue.push(...(next.get(entity.entity_number) || []));
    }
    return seen;
  }
  const sectionCount = layout.sections ?? 1;
  const sectionOfY = (y) => {
    if (sectionCount <= 1) return 1;
    const match = layout.sectionBounds.find(
      (band) => y >= band.top - 0.5 && y <= band.bottom + 0.5,
    );
    expect(match, `entity at y=${y} outside all section bounds`).toBeDefined();
    return match.section;
  };
  const inputsByKey = new Map();
  const addSource = (section, item, belt, entity) => {
    const mapKey = `${section}:${item}:${belt}`;
    const starts = inputsByKey.get(mapKey) || [];
    starts.push(entity);
    inputsByKey.set(mapKey, starts);
  };
  for (const annotation of layout.annotations.filter(
    (a) => a.kind === "input" && !a.fluid,
  )) {
    const input = tiles.get(key(annotation.x + 0.5, annotation.y + 0.5));
    expect(isTransport(input), `missing input ${annotation.item}`).toBe(true);
    addSource(annotation.section ?? 1, annotation.item, annotation.belt ?? 1, input);
  }
  const requiredPickups = [];
  for (const entity of entities.filter((e) => e.name.includes("inserter"))) {
    const [dx, dy] = vector[entity.direction];
    const reach = entity.name === "long-handed-inserter" ? 2 : 1;
    const pickup = tiles.get(
      key(entity.position.x + dx * reach, entity.position.y + dy * reach),
    );
    const drop = tiles.get(
      key(entity.position.x - dx * reach, entity.position.y - dy * reach),
    );
    expect(
      pickup,
      `missing inserter pickup ${entity.entity_number}`,
    ).toBeDefined();
    expect(drop, `missing inserter drop ${entity.entity_number}`).toBeDefined();
    const machine = MACHINES[pickup.name] ? pickup : drop;
    const section = sectionOfY(machine.position.y);
    const column = layout.annotations.find(
      (a) =>
        a.kind === "machine" &&
        (a.section ?? 1) === section &&
        a.x + 0.5 === machine.position.x,
    );
    expect(column).toBeDefined();
    const recipe = column.item;
    if (machine === pickup) {
      addSource(section, recipe, column.routes[recipe] + 1, drop);
    } else {
      const data = RECIPES.find((r) => r.id === recipe);
      const solids = solidIngredients(data);
      let index;
      if (entity.position.y > machine.position.y + 1) index = 3;
      else if (entity.position.x > machine.position.x) index = 2;
      else index = reach === 2 ? 1 : 0;
      const item = solids[index].name;
      requiredPickups.push({ section, item, belt: column.routes[item] + 1, pickup });
    }
  }
  for (const { section, item, belt } of requiredPickups)
    expect(
      inputsByKey.has(`${section}:${item}:${belt}`),
      `missing material source ${item} belt ${belt} in section ${section}`,
    ).toBe(true);
  for (const [sourceKey, starts] of inputsByKey) {
    const [sectionStr, item, beltStr] = sourceKey.split(":");
    const belt = Number(beltStr);
    const section = Number(sectionStr);
    // Each producer must deliver within its own section, including every
    // wrapped producer column, and never cross-contaminate another section.
    for (const start of starts) {
      const reachableTiles = reachable([start]);
      for (const required of requiredPickups)
        expect(
          reachableTiles.has(required.pickup.entity_number),
          `section ${section} ${item} from ${start.entity_number} route to section ${required.section} ${required.item}`,
        ).toBe(required.section === section && required.item === item && required.belt === belt);
      for (const output of layout.annotations.filter((a) => a.kind === "output")) {
        const exit = tiles.get(key(output.x + 0.5, output.y + 0.5));
        expect(isTransport(exit), `missing output ${output.item}`).toBe(true);
        const outputSection = output.section ?? 1;
        expect(
          reachableTiles.has(exit.entity_number),
          `section ${section} ${item} from ${start.entity_number} route to section ${outputSection} final output ${output.item}`,
        ).toBe(outputSection === section && output.item === item && (output.belt ?? 1) === belt);
      }
    }
  }
  // Reconstruct the undirected fluid pipe graph from exported entities alone.
  const pipeEntities = entities.filter(isPipe);
  const pipeNeighbors = new Map(pipeEntities.map((p) => [p.entity_number, []]));
  const aboveGroundDirs = (entity) =>
    entity.name === "pipe" ? [0, 4, 8, 12] : [entity.direction ?? 0];
  const pairedPipes = new Set();
  for (const entity of pipeEntities) {
    const { x, y } = entity.position;
    for (const dir of aboveGroundDirs(entity)) {
      const [dx, dy] = vector[dir];
      const neighbor = tiles.get(key(x + dx, y + dy));
      if (isPipe(neighbor) && aboveGroundDirs(neighbor).includes(opposite(dir)))
        pipeNeighbors.get(entity.entity_number).push(neighbor.entity_number);
    }
    if (entity.name === "pipe-to-ground") {
      const underDir = opposite(entity.direction ?? 0);
      const [dx, dy] = vector[underDir];
      let match = null;
      for (let dist = 1; dist <= PIPE_UNDERGROUND_REACH; dist++) {
        const target = tiles.get(key(x + dx * dist, y + dy * dist));
        if (target?.name !== "pipe-to-ground") continue;
        if ((target.direction ?? 0) === underDir) {
          match = target;
          break;
        }
        if ((target.direction ?? 0) === (entity.direction ?? 0)) break;
      }
      expect(match, `unpaired pipe-to-ground at ${x},${y}`).not.toBeNull();
      pipeNeighbors.get(entity.entity_number).push(match.entity_number);
      pairedPipes.add(match.entity_number);
    }
  }
  for (const entity of pipeEntities.filter((e) => e.name === "pipe-to-ground"))
    expect(
      pairedPipes.has(entity.entity_number),
      `pipe-to-ground not symmetrically paired at ${entity.position.x},${entity.position.y}`,
    ).toBe(true);
  const fluidInputsByKey = new Map();
  for (const annotation of layout.annotations.filter(
    (a) => a.kind === "input" && a.fluid,
  )) {
    const entry = tiles.get(key(annotation.x + 0.5, annotation.y + 0.5));
    expect(isPipe(entry), `missing fluid pipe input ${annotation.item}`).toBe(true);
    fluidInputsByKey.set(`${annotation.section ?? 1}:${annotation.item}`, entry);
  }
  const requiredFluidPorts = [];
  for (const machine of entities.filter((e) => MACHINES[e.name])) {
    const recipe = RECIPES.find((r) => r.id === machine.recipe);
    const fluids = fluidIngredients(recipe);
    if (!fluids.length) continue;
    const specs = MACHINE_FLUID_INPUTS[machine.name];
    expect(specs, `machine ${machine.name} has no fluid input boxes`).toBeDefined();
    const dir = machine.direction ?? 0;
    fluids.forEach((fluid, fluidIndex) => {
      const spec = specs[fluidIndex];
      expect(
        spec,
        `machine ${machine.name} has no fluid input box ${fluidIndex}`,
      ).toBeDefined();
      const [rpx, rpy] = rotateOffset(spec.position, dir);
      const portDir = (spec.direction + dir) % 16;
      const [dx, dy] = vector[portDir];
      const pipeTile = tiles.get(
        key(machine.position.x + rpx + dx, machine.position.y + rpy + dy),
      );
      expect(
        isPipe(pipeTile) && aboveGroundDirs(pipeTile).includes(opposite(portDir)),
        `missing connected pipe for ${machine.name} (${machine.recipe}, ${fluid.name}) at ${machine.position.x},${machine.position.y}`,
      ).toBe(true);
      requiredFluidPorts.push({
        section: sectionOfY(machine.position.y),
        fluid: fluid.name,
        pipe: pipeTile,
      });
    });
  }
  const pipeReachable = (start) => {
    const seen = new Set(),
      queue = [start.entity_number];
    while (queue.length) {
      const id = queue.pop();
      if (seen.has(id)) continue;
      seen.add(id);
      queue.push(...(pipeNeighbors.get(id) || []));
    }
    return seen;
  };
  for (const { section, fluid } of requiredFluidPorts)
    expect(
      fluidInputsByKey.has(`${section}:${fluid}`),
      `missing fluid source ${fluid} in section ${section}`,
    ).toBe(true);
  for (const [fluidKey, start] of fluidInputsByKey) {
    const [sectionStr, fluid] = fluidKey.split(":");
    const section = Number(sectionStr);
    const network = pipeReachable(start);
    const xs = [...network].map((id) => entities[id - 1].position.x);
    const ys = [...network].map((id) => entities[id - 1].position.y);
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThanOrEqual(320);
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThanOrEqual(320);
    for (const port of requiredFluidPorts)
      expect(
        network.has(port.pipe.entity_number),
        `section ${section} fluid ${fluid} route to section ${port.section} ${port.fluid}`,
      ).toBe(port.section === section && port.fluid === fluid);
  }
  const poles = entities.filter((e) => e.name === "medium-electric-pole");
  expect(poles.length).toBeGreaterThanOrEqual(2);
  for (const powered of entities.filter(
    (e) => e.name.includes("inserter") || MACHINES[e.name],
  )) {
    const [w, h] = entitySize(powered);
    expect(
      poles.some(
        (pole) =>
          Math.abs(pole.position.x - powered.position.x) < 3.5 + w / 2 &&
          Math.abs(pole.position.y - powered.position.y) < 3.5 + h / 2,
      ),
      `unpowered entity ${powered.entity_number}`,
    ).toBe(true);
  }
  const connected = new Set([poles[0].entity_number]);
  const neighbors = new Map(poles.map((pole) => [pole.entity_number, []]));
  for (const [a, portA, b, portB] of layout.blueprint.blueprint.wires) {
      expect([portA, portB]).toEqual([5, 5]);
      const source = entities[a - 1],
        target = entities[b - 1];
      expect(source?.name).toBe("medium-electric-pole");
      expect(target?.name).toBe("medium-electric-pole");
      expect(
        Math.hypot(
          source.position.x - target.position.x,
          source.position.y - target.position.y,
        ),
      ).toBeLessThanOrEqual(9);
      neighbors.get(a).push(b);
      neighbors.get(b).push(a);
  }
  // D6: Factorio hardware cap of 5 copper wire connections per pole.
  for (const [poleId, connectedPoles] of neighbors) {
    expect(
      connectedPoles.length,
      `pole ${poleId} exceeds 5 copper wires`,
    ).toBeLessThanOrEqual(5);
  }
  const queue = [...connected];
  while (queue.length) {
    for (const neighbor of neighbors.get(queue.pop())) {
      if (connected.has(neighbor)) continue;
      connected.add(neighbor);
      queue.push(neighbor);
    }
  }
  expect(connected.size).toBe(poles.length);
}

// Count actual opposing side-loads onto eastbound belts in the encoded blueprint.
function twoSidedMerges(blueprint, belt) {
  const tiles = new Map(blueprint.entities.filter((e) => e.name === belt)
    .map(({ position: { x, y }, direction }) => [key(x, y), direction]));
  return blueprint.entities.filter(({ position: { x, y }, name, direction }) =>
    name === belt && direction === 4 &&
    tiles.get(key(x, y - 1)) === 8 && tiles.get(key(x, y + 1)) === 0,
  );
}

test.each(["standard", "compact"])("%s fills both lanes without overloading any cable pickup column", (layoutMode) => {
  const layout = build({ layoutMode, outputs: [{ recipe: "copper-cable", rate: 900 }] });
  const encoded = encodeBlueprint(layout.blueprint);
  expect(validateBlueprintString(encoded)).toEqual({ ok: true, errors: [] });
  const { blueprint } = decodeBlueprint(encoded);
  const columns = layout.annotations.filter((a) => a.kind === "machine");
  expect(columns.map((a) => a.count)).toEqual([5, 5]);
  expect(twoSidedMerges(blueprint, "transport-belt")).toHaveLength(2);
  expect(layout.annotations.filter((a) => a.kind === "output")).toHaveLength(1);
  inspect(layout);
});

test.each(["standard", "compact"])("%s doubles only the saturated iron feed and keeps one gear exit", (layoutMode) => {
  const layout = build({ layoutMode, outputs: [{ recipe: "iron-gear-wheel", rate: 900 }] });
  expect(layout.sections).toBe(1);
  const entrances = layout.annotations.filter((a) => a.kind === "input");
  expect(entrances.map((a) => [a.item, a.belt, a.rate])).toEqual([
    ["iron-plate", 1, 900], ["iron-plate", 2, 900],
  ]);
  expect(layout.annotations.filter((a) => a.kind === "output")).toHaveLength(1);
  expect(layout.blueprint.blueprint.description).toContain("Iron plate (belt 2)");
  inspect(layout);
});

test("compact advanced circuits share one cable belt and pack tighter than the two-section layout", () => {
  const layout = build({
    layoutMode: "compact", fromOre: true, spaceAge: true, belt: "turbo-transport-belt",
    rateUnit: "items/s", outputs: [{ recipe: "advanced-circuit", rate: 4 }],
  });
  expect(layout.sections).toBe(1);
  expect(layout.annotations.filter((a) => a.kind === "input")).toHaveLength(4);
  expect(layout.annotations.filter((a) => a.kind === "output")).toHaveLength(1);
  expect(twoSidedMerges(layout.blueprint.blueprint, "turbo-transport-belt")).toHaveLength(2);
  expect(footprint(layout)).toBeLessThan(56 * 131 * 0.8);
  inspect(layout);
});

test("complex multi-output line has reachable, isolated routes and connected power", () => {
  const layout = build({
    outputs: [
      { recipe: "logistic-science-pack", rate: 20 },
      { recipe: "automation-science-pack", rate: 20 },
      { recipe: "electronic-circuit", rate: 15 },
    ],
    fromOre: true,
  });
  expect(
    layout.annotations.filter((a) => a.kind === "input").length,
  ).toBeGreaterThan(1);
  inspect(layout);
  const encoded = encodeBlueprint(layout.blueprint);
  expect(validateBlueprintString(encoded)).toEqual({ ok: true, errors: [] });
  expect(decodeBlueprint(encoded)).toEqual(layout.blueprint);
});

test("every catalog recipe exports without overlap, missing routes or invalid names", () => {
  for (const recipe of RECIPES) {
    const layout = build({
      outputs: [{ recipe: recipe.id, rate: 1 }],
      fromOre: true,
    });
    inspect(layout);
    expect(
      validateBlueprintString(encodeBlueprint(layout.blueprint)),
      recipe.id,
    ).toEqual({ ok: true, errors: [] });
  }
}, 30000);

test("every electronics recipe exports on the electromagnetic plant", () => {
  for (const recipe of RECIPES.filter(
    (entry) =>
      entry.category === "electronics" ||
      entry.category === "electronics-with-fluid",
  )) {
    const layout = build({
      spaceAge: true,
      electronicsMachine: "electromagnetic-plant",
      assembler: "assembling-machine-2",
      outputs: [{ recipe: recipe.id, rate: 1 }],
      fromOre: true,
    });
    expect(
      layout.blueprint.blueprint.entities.some(
        (entity) => entity.name === "electromagnetic-plant",
      ),
      recipe.id,
    ).toBe(true);
    inspect(layout);
    expect(
      validateBlueprintString(encodeBlueprint(layout.blueprint)),
      recipe.id,
    ).toEqual({ ok: true, errors: [] });
  }
});

test.each(["standard", "compact"])(
  "%s processing-unit layouts connect sulfuric-acid pipes on assemblers and electromagnetic plants",
  (layoutMode) => {
    const scenarios = [
      {
        assembler: "assembling-machine-2",
        belt: "express-transport-belt",
        outputs: [{ recipe: "processing-unit", rate: 15 }],
        fromOre: true,
      },
      {
        assembler: "assembling-machine-3",
        belt: "express-transport-belt",
        outputs: [{ recipe: "processing-unit", rate: 30 }],
        machineOverrides: { "processing-unit": { count: 16 } },
        intermediates: false,
      },
      {
        spaceAge: true,
        electronicsMachine: "electromagnetic-plant",
        belt: "turbo-transport-belt",
        inputStackSize: 2,
        outputStackSize: 2,
        outputs: [
          { recipe: "processing-unit", rate: 30 },
          { recipe: "advanced-circuit", rate: 30 },
        ],
        fromOre: true,
      },
    ];
    for (const scenario of scenarios) {
      const layout = build({ ...scenario, layoutMode });
      const entities = layout.blueprint.blueprint.entities;
      expect(entities.some((e) => e.name === "pipe")).toBe(true);
      expect(entities.some((e) => e.name === "pipe-to-ground")).toBe(true);
      const puMachines = entities.filter((e) => e.recipe === "processing-unit");
      expect(puMachines.length).toBeGreaterThan(0);
      for (const machine of puMachines) {
        expect(machine.direction).toBe(fluidMachineDirection(machine.name));
      }
      expect(
        layout.annotations.some(
          (a) => a.kind === "input" && a.fluid && a.item === "sulfuric-acid",
        ),
      ).toBe(true);
      expect(layout.blueprint.blueprint.description).toMatch(
        /Sulfuric acid \(pipe\)/,
      );
      inspect(layout);
      expect(validateBlueprintString(encodeBlueprint(layout.blueprint))).toEqual({
        ok: true,
        errors: [],
      });
    }
  },
);

test.each(["standard", "compact"])(
  "%s chemical plants route petroleum gas separately from sulfuric acid in multi-fluid and wrapped lines",
  (layoutMode) => {
    const scenarios = [
      {
        outputs: [{ recipe: "plastic-bar", rate: 90 }],
        machineOverrides: { "plastic-bar": { count: 16 } },
        belt: "fast-transport-belt",
      },
      {
        assembler: "assembling-machine-2",
        belt: "express-transport-belt",
        outputs: [{ recipe: "processing-unit", rate: 15 }],
        machineOverrides: { "plastic-bar": { count: 5 } },
        fromOre: true,
      },
      {
        spaceAge: true,
        electronicsMachine: "electromagnetic-plant",
        belt: "turbo-transport-belt",
        inputStackSize: 2,
        outputStackSize: 2,
        outputs: [{ recipe: "processing-unit", rate: 30 }],
        fromOre: true,
      },
    ];
    for (const scenario of scenarios) {
      const layout = build({ ...scenario, layoutMode });
      const entities = layout.blueprint.blueprint.entities;
      const chemPlants = entities.filter((e) => e.name === "chemical-plant");
      expect(chemPlants.length).toBeGreaterThan(0);
      for (const plant of chemPlants) {
        expect(plant.recipe).toBe("plastic-bar");
        expect(plant.direction).toBe(fluidMachineDirection("chemical-plant"));
      }
      expect(
        layout.annotations.some(
          (a) => a.kind === "input" && a.fluid && a.item === "petroleum-gas",
        ),
      ).toBe(true);
      if (scenario.outputs.some((o) => o.recipe === "processing-unit")) {
        expect(
          layout.annotations.some(
            (a) => a.kind === "input" && a.fluid && a.item === "sulfuric-acid",
          ),
        ).toBe(true);
      }
      inspect(layout);
      expect(validateBlueprintString(encodeBlueprint(layout.blueprint))).toEqual({
        ok: true,
        errors: [],
      });
    }
  },
);

test.each(["standard", "compact"])(
  "%s mixed EM circuit and assembler gear line has connected transport and power",
  (layoutMode) => {
    const layout = build(
      {
        spaceAge: true,
        electronicsMachine: "electromagnetic-plant",
        assembler: "assembling-machine-1",
        intermediates: false,
        externalItems: ["iron-plate", "copper-cable"],
        outputs: [
          { recipe: "electronic-circuit", rate: 1 },
          { recipe: "iron-gear-wheel", rate: 1 },
        ],
      },
      { compact: layoutMode === "compact" },
    );
    const machines = layout.blueprint.blueprint.entities.filter(
      (entity) => MACHINES[entity.name],
    );
    expect(machines.some((entity) => entity.name === "electromagnetic-plant")).toBe(true);
    expect(machines.some((entity) => entity.name === "assembling-machine-1")).toBe(true);
    inspect(layout);
    expect(validateBlueprintString(encodeBlueprint(layout.blueprint))).toEqual({
      ok: true,
      errors: [],
    });
  },
);

test("wrapped columns retain all machine counts and connect every lane", () => {
  const layout = build({
    outputs: [{ recipe: "automation-science-pack", rate: 150 }],
    machineOverrides: { "automation-science-pack": { count: 30 } },
    belt: "express-transport-belt",
  });
  expect(
    layout.blueprint.blueprint.entities.filter(
      (e) => e.recipe === "automation-science-pack",
    ),
  ).toHaveLength(30);
  inspect(layout);
});

test("electric furnaces choose recipes from input and exports use 2.0 directions", () => {
  const layout = build({
    outputs: [{ recipe: "iron-plate", rate: 60 }],
    fromOre: true,
  });
  const furnace = layout.blueprint.blueprint.entities.find(
    (e) => e.name === "electric-furnace",
  );
  expect(furnace.recipe).toBeUndefined();
  for (const entity of layout.blueprint.blueprint.entities)
    if (entity.direction !== undefined)
      expect([0, 4, 8, 12]).toContain(entity.direction);
});

test.each(Object.keys(BELTS))(
  "compact %s layouts keep every catalog recipe connected and isolated",
  (belt) => {
    for (const recipe of RECIPES) {
      const config = {
        spaceAge: true,
        outputs: [{ recipe: recipe.id, rate: 1 }],
        belt,
        fromOre: true,
      };
      const layout = build(config, { compact: true });
      const standard = build(config);
      inspect(layout);
      expect(machineCounts(layout), recipe.id).toEqual(
        machineCounts(standard),
      );
      expect(footprint(layout), recipe.id).toBeLessThanOrEqual(footprint(standard));
      expect(
        validateBlueprintString(encodeBlueprint(layout.blueprint)),
        recipe.id,
      ).toEqual({ ok: true, errors: [] });
    }
  },
);

test.each(Object.keys(BELTS))(
  "compact %s wrapped columns connect all producers and all three ingredients",
  (belt) => {
    const config = {
      spaceAge: true,
      outputs: [
        { recipe: "splitter", rate: 10 },
        { recipe: "electronic-circuit", rate: 5 },
      ],
      machineOverrides: {
        "electronic-circuit": { count: 30 },
        splitter: { count: 30 },
        "copper-cable": { count: 25 },
      },
      belt,
      fromOre: true,
    };
    const layout = build(config, { compact: true });
    expect(machineCounts(layout)).toEqual(machineCounts(build(config)));
    for (const recipe of ["splitter", "electronic-circuit", "copper-cable"])
      expect(
        layout.annotations.filter(
          (annotation) =>
            annotation.kind === "machine" && annotation.item === recipe,
        ).length,
        `wrapped ${recipe}`,
      ).toBeGreaterThan(1);
    inspect(layout);
  },
);

// Reproduces the supplied blueprint without committing its encoded entity data.
const suppliedSplitterConfig = {
  outputs: [{ recipe: "splitter", rate: 84 }],
  assembler: "assembling-machine-3",
  belt: "express-transport-belt",
  fromOre: true,
};

test("compact layout substantially reduces the supplied splitter factory footprint", () => {
  const spacious = build(suppliedSplitterConfig);
  const compact = build(suppliedSplitterConfig, { compact: true });
  expect(machineCounts(compact)).toEqual(machineCounts(spacious));
  expect(
    Object.values(machineCounts(compact)).reduce((sum, count) => sum + count, 0),
  ).toBe(113);
  // Measure actual exported entity extents, independent of preview bounds.
  expect(footprint(compact)).toBeLessThan(footprint(spacious) * 0.75);
  expect(
    compact.blueprint.blueprint.entities.filter(isTransport).length,
  ).toBeLessThan(spacious.blueprint.blueprint.entities.filter(isTransport).length);
  inspect(compact);
  const encoded = encodeBlueprint(compact.blueprint);
  expect(validateBlueprintString(encoded)).toEqual({ ok: true, errors: [] });
  expect(decodeBlueprint(encoded)).toEqual(compact.blueprint);
});

test("compact mode is opt-in, deterministic, and does not mutate the plan", () => {
  const plan = planProduction({ ...DEFAULT_CONFIG, ...suppliedSplitterConfig });
  const original = structuredClone(plan);
  const spacious = createLayout(plan);
  const compact = createLayout(plan, { compact: true });
  expect(createLayout(plan, { compact: false })).toEqual(spacious);
  expect(createLayout(plan, { compact: true })).toEqual(compact);
  expect(createLayout(plan)).toEqual(spacious);
  expect(plan).toEqual(original);
});

test("compact mode rejects production plans with constraint issues and routes extra yellow belts within the splitter line", () => {
  const infeasible = planProduction({
    ...DEFAULT_CONFIG,
    ...suppliedSplitterConfig,
    maxMachines: 10,
  });
  expect(infeasible.issues.length).toBeGreaterThan(0);
  expect(() => createLayout(infeasible, { compact: true })).toThrow(
    infeasible.issues.join(" "),
  );

  const yellowPlan = planProduction({
    ...DEFAULT_CONFIG,
    ...suppliedSplitterConfig,
    belt: "transport-belt",
  });
  expect(yellowPlan.issues).toEqual([]);
  expect(yellowPlan.sections).toBe(1);
  const yellowCompact = createLayout(yellowPlan, { compact: true });
  const yellowStandard = createLayout(yellowPlan, { compact: false });
  expect(yellowCompact.sections).toBe(1);
  expect(footprint(yellowCompact)).toBeLessThan(footprint(yellowStandard));
  inspect(yellowCompact);
  inspect(yellowStandard);
  expect(
    validateBlueprintString(encodeBlueprint(yellowCompact.blueprint)),
  ).toEqual({ ok: true, errors: [] });
});

test("neighboring three-ingredient columns preserve their shared ingredient branches", () => {
  // Iron is the turret's east-side third input and the next machine's second
  // input. Their splitter branches must remain separate despite sharing a bus.
  const layout = build(
    {
      outputs: [
        { recipe: "gun-turret", rate: 1 },
        { recipe: "fast-inserter", rate: 1 },
      ],
      intermediates: false,
    },
    { compact: true },
  );
  expect(layout.annotations.filter((a) => a.kind === "machine")).toHaveLength(2);
  inspect(layout);
});

test("separate input and output materials safely share the same compact bus row", () => {
  const layout = build(
    {
      outputs: [{ recipe: "electronic-circuit", rate: 1 }],
      fromOre: true,
    },
    { compact: true },
  );
  const input = layout.annotations.find(
    (a) => a.kind === "input" && a.item === "iron-ore",
  );
  const output = layout.annotations.find(
    (a) => a.kind === "output" && a.item === "electronic-circuit",
  );
  expect(input.y).toBe(output.y);
  // The graph inspector checks both required routes and every forbidden final
  // output route, so row reuse cannot silently mix ore into the circuit exit.
  inspect(layout);
});

test.each(["standard", "compact"])("%s supports all catalog output targets with isolated routes and valid Space Age entities", (layoutMode) => {
  const config = {
    spaceAge: true,
    layoutMode, belt: "turbo-transport-belt", inputStackSize: 4, outputStackSize: 4,
    fromOre: true, outputs: RECIPES.map((recipe) => ({ recipe: recipe.id, rate: 0.01 })),
  };
  const layout = build(config);
  expect(layout.annotations.filter((a) => a.kind === "output")).toHaveLength(RECIPES.length);
  inspect(layout);
  const encoded = encodeBlueprint(layout.blueprint);
  expect(validateBlueprintString(encoded)).toEqual({ ok: true, errors: [] });
  expect(decodeBlueprint(encoded)).toEqual(layout.blueprint);
}, 30000);

test.each(["standard", "compact"])("%s stacked belts at the lane limit use stack inserters on every producer", (layoutMode) => {
  for (const belt of Object.keys(BELTS)) {
    for (const stackSize of [1, 2, 3, 4]) {
      const config = {
        spaceAge: true,
        belt, layoutMode, inputStackSize: stackSize, outputStackSize: stackSize,
        outputs: [{ recipe: "copper-cable", rate: BELTS[belt].laneRate * stackSize }],
      };
      const layout = build(config);
      inspect(layout);
      const entities = layout.blueprint.blueprint.entities;
      const machines = entities.filter((entity) => entity.recipe === "copper-cable");
      const outputInserters = machines.map((machine) => {
        const geometry = machineGeometry(machine.name);
        return entities.find(
          (entity) =>
            entity.position.x ===
              machine.position.x +
              geometry.outputInserter +
              0.5 -
              geometry.centerOffset &&
            entity.position.y === machine.position.y,
        );
      });
      for (const inserter of outputInserters) {
        expect(inserter.name).toBe(stackSize > 1 ? "stack-inserter" : "fast-inserter");
        expect(inserter.override_stack_size).toBe(stackSize > 1 ? stackSize : undefined);
        expect(inserter.direction).toBe(12);
      }
      expect(entities.filter((entity) => entity.name === "stack-inserter")).toHaveLength(stackSize > 1 ? machines.length : 0);
      expect(validateBlueprintString(encodeBlueprint(layout.blueprint))).toEqual({ ok: true, errors: [] });
    }
  }
}, 30000);

test("green stacked intermediates, furnaces, and three-ingredient machines keep every pickup connected", () => {
  for (const outputStackSize of [2, 3, 4]) {
    for (const recipe of RECIPES) {
      const layout = build({
        spaceAge: true,
        belt: "turbo-transport-belt", inputStackSize: 4, outputStackSize, fromOre: true,
        layoutMode: "compact", outputs: [{ recipe: recipe.id, rate: 1 }],
      });
      inspect(layout);
      const entities = layout.blueprint.blueprint.entities;
      expect(entities.filter((entity) => entity.name === "stack-inserter")).toHaveLength(entities.filter((entity) => MACHINES[entity.name]).length);
      expect(validateBlueprintString(encodeBlueprint(layout.blueprint))).toEqual({ ok: true, errors: [] });
    }
  }
}, 30000);

test.each(Object.keys(BELTS))(
  "compact %s mixed-output routes survive varied column heights and external supplies",
  (belt) => {
    const cases = [
      {
        outputs: ["gun-turret", "fast-inserter", "medium-electric-pole"],
        fromOre: true,
      },
      {
        outputs: ["military-science-pack", "advanced-circuit", "substation"],
        fromOre: false,
      },
      {
        outputs: [
          "logistic-science-pack",
          "automation-science-pack",
          "electronic-circuit",
        ],
        fromOre: true,
        externalItems: ["iron-gear-wheel"],
      },
      {
        outputs: ["splitter", "fast-splitter", "long-handed-inserter"],
        fromOre: true,
        externalItems: ["copper-cable"],
      },
    ];
    for (const [caseIndex, scenario] of cases.entries()) {
      const config = {
        ...DEFAULT_CONFIG,
        spaceAge: true,
        ...scenario,
        belt,
        outputs: scenario.outputs.map((recipe) => ({ recipe, rate: 1 })),
      };
      const initial = planProduction(config);
      const counts = [1, 2, 3, 7, 13];
      config.machineOverrides = Object.fromEntries(
        initial.units.map((unit, index) => [
          unit.recipe,
          {
            count: Math.max(
              unit.required,
              counts[(index + caseIndex) % counts.length],
            ),
          },
        ]),
      );
      const plan = planProduction(config);
      expect(plan.issues, scenario.outputs.join(", ")).toEqual([]);
      const layout = createLayout(plan, { compact: true });
      const standard = createLayout(plan, { compact: false });
      expect(machineCounts(layout)).toEqual(machineCounts(standard));
      expect(footprint(layout)).toBeLessThanOrEqual(footprint(standard));
      inspect(layout);
    }
  },
);

test.each(["standard", "compact"])(
  "%s multiple belts and pipe sections isolate materials while sharing one power grid",
  (layoutMode) => {
    const scenarios = [
      // The shared cable bus needs both lanes.
      {
        outputs: [{ recipe: "electronic-circuit", rate: 7 }],
        rateUnit: "items/s",
        belt: "fast-transport-belt",
        fromOre: true,
        expectedSections: 1,
      },
      // Half a red belt of gears needs one full belt of plates.
      {
        outputs: [{ recipe: "iron-gear-wheel", rate: 15 }],
        rateUnit: "items/s",
        belt: "fast-transport-belt",
        expectedSections: 1,
      },
      // Multi-belt output saturation: 1.5 yellow belts (3 lanes) of copper cable.
      {
        outputs: [{ recipe: "copper-cable", rate: 1.5 }],
        rateUnit: "belts",
        belt: "transport-belt",
        expectedSections: 1,
      },
      // Multi-fluid + EM plants + odd manual machine overrides.
      {
        spaceAge: true,
        electronicsMachine: "electromagnetic-plant",
        belt: "transport-belt",
        outputs: [{ recipe: "processing-unit", rate: 15 }],
        fromOre: true,
        machineOverrides: { "copper-cable": { count: 9 } },
        expectedSections: 1,
      },
      {
        outputs: [{ recipe: "electronic-circuit", rate: 600 }, { recipe: "copper-cable", rate: 200 }],
        expectedSections: 1,
      },
      {
        spaceAge: true,
        belt: "turbo-transport-belt",
        outputStackSize: 2,
        outputs: [{ recipe: "sulfur", rate: 4900 }],
        expectedSections: 2,
      },
    ];
    for (const { expectedSections, ...scenario } of scenarios) {
      const layout = build({ ...scenario, layoutMode });
      expect(layout.sections).toBe(expectedSections);
      expect(layout.sectionBounds).toHaveLength(expectedSections);
      // All west inputs align on the same x edge, and all east outputs align on the same x edge.
      const inputXs = new Set(
        layout.annotations.filter((a) => a.kind === "input").map((a) => a.x),
      );
      const outputXs = new Set(
        layout.annotations.filter((a) => a.kind === "output").map((a) => a.x),
      );
      expect(inputXs.size).toBe(1);
      expect(outputXs.size).toBe(1);
      expect(layout.blueprint.blueprint.label.includes("×")).toBe(expectedSections > 1);
      for (const target of scenario.outputs) {
        const ports = layout.annotations.filter((a) => a.kind === "output" && a.item === target.recipe);
        const expected = scenario.rateUnit === "belts" ? 1350 : target.rate;
        const scale = scenario.rateUnit === "items/s" ? 60 : 1;
        expect(ports.reduce((sum, a) => sum + a.rate, 0)).toBeCloseTo(expected * scale);
      }
      inspect(layout);
      const encoded = encodeBlueprint(layout.blueprint);
      expect(validateBlueprintString(encoded)).toEqual({ ok: true, errors: [] });
      expect(decodeBlueprint(encoded)).toEqual(layout.blueprint);
    }
  },
);

test.each(["standard", "compact"])(
  "%s all six vanilla science packs isolate all four fluids and four-ingredient robot frames",
  (layoutMode) => {
    const layout = build({
      layoutMode,
      assembler: "assembling-machine-3",
      belt: "express-transport-belt",
      fromOre: layoutMode === "compact",
      maxMachines: 400,
      outputs: [
        { recipe: "automation-science-pack", rate: 15 },
        { recipe: "logistic-science-pack", rate: 15 },
        { recipe: "military-science-pack", rate: 15 },
        { recipe: "chemical-science-pack", rate: 15 },
        { recipe: "production-science-pack", rate: 15 },
        { recipe: "utility-science-pack", rate: 15 },
      ],
    });
    const fluidInputs = new Set(
      layout.annotations
        .filter((a) => a.kind === "input" && a.fluid)
        .map((a) => a.item),
    );
    expect(fluidInputs).toEqual(
      new Set(["water", "petroleum-gas", "sulfuric-acid", "lubricant"]),
    );
    inspect(layout);
    const encoded = encodeBlueprint(layout.blueprint);
    expect(validateBlueprintString(encoded)).toEqual({ ok: true, errors: [] });
    expect(decodeBlueprint(encoded)).toEqual(layout.blueprint);
  },
  30000,
);

test.each(["standard", "compact"])(
  "%s wrapped two-fluid sulfur and four-solid flying-robot-frame columns connect cleanly on yellow belts",
  (layoutMode) => {
    for (const scenario of [
      {
        outputs: [{ recipe: "sulfur", rate: 60 }],
        machineOverrides: { sulfur: { count: 16 } },
      },
      {
        outputs: [{ recipe: "flying-robot-frame", rate: 10 }],
        intermediates: false,
        machineOverrides: { "flying-robot-frame": { count: 16 } },
      },
      {
        outputs: [
          { recipe: "sulfur", rate: 30 },
          { recipe: "battery", rate: 15 },
          { recipe: "flying-robot-frame", rate: 5 },
        ],
        belt: "fast-transport-belt",
      },
    ]) {
      const layout = build({ ...scenario, layoutMode });
      inspect(layout);
      expect(
        validateBlueprintString(encodeBlueprint(layout.blueprint)),
      ).toEqual({ ok: true, errors: [] });
    }
  },
);

test("D6: compact and multi-section blueprints never exceed Factorio's 5-wire limit per pole", () => {
  for (const patch of [
    {},
    { outputs: [{ recipe: "electronic-circuit", rate: 120 }], fromOre: true },
    { outputs: [{ recipe: "electronic-circuit", rate: 300 }], fromOre: true },
  ]) {
    const layout = build(patch, { compact: true });
    inspect(layout);
    expect(validateBlueprintString(encodeBlueprint(layout.blueprint))).toEqual({
      ok: true,
      errors: [],
    });
  }
});

test("use the fewest sections that fit the pipe reach after combining busy belts", () => {
  const config = { fromOre: true, outputs: [{ recipe: "processing-unit", rate: 28 }] };
  const standard = build(config);
  const compact = build({ ...config, layoutMode: "compact" });
  expect(standard.sections).toBe(2);
  expect(compact.sections).toBe(1);
  expect(standard.blueprint.blueprint.description).toMatch(/320.tile/);
  inspect(standard);
  inspect(compact);
});

test("D7: fluid pipeline extent stays <= 320 in compact mode when feasible and fails loudly otherwise", () => {
  const large = planProduction({
    ...DEFAULT_CONFIG,
    spaceAge: true,
    assembler: "assembling-machine-2",
    belt: "turbo-transport-belt",
    inputStackSize: 4,
    outputStackSize: 4,
    maxMachines: 1000,
    intermediates: false,
    layoutMode: "compact",
    outputs: [{ recipe: "electric-engine-unit", rate: 3600 }],
  });
  const compactLayout = createLayout(large, { compact: true });
  inspect(compactLayout);
  expect(() => createLayout(large, { compact: false })).toThrow(/320/);
}, 30000);

test("D8: compactArrangement minimizes actual footprint area (copper-cable count=33)", () => {
  const layout = build(
    {
      intermediates: false,
      outputs: [{ recipe: "copper-cable", rate: 1 }],
      machineOverrides: { "copper-cable": { count: 33 } },
    },
    { compact: true },
  );
  inspect(layout);
  expect(layout.footprint).toEqual({ width: 25, height: 42, area: 1050 });
});

test("D1-D7/E2: deterministic seeded property check across standard and compact layouts", () => {
  let seed = 2026;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const pick = (items) => items[Math.floor(rand() * items.length)];
  const belts = Object.keys(BELTS);
  let checked = 0;
  for (let i = 0; i < 30; i++) {
    const spaceAge = rand() < 0.6;
    const belt = spaceAge ? pick(belts) : pick(belts.filter((b) => b !== "turbo-transport-belt"));
    const chosen = new Set();
    const outputs = [];
    for (let j = 0; j < 1 + Math.floor(rand() * 3); j++) {
      const id = pick(RECIPES).id;
      if (chosen.has(id)) continue;
      chosen.add(id);
      outputs.push({ recipe: id, rate: Number((1 + rand() * 80).toFixed(2)) });
    }
    const plan = planProduction({
      ...DEFAULT_CONFIG,
      spaceAge,
      belt,
      inputStackSize: spaceAge ? pick([1, 2, 3, 4]) : 1,
      outputStackSize: spaceAge ? pick([1, 2, 3, 4]) : 1,
      assembler: pick(["assembling-machine-1", "assembling-machine-2", "assembling-machine-3"]),
      electronicsMachine: spaceAge ? pick(["assembling", "electromagnetic-plant"]) : "assembling",
      intermediates: rand() < 0.8,
      fromOre: rand() < 0.5,
      maxMachines: 120,
      outputs,
    });
    if (plan.issues.length) continue;
    for (const compact of [false, true]) {
      let layout;
      try {
        layout = createLayout(plan, { compact });
      } catch (error) {
        if (/Factorio 2\.0 limit is 320/.test(error.message)) continue;
        throw error;
      }
      inspect(layout);
      expect(
        layout.blueprint.blueprint.entities.filter((e) => MACHINES[e.name]).length,
      ).toBe(plan.machineCount);
      checked++;
    }
  }
  expect(checked).toBeGreaterThan(30);
}, 30000);
