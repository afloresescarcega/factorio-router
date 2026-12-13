import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { HelmodFactory } from "./src/helmodFactory.js";
import { decodeBlueprint } from "./src/blueprintFactory.js";

const run = (input, args = []) =>
  spawnSync(
    process.execPath,
    [fileURLToPath(new URL("./cli.mjs", import.meta.url)), ...args],
    { input, encoding: "utf8" },
  );
const helmod = HelmodFactory.encodeHelmod({
  root: {
    type: "recipe",
    name: "iron-gear-wheel",
    factory: { name: "assembling-machine-1", count: 1 },
  },
});

test("native CLI normalizes second and belt units and validates Space Age entities", () => {
  for (const [rateUnit, rate] of [["items/min", 7200], ["items/s", 120], ["belts", 0.5]]) {
    const result = run(JSON.stringify({
      spaceAge: true, belt: "turbo-transport-belt", inputStackSize: 4, outputStackSize: 4,
      rateUnit, outputs: [{ recipe: "copper-cable", rate }], layoutMode: "compact",
    }), ["--plan"]);
    assert.equal(result.status, 0, result.stderr);
    const blueprint = decodeBlueprint(result.stdout.trim()).blueprint;
    assert.match(blueprint.description, /7,200\/min/);
    assert.ok(blueprint.entities.some((entity) => entity.name === "turbo-underground-belt"));
    const inserters = blueprint.entities.filter((entity) => entity.name === "stack-inserter");
    assert.equal(inserters.length, 40);
    assert.ok(inserters.every((entity) => entity.override_stack_size === 4));
  }
});

test("native CLI requires the Space Age switch for turbo belts and stacking", () => {
  for (const patch of [
    { belt: "turbo-transport-belt" },
    { inputStackSize: 2 },
    { outputStackSize: 2 },
  ]) {
    const result = run(JSON.stringify({
      outputs: [{ recipe: "copper-cable", rate: 60 }], ...patch,
    }), ["--plan"]);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /Enable Space Age to use/);
  }
});

test("native CLI never emits blueprints for invalid Space Age constraints", () => {
  for (const patch of [
    { outputStackSize: 5 }, { inputStackSize: 1.5 }, { rateUnit: "belt/s" },
    { inputLimits: { "copper-plate": 0.249 } },
  ]) {
    const result = run(JSON.stringify({
      spaceAge: true, belt: "turbo-transport-belt", rateUnit: "belts", inputStackSize: 4, outputStackSize: 4,
      outputs: [{ recipe: "copper-cable", rate: 0.5 }], ...patch,
    }), ["--plan"]);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.ok(result.stderr.length > 0);
  }
});

test("native CLI only doubles the saturated belt and falls back to sections for pipe limits", () => {
  for (const [patch, description] of [
    [{ outputs: [{ recipe: "copper-cable", rate: 1.01 }] }, /Copper cable \(belt 2\)/],
    [{ inputStackSize: 1, outputs: [{ recipe: "copper-cable", rate: 0.75 }] }, /Copper plate \(belt 2\)/],
    [{ rateUnit: "items/min", outputs: [{ recipe: "sulfur", rate: 4900 }] }, /Split into 2 parallel sections/],
  ]) {
    const result = run(JSON.stringify({
      spaceAge: true, belt: "turbo-transport-belt", rateUnit: "belts", inputStackSize: 4, outputStackSize: 4,
      ...patch,
    }), ["--plan", "--compact"]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stderr, /passed schema/);
    const blueprint = decodeBlueprint(result.stdout.trim()).blueprint;
    assert.equal(blueprint.label.includes("(2×)"), patch.outputs[0].recipe === "sulfur");
    assert.match(blueprint.description, description);
  }
});

test("CLI example plans electronic circuits on the electromagnetic plant in both layouts", () => {
  const example = readFileSync(new URL("./examples/em-circuits.json", import.meta.url), "utf8");
  for (const args of [["--plan"], ["--plan", "--compact"]]) {
    const result = run(example, args);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stderr, /passed schema/);
    const blueprint = decodeBlueprint(result.stdout.trim()).blueprint;
    assert.ok(blueprint.entities.some((entity) => entity.name === "electromagnetic-plant"));
    assert.ok(blueprint.entities.some((entity) => entity.recipe === "electronic-circuit"));
  }
});

test("CLI example plans processing units with fluid pipes in both layouts", () => {
  const example = readFileSync(new URL("./examples/processing-units.json", import.meta.url), "utf8");
  for (const args of [["--plan"], ["--plan", "--compact"]]) {
    const result = run(example, args);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stderr, /passed schema/);
    const blueprint = decodeBlueprint(result.stdout.trim()).blueprint;
    assert.ok(blueprint.entities.some((entity) => entity.recipe === "processing-unit"));
    assert.ok(blueprint.entities.some((entity) => entity.name === "chemical-plant" && entity.recipe === "plastic-bar"));
    assert.ok(blueprint.entities.some((entity) => entity.name === "pipe"));
    assert.ok(blueprint.entities.some((entity) => entity.name === "pipe-to-ground"));
  }
});

test("CLI example plans all six vanilla science packs in both layouts", () => {
  const example = readFileSync(new URL("./examples/all-science.json", import.meta.url), "utf8");
  for (const args of [["--plan"], ["--plan", "--compact"]]) {
    const result = run(example, args);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stderr, /passed schema/);
    const blueprint = decodeBlueprint(result.stdout.trim()).blueprint;
    for (const pack of [
      "automation-science-pack",
      "logistic-science-pack",
      "military-science-pack",
      "chemical-science-pack",
      "production-science-pack",
      "utility-science-pack",
    ]) {
      assert.ok(blueprint.entities.some((entity) => entity.recipe === pack), pack);
    }
  }
});

test("CLI accepts optional Helmod and keeps stdout clean even in debug mode", () => {
  for (const args of [[], ["--debug"]]) {
    const result = run(helmod, args);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim().split("\n").length, 1);
    assert.equal(
      decodeBlueprint(result.stdout.trim()).blueprint.item,
      "blueprint",
    );
    assert.match(result.stderr, /passed schema/);
  }
});

test("CLI accepts a native production plan with no Helmod", () => {
  const result = run(
    JSON.stringify({ outputs: [{ recipe: "electronic-circuit", rate: 60 }] }),
    ["--plan"],
  );
  assert.equal(result.status, 0, result.stderr);
  assert.ok(
    decodeBlueprint(result.stdout.trim()).blueprint.entities.some(
      (entity) => entity.recipe === "electronic-circuit",
    ),
  );
});

test("CLI supports compact native configuration and --compact for both input formats", () => {
  const input = { outputs: [{ recipe: "electronic-circuit", rate: 60 }] };
  const standard = run(JSON.stringify(input), ["--plan"]);
  const compact = run(JSON.stringify(input), ["--plan", "--compact"]);
  const configured = run(JSON.stringify({ ...input, layoutMode: "compact" }), [
    "--plan",
  ]);
  for (const result of [standard, compact, configured])
    assert.equal(result.status, 0, result.stderr);
  assert.equal(compact.stdout, configured.stdout);
  assert.notEqual(compact.stdout, standard.stdout);
  const compactHelmod = run(helmod, ["--compact", "--debug"]);
  assert.equal(compactHelmod.status, 0, compactHelmod.stderr);
  assert.match(compactHelmod.stderr, /"layoutMode": "compact"/);
  assert.notEqual(compactHelmod.stdout, run(helmod).stdout);
  assert.equal(
    decodeBlueprint(compactHelmod.stdout.trim()).blueprint.entities.filter(
      (entity) => entity.recipe === "iron-gear-wheel",
    ).length,
    1,
  );
});

test("CLI fails cleanly on invalid or infeasible inputs without emitting a blueprint", () => {
  for (const [input, args] of [
    ["bad!", []],
    ["{", ["--plan"]],
    [JSON.stringify({ inputLimits: { "iron-plate": 0 } }), ["--plan"]],
    [JSON.stringify({ layoutMode: "unknown" }), ["--plan"]],
  ]) {
    const result = run(input, args);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.ok(result.stderr.length > 0);
  }
});
