import { splitCount } from "./beltRoutes.js";
import { title, formatRate } from "./format.js";
import { BELTS, rateExceeds } from "./transport.js";
import {
  MACHINES,
  fluidIngredients,
  isFluidName,
  solidIngredients,
} from "./recipeCatalog.js";

// Factorio 2.0 cardinal directions. All coordinates below are tile indices;
// odd-size entity centers sit on half tiles in the exported blueprint.
// Inserter direction points toward PICKUP, opposite the displayed flow arrow.
// Wube's unrotated fast inserter uses pickup {0,-1}, insert {0,1.2}:
// https://github.com/wube/factorio-data/blob/2.0.72/base/prototypes/entity/entities.lua#L2373-L2374
export const NORTH = 0,
  EAST = 4,
  SOUTH = 8,
  WEST = 12;
export const COLUMN_SPACING = 20,
  MAX_PER_COLUMN = 12,
  SECTION_GAP = 3,
  MAX_POLE_WIRES = 5,
  MAX_PIPE_EXTENT = 320;

// Orient fluid-consuming machines so their first fluid input port opens EAST
// at (x + right + 1, y + fluidPipeOffset):
// - 3x3 assemblers: base port NORTH at {0, -1} -> EAST gives {1, 0} (offset 0)
// - 3x3 chemical plant: base port NORTH at {-1, -1} -> EAST gives {1, -1} (offset -1)
// - 4x4 electromagnetic plant: base port WEST at {-1.5, 0.5} -> SOUTH gives {1.5, -0.5} (offset 0)
export function fluidMachineDirection(factory) {
  const size = MACHINES[factory]?.size ?? 3;
  return size === 4 ? SOUTH : EAST;
}

function machineOptions(unit, hasFluid) {
  if (unit.factory === "electric-furnace") return {};
  if (!hasFluid) return { recipe: unit.recipe };
  return { recipe: unit.recipe, direction: fluidMachineDirection(unit.factory) };
}

export function entitySize(entity) {
  if (MACHINES[entity.name]) {
    const size = MACHINES[entity.name].size ?? 3;
    return [size, size];
  }
  if (entity.name.endsWith("splitter"))
    return entity.direction === EAST || entity.direction === WEST
      ? [1, 2]
      : [2, 1];
  return [1, 1];
}

export function machineGeometry(factory, compact = false, solidCount = 0) {
  const size = MACHINES[factory]?.size ?? 3;
  const right = size - 2;
  const isChemicalPlant = factory === "chemical-plant";
  const fluidPipeOffset = isChemicalPlant ? -1 : 0;
  const fluidPipeExit = right + 3;
  const fluidPipeLane = right + 4;
  let rowSpacing = size + (compact ? 0 : 1);
  if (solidCount > 3) rowSpacing = size + 3;
  return {
    size,
    centerOffset: size % 2 === 0 ? 1 : 0.5,
    lanes: [-3, -4, right + 3, 0],
    channels: compact ? [-3, -4, right + 3, 0] : [-5, -8, right + 6, 0],
    outputInserter: right + 1,
    outputBelt: right + 2,
    fluidPipeOffset,
    fluidPipeOffsets: isChemicalPlant ? [-1, 1] : [0],
    fluidOutputOffset: isChemicalPlant ? 0 : 1,
    fluidPipeExit,
    fluidPipeExits: [fluidPipeExit, right + 5],
    fluidPipeLane,
    fluidPipeLanes: [fluidPipeLane, right + 6],
    poleGap: size - 1,
    poleRight: size - 1,
    poleRightGap: isChemicalPlant ? size - 2 : size - 1,
    rowSpacing,
  };
}

// A column's rightmost lane: its output belt, third solid lane, or fluid pipe manifold.
function rightExtent({ unit, geometry }) {
  const extents = [geometry.outputBelt];
  if (solidIngredients(unit).length >= 3) extents.push(geometry.lanes[2]);
  const fluidCount = fluidIngredients(unit).length;
  if (fluidCount > 0) extents.push(geometry.fluidPipeLanes[fluidCount - 1]);
  return Math.max(...extents);
}

function nextColumnX(previous, leftLane, leftItem, compact) {
  if (!previous) return 0;
  if (!compact) return previous.x + COLUMN_SPACING;
  // Unrelated vertical runs can touch. Two branches on the same bus need
  // one extra tile for the eastbound splitter feeding the second branch.
  const rightItem = solidIngredients(previous.unit)[2]?.name ?? previous.unit.recipe;
  const gap = leftItem === rightItem ? 2 : 1;
  return previous.x + rightExtent(previous) - leftLane + gap;
}

// Output inserters all drop on the far lane. Wrap before this vertical
// collector saturates, even when there is room for a taller column.
function collectorLimit(count, rate, capacity) {
  if (!rateExceeds(rate, capacity)) return count;
  const limit = Math.floor(count * capacity / rate);
  return rateExceeds((limit + 1) * rate / count, capacity) ? limit : limit + 1;
}

function columnGroups(plan) {
  const traffic = new Map(plan.transport.map((entry) => [entry.name, entry]));
  return plan.units.flatMap((unit) => {
    const { perSectionRate, laneCapacity } = traffic.get(unit.recipe);
    const spare = splitCount(unit.count - unit.perSectionRequired, unit.beltGroups.length);
    return unit.beltGroups.map(({ required, share, routes }, i) => {
      const count = required + spare[i];
      const limit = collectorLimit(count, perSectionRate * share, laneCapacity);
      if (limit < 1) throw new Error(`A single ${title(unit.recipe)} machine exceeds one output lane.`);
      return { unit, count, limit, routes };
    });
  });
}

function buildColumns(groups, compact, columnLimit) {
  const columns = [];
  for (const group of groups) {
    const { unit, routes, count } = group;
    const limit = Math.min(columnLimit, group.limit);
    const solids = solidIngredients(unit);
    const geometry = machineGeometry(unit.factory, compact, solids.length);
    const usedLanes = geometry.lanes.slice(0, solids.length);
    const leftLane = usedLanes.length ? Math.min(...usedLanes) : -2;
    const leftItem = (solids[1] ?? solids[0])?.name;
    for (let remaining = count; remaining > 0; remaining -= limit) {
      columns.push({
        unit,
        routes,
        geometry,
        count: Math.min(limit, remaining),
        x: nextColumnX(columns.at(-1), leftLane, leftItem, compact),
      });
    }
  }
  return columns;
}

function buildBuses(plan, columns) {
  const items = new Set(plan.units.flatMap((unit) =>
    [...unit.ingredients, ...unit.results].map((item) => item.name),
  ));
  const traffic = new Map(plan.transport.map((entry) => [entry.name, entry]));
  const buses = [];
  const busFor = new Map();
  for (const item of items) {
    const entry = traffic.get(item);
    const rates = entry.beltRates ?? [entry.perSectionRate];
    const routes = rates.map((rate, index) => ({
      item,
      rate,
      share: rate / entry.perSectionRate,
      belt: rates.length > 1 ? index + 1 : undefined,
      fluid: isFluidName(item),
      balance: !plan.inputs.some((input) => input.name === item) && rateExceeds(rate, entry.laneCapacity),
      band: buses.length + index,
      taps: [],
      feeders: [],
    }));
    busFor.set(item, routes);
    buses.push(...routes);
  }
  for (const { x, unit, geometry, routes } of columns) {
    solidIngredients(unit).forEach(({ name }, i) =>
      busFor.get(name)[routes[name]].taps.push(x + geometry.channels[i]),
    );
    fluidIngredients(unit).forEach(({ name }, i) =>
      busFor.get(name)[0].taps.push(x + geometry.fluidPipeLanes[i]),
    );
    busFor.get(unit.recipe)[routes[unit.recipe]].feeders.push(x + geometry.outputBelt);
  }
  return buses;
}

function resolveHorizontalEdges(columns, buses, compact, fixedEdges) {
  if (fixedEdges) {
    return { leftEdge: fixedEdges.leftEdge, rightEdge: fixedEdges.rightEdge };
  }
  const last = columns.at(-1);
  const rightOfLast = rightExtent(last);
  const leftEdge = compact
    ? Math.min(
        ...buses.flatMap((bus) => bus.taps),
        ...columns.map((column) => column.x - 2),
      ) - 2
    : -12;
  const rightMargin = compact ? 2 : 8;
  return { leftEdge, rightEdge: last.x + rightOfLast + rightMargin };
}

function assertBusOrder(bus) {
  if (!bus.feeders.length || !bus.taps.length) return;
  if (Math.max(...bus.feeders) + 2 > Math.min(...bus.taps))
    throw new Error(`Topological bus ordering violated for ${bus.item}.`);
}

function assignBusSpans(buses, plan, leftEdge, rightEdge) {
  for (const bus of buses) {
    bus.external = plan.inputs.some((input) => input.name === bus.item);
    bus.exported = plan.outputs.some((output) => output.name === bus.item);
    if (bus.fluid) {
      bus.from = leftEdge;
      bus.to = Math.max(...bus.taps);
      continue;
    }
    assertBusOrder(bus);
    bus.from = bus.external ? leftEdge : Math.min(...bus.feeders);
    bus.to = bus.exported
      ? rightEdge
      : Math.max(...bus.taps.map((x) => x - 1), ...bus.feeders);
  }
}

function maxFluidExtent(columns, buses) {
  let maxSpan = 0;
  for (const bus of buses) {
    if (!bus.fluid) continue;
    const dx = bus.to - bus.from;
    let maxEndY = -1;
    for (const column of columns) {
      fluidIngredients(column.unit).forEach((fluid, fluidIndex) => {
        if (fluid.name !== bus.item) return;
        const endY =
          (column.count - 1) * column.geometry.rowSpacing +
          column.geometry.fluidPipeOffsets[fluidIndex];
        if (endY > maxEndY) maxEndY = endY;
      });
    }
    maxSpan = Math.max(maxSpan, dx, maxEndY - bus.row);
  }
  return maxSpan;
}

// Disjoint material runs can share a horizontal band. Include each branch
// and a blank tile in its interval so separate materials never connect.
function packCompactBuses(buses) {
  const ends = [];
  const sorted = [...buses].sort((a, b) => a.from - b.from || a.to - b.to);
  for (const bus of sorted) {
    let band = ends.findIndex((end) => end + 1 < bus.from);
    if (band === -1) band = ends.length;
    ends[band] = Math.max(bus.to, ...bus.taps);
    bus.band = band;
  }
}

function assignBusRows(buses, compact) {
  if (compact) packCompactBuses(buses);
  const balanced = new Set(buses.filter((bus) => bus.balance).map((bus) => bus.band));
  const rows = [compact ? -5 : -10];
  const spacing = compact ? 4 : 5;
  for (let i = 1; i < buses.length; i++)
    rows.push(rows[i - 1] - (balanced.has(i - 1) ? 6 : spacing));
  let top = 0;
  for (const bus of buses) {
    bus.row = rows[bus.band];
    top = Math.min(top, bus.row - (bus.balance ? 3 : 0));
  }
  return top;
}

// Keep recipe dependency order while packing the lanes and their splitter taps.
function arrange(plan, compact, columnLimit, fixedEdges = null, groups = columnGroups(plan)) {
  const columns = buildColumns(groups, compact, columnLimit);
  const buses = buildBuses(plan, columns);
  const { leftEdge, rightEdge } = resolveHorizontalEdges(
    columns,
    buses,
    compact,
    fixedEdges,
  );
  assignBusSpans(buses, plan, leftEdge, rightEdge);
  const top = assignBusRows(buses, compact);
  const bottom = Math.max(
    ...columns.map(({ unit, count, geometry }) => {
      const lastRow = (count - 1) * geometry.rowSpacing;
      const machineBottom = lastRow + geometry.size - 1;
      const hasFourSolids = solidIngredients(unit).length > 3;
      let lowestExtra;
      if (hasFourSolids) {
        lowestExtra = lastRow + 4;
      } else if (compact) {
        lowestExtra =
          Math.floor((count - 1) / 2) * 2 * geometry.rowSpacing + geometry.size;
      } else {
        lowestExtra = lastRow + geometry.size;
      }
      return Math.max(machineBottom, lowestExtra);
    }),
  );
  return {
    top,
    columns,
    buses,
    leftEdge,
    rightEdge,
    columnLimit,
    maxFluidSpan: maxFluidExtent(columns, buses),
    area: (rightEdge - leftEdge + 1) * (bottom - top),
  };
}

function compactArrangement(plan) {
  let best;
  // Search column heights rather than imposing a tall or wide shape. Geometry
  // alone is cheap to evaluate; entities are generated only for the winner.
  // Prefer candidates whose fluid pipelines stay within Factorio 2.0's 320-tile extent.
  const groups = columnGroups(plan);
  const maximum = Math.max(...groups.map((group) => group.limit));
  for (let limit = 1; limit <= maximum; limit++) {
    const candidate = arrange(plan, true, limit, null, groups);
    const candidateOk = candidate.maxFluidSpan <= MAX_PIPE_EXTENT;
    const bestOk = best && best.maxFluidSpan <= MAX_PIPE_EXTENT;
    if (
      !best ||
      (candidateOk && !bestOk) ||
      (candidateOk === bestOk && candidate.area < best.area)
    ) {
      best = candidate;
    }
  }
  return best;
}

function withinWireReach(ax, ay, bx, by) {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy <= 81;
}

const WIRE_REACH_OFFSETS = [];
for (let dx = -9; dx <= 9; dx++) {
  for (let dy = -9; dy <= 9; dy++) {
    if ((dx !== 0 || dy !== 0) && dx * dx + dy * dy <= 81) {
      WIRE_REACH_OFFSETS.push([dx, dy]);
    }
  }
}

function compareRelayNodes(a, b) {
  if (Math.abs(a.f - b.f) > 1e-9) return a.f - b.f;
  if (a.dx !== b.dx) return a.dx - b.dx;
  if (a.y !== b.y) return a.y - b.y;
  return a.x - b.x;
}

function heapPush(heap, node) {
  let index = heap.length;
  heap.push(node);
  while (index > 0) {
    const parent = Math.floor((index - 1) / 2);
    if (compareRelayNodes(heap[index], heap[parent]) >= 0) break;
    [heap[index], heap[parent]] = [heap[parent], heap[index]];
    index = parent;
  }
}

function heapPop(heap) {
  const top = heap[0];
  const last = heap.pop();
  if (heap.length) {
    heap[0] = last;
    let index = 0;
    while (true) {
      const left = index * 2 + 1;
      const right = left + 1;
      let smallest = index;
      if (left < heap.length && compareRelayNodes(heap[left], heap[smallest]) < 0)
        smallest = left;
      if (right < heap.length && compareRelayNodes(heap[right], heap[smallest]) < 0)
        smallest = right;
      if (smallest === index) break;
      [heap[index], heap[smallest]] = [heap[smallest], heap[index]];
      index = smallest;
    }
  }
  return top;
}

function reconstructRelayPath(node) {
  const path = [];
  for (let current = node; current.parent !== null; current = current.parent) {
    path.push({ x: current.x, y: current.y });
  }
  return path.reverse();
}

function enqueueRelayNeighbors(current, goalTile, occupied, bounds, state) {
  const { minX, maxX, minY, maxY } = bounds;
  const { heap, bestG, closed } = state;
  const nextG = current.g + 1;
  for (const [ox, oy] of WIRE_REACH_OFFSETS) {
    const tx = current.x + ox;
    const ty = current.y + oy;
    if (tx < minX || tx > maxX || ty < minY || ty > maxY) continue;
    const key = `${tx},${ty}`;
    if (closed.has(key) || occupied.has(key)) continue;
    const prevG = bestG.get(key);
    if (prevG !== undefined && prevG <= nextG) continue;
    bestG.set(key, nextG);
    const dist = Math.hypot(tx - goalTile.x, ty - goalTile.y);
    heapPush(heap, {
      x: tx,
      y: ty,
      g: nextG,
      f: nextG + Math.max(0, dist - 9) / 9,
      dx: Math.abs(tx - goalTile.x),
      parent: current,
    });
  }
}

function findRelayPath(startTile, goalTile, occupied, bounds) {
  const startKey = `${startTile.x},${startTile.y}`;
  const startDist = Math.hypot(startTile.x - goalTile.x, startTile.y - goalTile.y);
  const state = {
    heap: [
      {
        x: startTile.x,
        y: startTile.y,
        g: 0,
        f: Math.max(0, startDist - 9) / 9,
        dx: Math.abs(startTile.x - goalTile.x),
        parent: null,
      },
    ],
    bestG: new Map([[startKey, 0]]),
    closed: new Set(),
  };
  while (state.heap.length) {
    const current = heapPop(state.heap);
    const currentKey = `${current.x},${current.y}`;
    if (state.closed.has(currentKey)) continue;
    state.closed.add(currentKey);
    if (withinWireReach(current.x, current.y, goalTile.x, goalTile.y)) {
      return reconstructRelayPath(current);
    }
    enqueueRelayNeighbors(current, goalTile, occupied, bounds, state);
  }
  return null;
}

function crossesBus(bus, { x, from, to, ownRow }, compact, fluidMargin = false) {
  if (bus.row === ownRow || bus.row - 1 < from || bus.row + 2 > to) return false;
  if (!compact) return true;
  if (x >= bus.from && x <= bus.to) return true;
  return fluidMargin && bus.fluid && x >= bus.from - 1 && x <= bus.to + 1;
}

// Cross each bus separately; every tunnel spans just 2 hidden tiles. This
// works for any number of buses and leaves room for a splitter's second tile.
function placeVerticalBelt(ctx, buses, run) {
  const { x, from, to, direction } = run;
  const hidden = new Set();
  const endpoints = new Map();
  const entryType = direction === SOUTH ? "input" : "output";
  const exitType = direction === SOUTH ? "output" : "input";
  for (const bus of buses) {
    if (crossesBus(bus, run, ctx.compact)) {
      endpoints.set(bus.row - 1, entryType);
      endpoints.set(bus.row + 2, exitType);
      hidden.add(bus.row);
      hidden.add(bus.row + 1);
    }
  }
  for (let y = from; y <= to; y++) {
    if (hidden.has(y)) continue;
    if (endpoints.has(y)) ctx.underground(x, y, direction, endpoints.get(y));
    else ctx.belt(x, y, direction);
  }
}

function placeVerticalPipe(ctx, buses, run) {
  const { x, from, to } = run;
  const hidden = new Set();
  const endpoints = new Map();
  for (const bus of buses) {
    if (crossesBus(bus, run, ctx.compact, true)) {
      endpoints.set(bus.row - 1, NORTH);
      endpoints.set(bus.row + 2, SOUTH);
      hidden.add(bus.row);
      hidden.add(bus.row + 1);
    }
  }
  for (let y = from; y <= to; y++) {
    if (hidden.has(y)) continue;
    if (endpoints.has(y)) ctx.undergroundPipe(x, y, endpoints.get(y));
    else ctx.pipe(x, y);
  }
}

function placeBusRun(ctx, bus) {
  const { from, to, fluid } = bus;
  if (fluid) {
    for (let x = from; x <= to; x++) ctx.pipe(x, bus.row);
    return;
  }
  const splitters = new Set(bus.taps.map((x) => x - 1));
  for (let x = from; x <= to; x++) {
    if (splitters.has(x)) {
      ctx.add(ctx.tier.splitter, x, bus.row + 0.5 + ctx.yShift, {
        direction: EAST,
        output_priority: "right",
      });
    } else {
      ctx.belt(x, bus.row, EAST);
    }
  }
}

// Split a single collector lane evenly. One half side-loads from below,
// the other tunnels under the bus and turns back to load the opposite lane.
function placeLaneBalancer(ctx, x, row) {
  ctx.add(ctx.tier.splitter, x - 0.5, row + 2 + ctx.yShift, { direction: NORTH });
  ctx.belt(x, row + 1, NORTH);
  ctx.underground(x - 1, row + 1, NORTH, "input");
  ctx.underground(x - 1, row - 2, NORTH, "output");
  ctx.belt(x - 1, row - 3, EAST);
  for (let y = row - 3; y < row; y++) ctx.belt(x, y, SOUTH);
}

function placeBusBranches(ctx, buses, bus) {
  if (bus.fluid) {
    for (const x of bus.taps)
      placeVerticalPipe(ctx, buses, { x, from: bus.row + 1, to: -2, ownRow: bus.row });
    return;
  }
  const tapEndY = ctx.compact ? -3 : -4;
  for (const x of bus.taps)
    placeVerticalBelt(ctx, buses, {
      x,
      from: bus.row + 1,
      to: tapEndY,
      direction: SOUTH,
      ownRow: bus.row,
    });
  for (const x of bus.feeders) {
    if (bus.balance) placeLaneBalancer(ctx, x, bus.row);
    placeVerticalBelt(ctx, buses, {
      x,
      from: bus.row + (bus.balance ? 3 : 1),
      to: -3,
      direction: NORTH,
      ownRow: bus.row,
    });
  }
}

function placeBuses(ctx, sectionPlan, arrangement, sectionNumber) {
  const { buses, leftEdge, rightEdge } = arrangement;
  const sectionTag = sectionNumber ? { section: sectionNumber } : {};
  for (const bus of buses) {
    placeBusRun(ctx, bus);
    if (bus.external) {
      ctx.annotations.push({
        x: leftEdge,
        y: bus.row + ctx.yShift,
        item: bus.item,
        kind: "input",
        ...(bus.fluid ? { fluid: true } : {}),
        ...sectionTag,
        ...(bus.belt ? { belt: bus.belt } : {}),
        rate: bus.rate,
      });
    }
    if (bus.exported) {
      ctx.annotations.push({
        x: rightEdge,
        y: bus.row + ctx.yShift,
        item: bus.item,
        kind: "output",
        ...sectionTag,
        ...(bus.belt ? { belt: bus.belt } : {}),
        rate: sectionPlan.outputs.find((output) => output.name === bus.item).rate * bus.share,
      });
    }
    placeBusBranches(ctx, buses, bus);
  }
}

function placeSolidLane(ctx, channel, lane, bend, endY) {
  const startY = ctx.compact ? -2 : -3;
  for (let y = startY; y < bend; y++) ctx.belt(channel, y, SOUTH);
  if (lane > channel) {
    for (let bx = channel; bx < lane; bx++) ctx.belt(bx, bend, EAST);
  } else {
    for (let bx = channel; bx > lane; bx--) ctx.belt(bx, bend, WEST);
  }
  for (let y = bend; y <= endY; y++) ctx.belt(lane, y, SOUTH);
}

function placeRowPoles(ctx, x, y, geometry, index, rowConfig) {
  const { solids, fluids } = rowConfig;
  if (solids[3]) {
    ctx.pole(x - 1, y + 2);
    return;
  }
  if (!ctx.compact) {
    ctx.pole(x, y + geometry.poleGap);
    return;
  }
  if (index % 2 === 0) {
    // Side poles cover two touching machine rows and their inserters.
    ctx.pole(x - 2, y + geometry.poleGap);
    const eastPoleX =
      fluids.length > 1 ? x + geometry.fluidPipeExit : x + geometry.poleRight;
    ctx.pole(eastPoleX, y + geometry.poleRightGap);
  }
}

function placeMachineRow(ctx, { x, unit, count }, geometry, index, rowConfig) {
  const { solids, fluids, outputOffset } = rowConfig;
  const y = index * geometry.rowSpacing;
  ctx.add(unit.factory, x, y + ctx.yShift, machineOptions(unit, fluids.length > 0));
  fluids.forEach((_, fluidIndex) => {
    const pipeY = y + geometry.fluidPipeOffsets[fluidIndex];
    ctx.undergroundPipe(x + geometry.outputInserter, pipeY, WEST);
    ctx.undergroundPipe(x + geometry.fluidPipeExits[fluidIndex], pipeY, EAST);
  });
  ctx.add(
    ctx.outputInserterName,
    x + geometry.outputInserter,
    y + outputOffset + ctx.yShift,
    ctx.outputInserterExtra,
  );
  if (solids[0])
    ctx.add("fast-inserter", x - 2, y + ctx.yShift, { direction: WEST });
  if (solids[1])
    ctx.add("long-handed-inserter", x - 2, y + 1 + ctx.yShift, { direction: WEST });
  if (solids[2])
    ctx.add("long-handed-inserter", x + geometry.outputInserter, y + 1 + ctx.yShift, {
      direction: EAST,
    });
  if (solids[3]) {
    ctx.add("fast-inserter", x, y + 2 + ctx.yShift, { direction: SOUTH });
    ctx.underground(x, y + 3, SOUTH, "output");
    if (index < count - 1) ctx.underground(x, y + 4, SOUTH, "input");
  }
  placeRowPoles(ctx, x, y, geometry, index, rowConfig);
}

function placeColumn(ctx, column, isLast, sectionTag) {
  const { x, unit, count } = column;
  const solids = solidIngredients(unit);
  const fluids = fluidIngredients(unit);
  const geometry = machineGeometry(unit.factory, ctx.compact, solids.length);
  const hasFluid = fluids.length > 0;
  const endY = (count - 1) * geometry.rowSpacing + 1;
  // Compact lanes connect directly to the bus; standard lanes fan out.
  for (let i = 0; i < Math.min(solids.length, 3); i++) {
    const bend = ctx.compact || i !== 0 ? -2 : -3;
    placeSolidLane(ctx, x + geometry.channels[i], x + geometry.lanes[i], bend, endY);
  }
  if (solids.length > 3) {
    if (!ctx.compact) ctx.belt(x, -3, SOUTH);
    ctx.underground(x, -2, SOUTH, "input");
  }
  const outputOffset = hasFluid ? geometry.fluidOutputOffset : 0;
  const outputEndY = (count - 1) * geometry.rowSpacing + outputOffset;
  for (let y = -2; y <= outputEndY; y++)
    ctx.belt(x + geometry.outputBelt, y, NORTH);
  fluids.forEach((_, fluidIndex) => {
    const fluidEndY =
      (count - 1) * geometry.rowSpacing + geometry.fluidPipeOffsets[fluidIndex];
    for (let y = -1; y <= fluidEndY; y++)
      ctx.pipe(x + geometry.fluidPipeLanes[fluidIndex], y);
  });
  const rowConfig = { solids, fluids, outputOffset };
  for (let i = 0; i < count; i++) {
    placeMachineRow(ctx, column, geometry, i, rowConfig);
  }
  ctx.pole(x - 2, -2);
  ctx.pole(x + geometry.outputInserter, -2);
  if (fluids.length > 1) ctx.pole(x + geometry.fluidPipeExits[1], -2);
  if (!ctx.compact && !isLast) ctx.pole(x + 10, -2);
  ctx.annotations.push({
    x: x + geometry.centerOffset - 0.5,
    y: -1 + ctx.yShift,
    item: unit.recipe,
    kind: "machine",
    routes: column.routes,
    ...sectionTag,
    count,
  });
}

function wireEdgePush(heap, edge) {
  let i = heap.length;
  heap.push(edge);
  while (i > 0) {
    const parent = (i - 1) >> 1;
    if (heap[i][0] >= heap[parent][0]) break;
    [heap[i], heap[parent]] = [heap[parent], heap[i]];
    i = parent;
  }
}

function wireEdgePop(heap) {
  const top = heap[0];
  const last = heap.pop();
  if (heap.length) {
    heap[0] = last;
    let i = 0;
    while (true) {
      const left = i * 2 + 1;
      const right = left + 1;
      let smallest = i;
      if (left < heap.length && heap[left][0] < heap[smallest][0]) smallest = left;
      if (right < heap.length && heap[right][0] < heap[smallest][0]) smallest = right;
      if (smallest === i) break;
      [heap[i], heap[smallest]] = [heap[smallest], heap[i]];
      i = smallest;
    }
  }
  return top;
}

const BUCKET_OFFSETS = [
  [-1, -1], [-1, 0], [-1, 1],
  [0, -1], [0, 0], [0, 1],
  [1, -1], [1, 0], [1, 1],
];

function collectNearbyPoles(pole, buckets) {
  const cx = Math.floor(pole.position.x / 9);
  const cy = Math.floor(pole.position.y / 9);
  const result = [];
  for (const [dx, dy] of BUCKET_OFFSETS) {
    const list = buckets.get(`${cx + dx},${cy + dy}`);
    if (!list) continue;
    for (const other of list) {
      if (other === pole) continue;
      const dist = Math.hypot(
        pole.position.x - other.position.x,
        pole.position.y - other.position.y,
      );
      if (dist <= 9) result.push([dist, other]);
    }
  }
  return result;
}

// Explicit Factorio 2.0 copper-wire spanning tree: O(P log P) spatial-bucket
// Prim's MST within the 9-tile reach and Factorio's 5-wire-per-pole limit.
function buildPoleWires(poles) {
  const buckets = new Map();
  for (const pole of poles) {
    const key = `${Math.floor(pole.position.x / 9)},${Math.floor(pole.position.y / 9)}`;
    const list = buckets.get(key);
    if (list) list.push(pole);
    else buckets.set(key, [pole]);
  }
  const edgeHeap = [];
  const wired = new Set([poles[0]]);
  const degree = new Map(poles.map((pole) => [pole, 0]));
  const wires = [];
  for (const [dist, neighbor] of collectNearbyPoles(poles[0], buckets)) {
    wireEdgePush(edgeHeap, [dist, poles[0], neighbor]);
  }
  while (wired.size < poles.length && edgeHeap.length) {
    const [, a, b] = wireEdgePop(edgeHeap);
    if (wired.has(b) || degree.get(a) >= MAX_POLE_WIRES) continue;
    wires.push([a.entity_number, 5, b.entity_number, 5]);
    degree.set(a, degree.get(a) + 1);
    degree.set(b, degree.get(b) + 1);
    wired.add(b);
    for (const [dist, neighbor] of collectNearbyPoles(b, buckets)) {
      if (!wired.has(neighbor)) wireEdgePush(edgeHeap, [dist, b, neighbor]);
    }
  }
  if (wired.size !== poles.length)
    throw new Error("The layout has a disconnected power pole.");
  return wires;
}

function formatAnnotationLine(a) {
  const sectionLabel = a.section ? ` (section ${a.section})` : "";
  const fluidLabel = a.fluid ? " (pipe)" : "";
  const beltLabel = a.belt ? ` (belt ${a.belt})` : "";
  return `${a.kind}${sectionLabel}: ${title(a.item)}${fluidLabel}${beltLabel} ${formatRate(a.rate)}/min at (${a.x + 0.5}, ${a.y + 0.5})`;
}

function buildSectionPlans(plan, sections) {
  if (sections === 1) return [plan];
  for (const unit of plan.units) {
    if (
      !Array.isArray(unit.sectionCounts) ||
      unit.sectionCounts.length !== sections ||
      unit.sectionCounts.some((count) => !Number.isInteger(count) || count < 1) ||
      unit.sectionCounts.reduce((sum, count) => sum + count, 0) !== unit.count
    ) {
      throw new Error(`Invalid section split for ${unit.recipe}.`);
    }
  }
  return Array.from({ length: sections }, (_, sectionIndex) => ({
    ...plan,
    units: plan.units.map((unit) => ({
      ...unit,
      count: unit.sectionCounts[sectionIndex],
      crafts: unit.crafts / sections,
    })),
    inputs: plan.inputs.map((input) => ({
      ...input,
      rate: input.rate / sections,
    })),
    outputs: plan.outputs.map((output) => ({
      ...output,
      rate: output.rate / sections,
    })),
  }));
}

function arrangeSectionPlan(sectionPlan, compact) {
  return compact
    ? compactArrangement(sectionPlan)
    : arrange(sectionPlan, false, MAX_PER_COLUMN);
}

function buildArrangements(sectionPlans, compact) {
  const arrangementCache = new Map();
  const rawArrangements = [];
  for (const sectionPlan of sectionPlans) {
    const key = sectionPlan.units.map((unit) => unit.count).join(",");
    if (!arrangementCache.has(key)) {
      arrangementCache.set(key, arrangeSectionPlan(sectionPlan, compact));
    }
    rawArrangements.push(arrangementCache.get(key));
  }
  const sharedLeftEdge = Math.min(...rawArrangements.map((a) => a.leftEdge));
  const sharedRightEdge = Math.max(...rawArrangements.map((a) => a.rightEdge));
  const arrangements = rawArrangements.map((a, index) =>
    a.leftEdge === sharedLeftEdge && a.rightEdge === sharedRightEdge
      ? a
      : arrange(sectionPlans[index], compact, a.columnLimit, {
          leftEdge: sharedLeftEdge,
          rightEdge: sharedRightEdge,
        }),
  );
  return { arrangements, sharedLeftEdge, sharedRightEdge };
}

export function fitsPipeExtent(plan) {
  const sections = buildSectionPlans(plan, plan.sections);
  const { arrangements } = buildArrangements(sections, plan.layoutMode === "compact");
  return arrangements.every((arrangement) => arrangement.maxFluidSpan <= MAX_PIPE_EXTENT);
}

function closestPolePair(polesA, polesB) {
  let bestA = null;
  let bestB = null;
  let bestDist = Infinity;
  for (const a of polesA) {
    for (const b of polesB) {
      const dist = Math.hypot(
        a.position.x - b.position.x,
        a.position.y - b.position.y,
      );
      if (dist < bestDist) {
        bestDist = dist;
        bestA = a;
        bestB = b;
      }
    }
  }
  return { bestA, bestB, bestDist };
}

function bridgeSectionPower(
  sectionPolesList,
  sharedLeftEdge,
  sharedRightEdge,
  occupied,
  addPole,
) {
  // Bridge power between consecutive parallel sections using unoccupied interior
  // tiles so all sections share one connected power grid without blocking edges.
  for (let s = 0; s < sectionPolesList.length - 1; s++) {
    const { bestA, bestB, bestDist } = closestPolePair(
      sectionPolesList[s],
      sectionPolesList[s + 1],
    );
    if (!bestA || !bestB || bestDist <= 9) continue;
    const startTile = {
      x: Math.round(bestA.position.x - 0.5),
      y: Math.round(bestA.position.y - 0.5),
    };
    const goalTile = {
      x: Math.round(bestB.position.x - 0.5),
      y: Math.round(bestB.position.y - 0.5),
    };
    const corridor = {
      minX: Math.min(sharedLeftEdge + 1, startTile.x, goalTile.x),
      maxX: Math.max(sharedRightEdge - 1, startTile.x, goalTile.x),
      minY: Math.min(startTile.y, goalTile.y) - 2,
      maxY: Math.max(startTile.y, goalTile.y) + 2,
    };
    const path = findRelayPath(startTile, goalTile, occupied, corridor);
    if (!path)
      throw new Error("Unable to bridge power between parallel sections.");
    for (const step of path) {
      addPole(step.x, step.y);
    }
  }
}

function buildBlueprintMetadata(plan, sections, compact, hasFluids, annotations) {
  const intro = hasFluids
    ? "Inputs enter from the west (belts for items, pipes for fluids); outputs leave to the east. Connect the poles to power."
    : "Inputs enter from the west; outputs leave to the east. Connect the poles to power.";
  const lines = [intro];
  if (compact) {
    lines.push(
      "Compact layout: tightly packed machine columns and shared bus rows for separate material runs.",
    );
  }
  lines.push(
    ...annotations
      .filter((a) => a.kind !== "machine")
      .map(formatAnnotationLine),
    ...plan.warnings,
  );
  const baseLabel =
    "Router: " +
    (plan.outputs.length > 3
      ? `${plan.outputs.length} output targets`
      : plan.outputs.map((output) => title(output.name)).join(", "));
  const label = sections > 1 ? `${baseLabel} (${sections}×)` : baseLabel;
  return { description: lines.join("\n"), label };
}

function computeLayoutMetrics(entities, firstArrangement, compact, sections) {
  const extents = {
    left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity,
  };
  const materialCounts = {};
  for (const entity of entities) {
    const [width, height] = entitySize(entity);
    extents.left = Math.min(extents.left, entity.position.x - width / 2);
    extents.right = Math.max(extents.right, entity.position.x + width / 2);
    extents.top = Math.min(extents.top, entity.position.y - height / 2);
    extents.bottom = Math.max(extents.bottom, entity.position.y + height / 2);
    materialCounts[entity.name] = (materialCounts[entity.name] || 0) + 1;
  }
  const footprint = {
    width: extents.right - extents.left,
    height: extents.bottom - extents.top,
  };
  footprint.area = footprint.width * footprint.height;
  const bounds =
    compact || sections > 1
      ? {
          left: extents.left - 2,
          top: extents.top - 3,
          right: extents.right + 2,
          bottom: extents.bottom + 2,
        }
      : {
          left: firstArrangement.leftEdge - 2,
          top: firstArrangement.top - 3,
          right: firstArrangement.rightEdge + 2,
          bottom: Math.max(
            extents.bottom + 2,
            ...firstArrangement.columns.map(
              (column) =>
                (column.count - 1) * column.geometry.rowSpacing +
                column.geometry.size +
                1,
            ),
          ),
        };
  const materials = Object.entries(materialCounts).map(([name, count]) => ({
    name,
    count,
  }));
  return { bounds, footprint, materials };
}

export function createLayout(
  plan,
  { compact = plan.layoutMode === "compact" } = {},
) {
  if (plan.issues.length) throw new Error(plan.issues.join(" "));
  const sections = plan.sections ?? 1;
  const sectionPlans = buildSectionPlans(plan, sections);
  const { arrangements, sharedLeftEdge, sharedRightEdge } = buildArrangements(
    sectionPlans,
    compact,
  );
  for (const arrangement of arrangements) {
    if (arrangement.maxFluidSpan > MAX_PIPE_EXTENT) {
      throw new Error(
        `Fluid pipe network spans ${arrangement.maxFluidSpan} tiles (Factorio 2.0 limit is ${MAX_PIPE_EXTENT}). Use compact layout, faster machines, or reduce the target.`,
      );
    }
  }
  const tier = BELTS[plan.belt];
  const entities = [],
    occupied = new Set(),
    annotations = [],
    poles = [],
    sectionPolesList = [],
    sectionBounds = [];
  function add(name, x, y, extra = {}) {
    const entity = {
      entity_number: entities.length + 1,
      name,
      position: { x: x + 0.5, y: y + 0.5 },
      ...extra,
    };
    if (MACHINES[name]) {
      const size = MACHINES[name].size ?? 3;
      entity.position.x = x + (size % 2 === 0 ? 1 : 0.5);
      entity.position.y = y + (size % 2 === 0 ? 1 : 0.5);
    }
    const [width, height] = entitySize(entity);
    const left = entity.position.x - width / 2,
      top = entity.position.y - height / 2;
    if (!Number.isInteger(left) || !Number.isInteger(top))
      throw new Error(`Unaligned entity ${name} at (${entity.position.x}, ${entity.position.y}).`);
    for (let dx = 0; dx < width; dx++)
      for (let dy = 0; dy < height; dy++) {
        const key = `${left + dx},${top + dy}`;
        if (occupied.has(key))
          throw new Error(
            `Layout collision at ${key}. Please reduce this line and report the configuration.`,
          );
        occupied.add(key);
      }
    entities.push(entity);
    return entity;
  }
  const outputInserterExtra =
    plan.outputStackSize > 1
      ? { direction: WEST, override_stack_size: plan.outputStackSize }
      : { direction: WEST };
  const outputInserterName =
    plan.outputStackSize > 1 ? "stack-inserter" : "fast-inserter";

  function placeSection(sectionPlan, arrangement, yShift, sectionNumber) {
    const sectionPoles = [];
    const startIndex = entities.length;
    const ctx = {
      add,
      tier,
      compact,
      yShift,
      annotations,
      outputInserterName,
      outputInserterExtra,
      belt: (x, y, direction) => add(plan.belt, x, y + yShift, { direction }),
      underground: (x, y, direction, type) =>
        add(tier.underground, x, y + yShift, { direction, type }),
      pipe: (x, y) => add("pipe", x, y + yShift),
      undergroundPipe: (x, y, direction) =>
        add("pipe-to-ground", x, y + yShift, { direction }),
      pole: (x, y) => {
        const p = add("medium-electric-pole", x, y + yShift);
        poles.push(p);
        sectionPoles.push(p);
        return p;
      },
    };
    placeBuses(ctx, sectionPlan, arrangement, sectionNumber);
    const sectionTag = sectionNumber ? { section: sectionNumber } : {};
    const lastX = arrangement.columns.at(-1).x;
    for (const column of arrangement.columns) {
      placeColumn(ctx, column, column.x === lastX, sectionTag);
    }
    let minY = Infinity,
      maxY = -Infinity;
    for (let i = startIndex; i < entities.length; i++) {
      const entity = entities[i];
      const [, height] = entitySize(entity);
      minY = Math.min(minY, entity.position.y - height / 2);
      maxY = Math.max(maxY, entity.position.y + height / 2);
    }
    sectionPolesList.push(sectionPoles);
    sectionBounds.push({
      section: sectionNumber ?? 1,
      top: minY,
      bottom: maxY,
    });
    return maxY;
  }

  let previousBottom = null;
  for (let s = 0; s < sections; s++) {
    const arrangement = arrangements[s];
    const sectionTop = arrangement.top;
    const gap = compact ? 1 : SECTION_GAP;
    const yShift = s === 0 ? 0 : previousBottom + gap - sectionTop;
    previousBottom = placeSection(
      sectionPlans[s],
      arrangement,
      yShift,
      sections > 1 ? s + 1 : null,
    );
  }

  bridgeSectionPower(
    sectionPolesList,
    sharedLeftEdge,
    sharedRightEdge,
    occupied,
    (x, y) => poles.push(add("medium-electric-pole", x, y)),
  );

  const emittedMachines = entities.filter((entity) => MACHINES[entity.name]).length;
  if (emittedMachines !== plan.machineCount)
    throw new Error(`Emitted ${emittedMachines} machines, expected ${plan.machineCount}.`);
  const wires = buildPoleWires(poles);
  const hasFluids = arrangements.some((a) => a.buses.some((bus) => bus.fluid));
  const { description, label } = buildBlueprintMetadata(
    plan,
    sections,
    compact,
    hasFluids,
    annotations,
  );
  const blueprint = {
    blueprint: {
      item: "blueprint",
      label,
      description,
      version: 562949953421312,
      icons: plan.outputs
        .slice(0, 4)
        .map((output, i) => ({
          signal: { type: "item", name: output.name },
          index: i + 1,
        })),
      entities,
      wires,
    },
  };
  const { bounds, footprint, materials } = computeLayoutMetrics(
    entities,
    arrangements[0],
    compact,
    sections,
  );
  return {
    blueprint,
    annotations,
    bounds,
    footprint,
    sections,
    sectionBounds,
    materials,
  };
}
