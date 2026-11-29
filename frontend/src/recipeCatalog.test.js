import {
  MACHINES,
  RECIPES,
  fluidIngredients,
  isFluidIngredient,
  isFluidName,
  solidIngredients,
} from "./recipeCatalog.js";
import {
  DEFAULT_CONFIG,
  canCraft,
  factoryFor,
  recipeById,
} from "./planner.js";
import { fluidMachineDirection } from "./layout.js";

// Base Factorio 2.0.72 input fluid-box ports supported by layout.js.
const SUPPORTED_FLUID_MACHINES = new Set([
  "assembling-machine-2",
  "assembling-machine-3",
  "chemical-plant",
  "electromagnetic-plant",
]);

test("A1: every catalog recipe has a unique ID and a single positive solid result matching its ID", () => {
  const ids = new Set();
  for (const recipe of RECIPES) {
    expect(ids.has(recipe.id), `duplicate recipe ${recipe.id}`).toBe(false);
    ids.add(recipe.id);
    expect(recipe.results, recipe.id).toHaveLength(1);
    expect(recipe.results[0].name, recipe.id).toBe(recipe.id);
    expect(recipe.results[0].amount, recipe.id).toBeGreaterThan(0);
    expect(isFluidIngredient(recipe.results[0]), recipe.id).toBe(false);
    expect(isFluidName(recipe.results[0].name), recipe.id).toBe(false);
    expect(recipe.time, recipe.id).toBeGreaterThan(0);
  }
});

test("A2: every catalog recipe satisfies layout solid-slot and fluid-port feasibility constraints", () => {
  for (const recipe of RECIPES) {
    const ingredientNames = new Set();
    for (const ingredient of recipe.ingredients) {
      expect(ingredientNames.has(ingredient.name), `${recipe.id}:${ingredient.name}`).toBe(false);
      ingredientNames.add(ingredient.name);
      expect(ingredient.amount, `${recipe.id}:${ingredient.name}`).toBeGreaterThan(0);
      expect(isFluidIngredient(ingredient), `${recipe.id}:${ingredient.name}`).toBe(
        isFluidName(ingredient.name),
      );
    }
    const solids = solidIngredients(recipe).length;
    const fluids = fluidIngredients(recipe).length;
    expect(solids, recipe.id).toBeLessThanOrEqual(4);
    expect(fluids, recipe.id).toBeLessThanOrEqual(2);
    if (fluids > 0) expect(solids, `${recipe.id} fluid+solids`).toBeLessThanOrEqual(2);
    if (fluids === 2) expect(recipe.category, `${recipe.id} 2-fluid category`).toBe("chemistry");
    if (solids === 4) {
      for (const [factory, machine] of Object.entries(MACHINES)) {
        if (canCraft(factory, recipe)) {
          expect(machine.size, `${recipe.id} on ${factory}`).toBe(3);
        }
      }
    }
    if (fluids > 0) {
      for (const factory of Object.keys(MACHINES)) {
        if (canCraft(factory, recipe)) {
          expect(SUPPORTED_FLUID_MACHINES.has(factory), `${recipe.id} fluid on ${factory}`).toBe(true);
          expect([0, 4, 8, 12]).toContain(fluidMachineDirection(factory));
        }
      }
    }
  }
});

test("A3: recipe dependency graph is acyclic and every recipe has a non-Space Age default factory", () => {
  const visited = new Set();
  const visiting = new Set();
  function visit(id) {
    expect(visiting.has(id), `cycle at ${id}`).toBe(false);
    if (visited.has(id)) return;
    visiting.add(id);
    const recipe = recipeById[id];
    if (recipe) {
      for (const ingredient of recipe.ingredients) {
        if (Object.hasOwn(recipeById, ingredient.name)) visit(ingredient.name);
      }
    }
    visiting.delete(id);
    visited.add(id);
  }
  for (const recipe of RECIPES) {
    visit(recipe.id);
    const defaultFactory = factoryFor(recipe, DEFAULT_CONFIG);
    expect(canCraft(defaultFactory, recipe), recipe.id).toBe(true);
    expect(MACHINES[defaultFactory].spaceAge, `${recipe.id}:${defaultFactory}`).toBe(false);
  }
});
