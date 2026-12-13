# Factorio Router

Configure a production line, inspect its layout, and export a Factorio 2.0 blueprint. Everything runs in the browser. No account, backend, Python installation, Helmod mod, or external blueprint viewer is required.

[**Open Factorio Router →**](https://afloresescarcega.github.io/factorio-router/)

[![GitHub Pages deployment](https://github.com/afloresescarcega/factorio-router/actions/workflows/deploy-pages.yml/badge.svg)](https://github.com/afloresescarcega/factorio-router/actions/workflows/deploy-pages.yml)
[![Quality Gate Status](https://sonarcloud.io/api/project_badges/measure?project=afloresescarcega_factorio-router&metric=alert_status)](https://sonarcloud.io/summary/new_code?id=afloresescarcega_factorio-router)

![Factorio Router showing output targets, input supply limits, machine settings, and a generated electronic-circuit blueprint](docs/images/factorio-router.jpg)

## What you can do

- Set up to 58 output targets and available input rates in items/min, items/sec, or full-belt equivalents (with fluid supplies in fluid/min or fluid/sec), with planned utilization for each input, intermediate and output belt.
- Use yellow, red, blue, or Space Age green belts, with independent optional input and output stacks of 2–4 items, plus automatic pipe buses and underground pipe crossings for fluid-ingredient recipes such as plastic bars, sulfur, batteries, electric engine units, and processing units.
- Build intermediate products automatically or supply them externally.
- Choose machine and belt tiers, enforce a machine budget, and override counts per recipe. Space Age plans can use a 4×4 electromagnetic plant and its built-in productivity for supported electronics recipes.
- Turn Space Age on to show green belts, belt stacking, and the electromagnetic-plant option; it is off by default.
- Enable compact placement to reduce the footprint and keep long pipe runs within reach.
- Inspect the exact exported layout with zoom, input/output labels, and a complete build list.
- Copy or download a blueprint string. Optional Helmod imports become editable in the same planner.

## Run

Use Node.js 22.13+ (or 24+).

```sh
cd frontend
npm ci
npm start
```

Open the local URL printed by Vite. `npm run build` produces a static site in `frontend/dist`, including support for GitHub Pages subpaths. The existing Pages workflow builds and deploys that directory.

## Plan a line

1. Choose one or more outputs and their target rates. The unit selector switches the workspace between **items/min**, **items/s**, and **Belts**, converting existing targets and supply limits together. One belt means both lanes at the selected belt tier and the relevant input/output stack height. For example, 0.5 green belts at 4 high means 120 items/s or 7,200 items/min. The planner uses both lanes before adding a belt for the material that needs it. In Belts mode, changing the tier or stack height changes the requested item rate. Item-based targets stay fixed.
2. Choose an assembler tier, belt tier, and total machine budget. Turn on **Space Age** to enable green belts, stacking, and the optional electromagnetic plant for compatible electronics recipes. Enable automatic intermediates to include recipes such as gears and cable. Enable electric smelting to start from ore. Turn on **Compact layout** to pack columns closer together.
3. Enter available input rates, or leave them blank for unlimited supply. On phones, tap **Machines & transport** or **Input supply** to open those settings. You can supply any intermediate externally from the production table. With **Space Age** enabled, select **Use stack inserters** for two-high outputs on every local producer, including intermediates. Expand **Belt stacking** to change the height or specify inputs that arrive already stacked. The two settings are independent. Stacking defaults to off and works with every belt tier.
4. Expand **Belt loads** to see each belt’s planned demand, capacity, and lane use. Connect each numbered entrance at the rate shown in the layout. An input marked **Feed both lanes** needs supply on both sides. The output target meter counts only the exported amount. The belt list also counts material used by downstream machines. Use **Expand layout** for more space, zoom in and drag or scroll to pan, then use **Fit** to see the whole line. Dashed lines mark underground connections. The build list shows all required entities. The footprint next to the view tabs gives the width and height in tiles.
5. Copy or download the blueprint string and import it through Factorio's blueprint library. Connect power and supply each marked input.

Changes recalculate the plan and preview together. Machine counts are sized automatically and may be overridden per recipe. Invalid targets and insufficient input, belt, or machine capacity block export; correcting them regenerates it. The app never retains an old blueprint as though it matched an invalid configuration.

### When the router adds a belt

With green belts, assembling machine 2, electric smelting and compact placement, **4 advanced circuits/s** needs **40 copper cable/s**. A [green belt carries 30 items/s per lane](https://wiki.factorio.com/Transport_belts/Physics). The cable collectors feed both sides of one belt, using 66.67% of its capacity. The final circuit output uses 6.67% of its own belt. This example fits in one section with 142 machines. Two-high output stacking reduces it to 127 machines and a single cable lane.

For **15 iron gears/s** on yellow belts, supply 30 iron plates/s through two numbered entrances. Each belt feeds its own columns. The gear outputs share one belt. With two-high incoming plates, the same target needs just one input belt.

## Supported scope and assumptions

- A curated catalog of **58 vanilla Factorio 2.0.72 recipes** — including all six craftable vanilla science packs (automation, logistic, military, chemical, production, and utility) and their intermediates — using solid ingredients (plus piped fluid inputs for fluid-ingredient recipes) and one solid result. Each recipe supports up to four solid ingredients, up to two solid inputs plus one fluid input, or up to two fluid inputs. Space Age recipe categories are used for electronics and pressing recipes.
- Assembling machines 1–3, electric furnaces, chemical plants (for single- or dual-fluid-input, solid-output chemistry such as plastic bars, batteries, and sulfur), and the Space Age electromagnetic plant. Fluid-ingredient assembling recipes require assembling machine 2 or higher (or the electromagnetic plant for `electronics-with-fluid` recipes in Space Age). The plant is 4×4, has crafting speed 2, and applies its built-in 50% productivity only to recipes that allow productivity. Research bonuses, modules, beacons, and quality are not modeled. Manufacturing a mining drill or pump as an item is supported; placing it to mine or pump is not.
- Yellow, red, blue, and Space Age turbo (green) transport belts, with matching splitters and undergrounds, plus pipes and underground pipes (`pipe` and `pipe-to-ground`) for fluid ingredients. Each solid material has one or more dedicated eastbound belts. Each fluid input has an eastbound pipe that taps vertically into each fluid-consuming column and ducks under belts via underground pipes. Local producers feed downstream consumers; final output continues to the right edge. Green belts require Space Age and Turbo transport belt research.
- Recipes are ordered by dependency (placing fluid-consuming branches first so pipe runs stay short and within Factorio 2.0's 320-tile pipeline extent). Standard columns wrap after at most 12 machines. The default machine budget is 200 (configurable up to 1,000). Optional compact placement uses tighter machine and bus spacing, fits column widths to their ingredient lanes, compares column heights, and reuses bus rows for material runs that do not overlap. This can avoid extra sections and the associated rounding of machine counts. The search does not guarantee the smallest possible factory.
- The layout uses one fast input inserter for the first ingredient (and a centerline underground feed with a fast inserter for a fourth solid ingredient such as flying robot frames), long-handed inserters for the second and third solid ingredients, and a fast output inserter by default. Machine sizing takes the maximum required by crafting time and conservative transfer budgets: **90 items/min per fast inserter and 45 items/min per long-handed inserter**, without assuming extra input hand capacity. With output stacking enabled, each output uses a **stack inserter with its hand explicitly limited to the selected height**, budgeted at 90 × height items/min. Input transfer budgets remain unchanged. Stacking can improve transport capacity without improving a recipe's input bottleneck.
- Unstacked yellow, red, blue and green belts carry **900 / 1,800 / 2,700 / 3,600 items/min** respectively across both lanes. External supplies use the input stack height. Local production uses the output height. Each vertical collector wraps at one lane because all its inserters drop on the same side. For bus rates above one lane, a [splitter](https://wiki.factorio.com/Belt_transport_system#Splitters) and underground crossing feed the bus from opposite sides.
- Only recipes touching an overloaded material are divided into groups for its extra belts. The producer and consumers use matching shares, including any requested surplus. The planner tries to split at whole machines and rounds up each group where necessary. Duplicate target rows are combined before sizing.
- A pipe is budgeted at **72,000 fluid/min (1,200 fluid/s)**. The planner checks the smallest feasible number of whole sections against pipe throughput and the 320-tile pipeline extent. Separate sections share one power grid and have aligned west entrances and east exits. Fluid limits use fluid/min or fluid/s.
- Green belts and stacking require Space Age. The switch is off by default; native JSON plans that use a turbo belt or stack height above 1 must now set `"spaceAge": true`. Inputs must arrive in stacks of at least the selected height; the blueprint does not stack incoming items. Output height 2 requires Stack inserter research; heights 3 and 4 require Transport belt capacity 1 and 2 respectively (or higher). Stack inserters wait for a full batch, so startup and very low-rate output are intermittent. Belt heights and entity prototypes follow [Wube's Space Age entity data](https://github.com/wube/factorio-data/blob/2.0.72/space-age/prototypes/entity/entities.lua) and [research data](https://github.com/wube/factorio-data/blob/2.0.72/space-age/prototypes/technology.lua).
- Input limits describe available supply; they do not add circuit-controlled rate limiters. Rates are planning estimates, not a tick-by-tick simulation. Actual output depends on sufficient power, supply, and belt loading. Layout geometry and connectivity have automated verification, but these blueprints still need in-game acceptance and throughput testing.
- Fluid-output recipes, oil refineries, rocket silos (space science), burner fuel, mining, modules, quality, recycling, other Space Age machines and recipes, modded recipes, and cyclic recipes require dedicated layout support and are not synthesized. Ingredients outside the catalog, such as explosives, lubricant, petroleum gas, sulfuric acid, and water, are listed explicitly as externally supplied inputs. Green transport support does not add green-belt manufacturing recipes.

Recipe values come from [Wube's versioned game data](https://github.com/wube/factorio-data/blob/2.0.72/base/prototypes/recipe.lua). Export encoding follows the [blueprint string format](https://wiki.factorio.com/Blueprint_string_format), with Factorio 2.0 cardinal directions, grid-aligned entity centers, and explicit copper wires. Inserter sizing assumptions are conservative relative to the [documented transfer measurements](https://wiki.factorio.com/Inserters).

## Optional CLI and Helmod import

Choose **Import Helmod** in the header to load a line. The panel accepts production lines using supported machines and recipes. It preserves machine counts, rounds positive fractional counts up, recalculates rates using this layout's transfer assumptions, and loads editable output targets, external inputs, and machine overrides. Electromagnetic-plant imports enable Space Age automatically. Helmod modules, beacons, and non-normal quality settings are reported as ignored; built-in electromagnetic-plant productivity is included where recipes allow it. Unsupported recipes, incompatible machines, nonfinite counts, and insufficient intermediate production produce errors instead of partial blueprints.

The same JavaScript planner is available from the CLI:

```sh
cd frontend
node cli.mjs --plan < examples/circuits.json
node cli.mjs --plan < examples/science.json
node cli.mjs --plan --compact < examples/science.json
node cli.mjs --plan --compact < examples/all-science.json
node cli.mjs --plan < examples/splitters-compact.json
node cli.mjs --plan < examples/stacked-green-cable.json
node cli.mjs --plan < examples/em-circuits.json
node cli.mjs --plan < examples/processing-units.json
```

The splitter example makes **84 splitters/min from ore**, using assembling machines 3 and blue belts. Both layouts use **113 machines**. Standard placement occupies **265 × 97 tiles**, while compact placement occupies **111 × 42 tiles**, about **82% less bounding area**. These dimensions describe the exported entities; machine sizing and the assumptions above apply equally to both layouts.

Native JSON plans accept `"rateUnit": "items/min"` (the default), `"items/s"`, or `"belts"`. This unit applies to every output rate and input supply limit. `inputStackSize` and `outputStackSize` independently accept integers 1–4 and default to 1. The stacked green cable example requests **120 cable/s**, uses **40 machines**, and requires **60 copper plates/s** arriving stacked. Its output fills one stacked green lane, or 50% of the belt. The Helmod adapter accepts the same belt and stack settings, recalculates transfer capacity, and always returns canonical items/min rates.

Without `--plan`, the CLI reads a Helmod export from standard input. Add `--compact` to either input format to request compact placement, or set `"layoutMode": "compact"` in a native JSON plan. The default is `"standard"`. The Helmod adapter also accepts `processHelmodString(exportString, { layoutMode: "compact" })`, and importing a Helmod line in the app keeps the current layout selection. `--debug` writes plan and blueprint JSON to stderr; stdout always contains only the blueprint string. Exit status is nonzero for invalid or infeasible plans. The old export sample is retained in `examples/legacy-helmod.txt`; its burner factories are intentionally outside the supported scope.

The previous Python prototype has been retired. Its source remains in Git history; it no longer needs separate dependencies or CI. Helmod decoding remains an optional adapter to the shared JavaScript engine.

## Architecture

The data flow is deliberately small:

```text
Output targets + supply/machine limits ─> planner.js ─┐
                                                    ├─> layout.js ─> Blueprint JSON ─> SVG preview
Optional Helmod export ─> main.js adapter ────────────┘                      └─────────> blueprintFactory.js ─> export
```

- `frontend/src/recipeCatalog.js`: versioned, readable recipe and machine data.
- `frontend/src/planner.js`: material balance, intermediate expansion, sizing, constraints.
- `frontend/src/beltRoutes.js` assigns material rates and machine groups to individual belts.
- `frontend/src/transport.js`: belt tiers, stack-height validation, and shared rate conversion.
- `frontend/src/layout.js`: deterministic placement, isolated buses, collision checks, power wires, and input/output annotations.
- `frontend/src/BlueprintPreview.jsx`: a schematic drawn directly from the exported entities. No sprite download, rendering engine, or external viewer.
- `frontend/src/App.jsx`: configuration, production table, preview, build list, and export.
- `frontend/src/main.js` / `helmodFactory.js`: optional Helmod adapter and Lua-table decoder.
- `frontend/src/blueprintFactory.js`: blueprint JSON compression and encoding.
- `frontend/validator/`: CLI/test schema and vanilla-name validation.

The browser bundles React, ReactDOM, pako and local fonts from Fontsource. Ajv is an explicit CLI dependency; Vite, Vitest, jsdom, and Testing Library are development tooling. Create React App, the unused `factorio-blueprint` library, web-vitals, and the duplicate Python generator are removed.

## Verify

```sh
cd frontend
npm test
npm run test:coverage
npm run build
```

The GitHub Pages workflow runs the tests and production build before deploying pushes to `main`. To inspect or rerun a deployment, open [Pages deployment history](https://github.com/afloresescarcega/factorio-router/actions/workflows/deploy-pages.yml).

Tests cover material conservation, shared intermediates, supply and machine limits, invalid input recovery, UI export behavior, native/Helmod CLI input, and codec round trips. Layout tests reconstruct directed belt transport and undirected fluid pipe graphs from exported entities to verify ingredient isolation and connectivity, underground belt and pipe pairing, rotated machine fluid-port alignment, grid alignment, no overlaps, electrical coverage, wire reach, multi-output lines, and wrapped columns. Every catalog recipe is also checked against the existing blueprint schema and vanilla entity/item/recipe names.

Space Age regression tests check all 16 input/output height combinations on all four belt tiers in all three rate units, lane and full-belt boundaries, shared intermediate demand, numbered parallel belts, stack-inserter hand settings, and all 58 outputs together in both layouts. UI tests cover unit conversion, stack toggles, fluid pipe supply and preview, invalid-export recovery, and imports. These checks verify calculations and exported structure; they do not replace an in-game throughput test with the required research and stacked supply.

Future support should extend the catalog only when the layout can actually route the new recipe. The next substantial feature is fluid-output and oil-refinery/multi-fluid layout support with in-game fixtures, rather than another prerequisite mod or an unrestricted recipe picker.
