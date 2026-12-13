import { rateExceeds, requiredLanes } from "./transport.js";
import { solidIngredients } from "./recipeCatalog.js";

export function splitCount(total, sections) {
  const base = Math.floor(total / sections);
  const remainder = total % sections;
  return Array.from({ length: sections }, (_, index) => base + (index < remainder ? 1 : 0));
}

function gcd(a, b) {
  while (b) [a, b] = [b, a % b];
  return a;
}

// Divide one material's traffic among the minimum number of belts. Prefer
// boundaries at whole machines shared by all its producers and consumers.
// For example, 11 cable assemblers can feed two belts in groups of 6 and 5.
function beltBoundaries(rate, capacity, commonDivisor) {
  const count = requiredLanes(rate, capacity);
  if (count === 1) return [1];
  const largestShare = Math.ceil(commonDivisor / count) / commonDivisor;
  const parts = rateExceeds(rate * largestShare, capacity) ? count : commonDivisor;
  const base = Math.floor(parts / count);
  return Array.from({ length: count }, (_, i) =>
    ((i + 1) * base + Math.min(i + 1, parts % count)) / parts,
  );
}

function machineDivisors(steps) {
  const divisors = new Map();
  for (const { materials, minimum } of steps) {
    for (const name of materials)
      divisors.set(name, gcd(divisors.get(name) ?? 0, minimum));
  }
  return divisors;
}

// A recipe only wraps where one of its own belts changes. With two incoming
// belts and three outgoing belts, the column groups end at 1/3, 1/2, 2/3, 1.
// Every consumer uses the same fractions as the producer, including surplus.
function machineGroups(step, boundaries) {
  const materials = step.materials.filter((name) => boundaries.has(name));
  const ends = new Set(materials.flatMap((name) => boundaries.get(name)));
  let start = 0;
  return [...ends].sort((a, b) => a - b).map((end) => {
    const share = end - start;
    start = end;
    const routes = Object.fromEntries(materials.map((name) => [
      name, boundaries.get(name).findIndex((limit) => end <= limit),
    ]));
    const required = requiredLanes(step.crafts * share, step.capacity);
    return { share, routes, required };
  });
}

export function routeBelts(units, traffic, sections, capacityFor, maxMachines) {
  const steps = units.map((unit) => {
    const capacity = capacityFor(unit);
    const crafts = unit.crafts / sections;
    return {
      recipe: unit.recipe,
      materials: [unit.recipe, ...solidIngredients(unit).map((item) => item.name)],
      capacity,
      crafts,
      minimum: requiredLanes(crafts, capacity),
    };
  });
  const divisors = machineDivisors(steps);
  const boundaries = new Map();
  const transport = traffic.map((entry) => {
    const perSectionRate = entry.rate / sections;
    if (entry.type === "fluid") return { ...entry, perSectionRate };
    // Bound work while the user edits an infeasible target.
    if (rateExceeds(perSectionRate, maxMachines * entry.beltCapacity))
      throw new Error(`Too many belts for ${entry.name}. Reduce the target or increase belt capacity.`);
    const ends = beltBoundaries(perSectionRate, entry.beltCapacity, divisors.get(entry.name));
    boundaries.set(entry.name, ends);
    const beltRates = ends.map((end, i) => perSectionRate * (end - (ends[i - 1] ?? 0)));
    return { ...entry, perSectionRate, belts: ends.length * sections, beltRates };
  });
  const groups = new Map(steps.map((step) => [step.recipe, machineGroups(step, boundaries)]));
  return { sections, transport, groups };
}
