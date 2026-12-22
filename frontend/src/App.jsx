import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { RECIPES, MACHINES, isFluidName } from "./recipeCatalog.js";
import {
  BELTS,
  DEFAULT_CONFIG,
  MAX_MACHINES,
  MAX_OUTPUT_RATE,
  MAX_OUTPUTS,
  canCraft,
  planProduction,
  productivityFor,
  recipeById,
  title,
  formatRate,
} from "./planner.js";
import { createLayout, MAX_PIPE_EXTENT } from "./layout.js";
import { encodeBlueprint } from "./blueprintFactory.js";
import { planHelmodString } from "./main.js";
import BlueprintPreview from "./BlueprintPreview.jsx";
import {
  RATE_UNITS,
  convertRateUnit,
  fluidRateScale,
  numericRate,
  rateExceeds,
  rateScale,
  requiredLanes,
} from "./transport.js";
import { Icon, InventorySymbols, ItemIcon } from "./Icons.jsx";
import "./App.css";

// Mirror Factorio's crafting-menu tabs so players find items where the game puts them.
const RECIPE_GROUPS = [
  ["Logistics", /belt|splitter|inserter|pole|substation|pipe|pump|^rail$/],
  ["Production", /drill|assembling|furnace|^lab$|radar|solar|repair|module/],
  ["Combat", /wall|turret|magazine|gun|grenade|shell|rocket/],
  ["Intermediate products", /./],
];
const GROUPED_RECIPES = RECIPE_GROUPS.map(([name]) => [name, []]);
for (const recipe of RECIPES) {
  const index = RECIPE_GROUPS.findIndex(([, pattern]) => pattern.test(recipe.id));
  GROUPED_RECIPES[index][1].push(recipe);
}
// Intermediates first: they are what most lines are built to make.
const GROUP_ORDER = [3, 0, 1, 2];

function SettingsPanel({ heading, icon, unit, children }) {
  const panel = useRef(null);
  useEffect(() => {
    const narrow = globalThis.matchMedia?.("(max-width: 760px)");
    if (!narrow) return;
    const resize = () => {
      panel.current.open = !narrow.matches;
    };
    resize();
    narrow.addEventListener("change", resize);
    return () => narrow.removeEventListener("change", resize);
  }, []);
  return (
    <details className="panel settings-panel" open ref={panel}>
      <summary className="section-heading">
        <h2>
          <Icon name={icon} size={20} /> {heading}
        </h2>
        {unit && <span className="unit">{unit}</span>}
        <Icon name="chevron" size={15} />
      </summary>
      <div className="panel-body">{children}</div>
    </details>
  );
}

function ItemSelect({ item, children, ...props }) {
  return (
    <span className="item-select">
      <ItemIcon name={item} size={26} />
      <select {...props}>{children}</select>
    </span>
  );
}

function RecipeSelect({ value, onChange, label, selected }) {
  return (
    <ItemSelect item={value} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {GROUP_ORDER.map((index) => {
        const [group, recipes] = GROUPED_RECIPES[index];
        return (
          <optgroup key={group} label={group}>
            {recipes.map((recipe) => (
              <option
                key={recipe.id}
                value={recipe.id}
                disabled={recipe.id !== value && selected.includes(recipe.id)}
              >
                {recipe.name}
              </option>
            ))}
          </optgroup>
        );
      })}
    </ItemSelect>
  );
}

const VIEWS = [
  ["layout", "Layout"],
  ["materials", "Build list"],
  ["export", "Blueprint string"],
];

function perSecond(rate) {
  return `${formatRate(rate)} ${rate === 1 ? "item" : "items"}/s`;
}
function inputUnitLabel(isFluid, rateUnit) {
  if (isFluid) return rateUnit === "items/min" ? "fluid/min" : "fluid/s";
  if (rateUnit === "belts") return "belts";
  return rateUnit === "items/s" ? "/ sec" : "/ min";
}
function inputLimitHeader(rateUnit) {
  if (rateUnit === "belts") return "BELT LIMIT";
  return rateUnit === "items/s" ? "LIMIT / SEC" : "LIMIT / MIN";
}
function rateColumnHeading(rateUnit) {
  if (rateUnit === "belts") return "Belts";
  return rateUnit === "items/s" ? "Items / sec" : "Items / min";
}
function planHeading(plan) {
  if (!plan) return "Your production line";
  if (plan.outputs.length > 3) return `${plan.outputs.length} output targets`;
  return plan.outputs.map((output) => title(output.name)).join(" + ");
}
function BlueprintViewPanel({ layout, plan, view, string, transport }) {
  if (!layout) {
    const message = plan?.issues.length
      ? "The drawing returns once this line fits its limits."
      : "The drawing returns once the settings above are corrected.";
    return (
      <div className="empty-preview">
        <svg viewBox="0 0 48 42" width="48" height="42" aria-hidden="true">
          <path d="M24 3 45 39H3Z" fill="none" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" />
          <path d="M24 16v11" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
          <circle cx="24" cy="33" r="2.2" fill="currentColor" />
        </svg>
        <p>{message}</p>
      </div>
    );
  }
  if (view === "layout") {
    return <BlueprintPreview layout={layout} transport={transport} />;
  }
  if (view === "materials") {
    return (
      <div className="materials-list">
        {layout.materials.map((item) => (
          <div key={item.name}>
            <ItemIcon name={item.name} />
            <span>{title(item.name)}</span>
            <strong>{item.count}</strong>
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="export-panel">
      <label htmlFor="blueprint-string">Import this string in Factorio</label>
      <textarea id="blueprint-string" readOnly value={string} rows="9" onFocus={(e) => e.target.select()} />
      <p className="help">
        Copy the string, switch to Factorio, and use Import string in the blueprint library. Supply the marked
        inputs and connect power.
      </p>
    </div>
  );
}
function OutputRate({ rate, capacity, belts }) {
  const load = (rate / (capacity * belts)) * 100;
  const label = belts === 1 ? "output belt" : `${belts} output belts`;
  return (
    <div className="rate-feedback">
      <p>
        {perSecond(rate / 60)} · {formatRate(rate)} items/min · {formatRate(load)}% of {label}
      </p>
      <div className="lane-meter" aria-hidden="true">
        <div style={{ width: `${Math.min(100, load)}%` }} />
      </div>
    </div>
  );
}

function beltLoadRows(plan, rateUnit) {
  const external = new Set(plan.inputs.map((input) => input.name));
  const scale = rateUnit === "items/min" ? 1 : 60;
  const unit = scale === 1 ? "items/min" : "items/s";
  return plan.transport.flatMap((entry) => {
    if (!entry.beltRates) return [];
    return entry.beltRates.map((rate, i) => {
      const { name, beltCapacity, laneCapacity, beltRates } = entry;
      const number = beltRates.length > 1 ? ` · Belt ${i + 1} of ${beltRates.length}` : "";
      const load = 100 * rate / beltCapacity;
      let lanes = "One lane";
      if (rateExceeds(rate, laneCapacity)) lanes = external.has(name) ? "Feed both lanes" : "Both lanes";
      return {
        name, load, lanes,
        label: title(name) + number,
        rate: `${formatRate(rate / scale)} / ${formatRate(beltCapacity / scale)} ${unit}`,
      };
    });
  }).sort((a, b) => b.load - a.load);
}

function BeltLoads({ plan, rateUnit }) {
  const rows = beltLoadRows(plan, rateUnit);
  const busiest = rows[0];
  return (
    <details className="belt-loads">
      <summary>
        <strong>Belt loads</strong>
        <span>
          {busiest.label} · {busiest.rate} · {formatRate(busiest.load)}% · {busiest.lanes}
        </span>
      </summary>
      <div className="belt-rows">
        <p className="help">
          Planned demand against full belt capacity{plan.sections > 1 && " in each section"}.
          {" "}Shared belts include intermediate use and final output.
        </p>
        {rows.map((row) => (
          <div className="belt-row" key={row.label}>
            <ItemIcon name={row.name} size={26} />
            <div>{row.label}<small>{row.lanes}</small></div>
            <div className="belt-rate">
              {row.rate}
              <div className="lane-meter" aria-hidden="true">
                <div style={{ width: `${row.load}%` }} />
              </div>
            </div>
            <strong>{formatRate(row.load)}%</strong>
          </div>
        ))}
      </div>
    </details>
  );
}

function inputRoutes(plan, input, scale) {
  const { sections } = plan;
  if (input.type === "fluid")
    return sections > 1 ? ` · ${sections}\u00a0pipes\u00a0of\u00a0${formatRate(input.rate / scale / sections)}` : "";
  const { belts, beltRates, laneCapacity } = plan.transport.find((t) => t.name === input.name);
  const both = beltRates.some((rate) => rateExceeds(rate, laneCapacity));
  if (belts === 1) return both ? " · Feed both lanes" : "";
  const rates = new Set(beltRates.map((rate) => formatRate(rate / scale)));
  return rates.size === 1 ? ` · ${belts}\u00a0belts\u00a0of\u00a0${formatRate(beltRates[0] / scale)}` : ` · ${belts}\u00a0belts`;
}

function inputSupplyHint(plan) {
  if (plan?.sections > 1) {
    return `Total demand is split evenly across ${plan.sections} parallel sections — feed each section's marked entrance on the west edge.`;
  }
  if (plan?.transport.some((entry) => entry.belts > 1))
    return "Feed each marked entrance at the rate shown in the layout.";
  const fluidSuffix = plan?.inputs.some((input) => input.type === "fluid")
    ? " and each fluid at its marked pipe entrance."
    : ".";
  return `Feed each listed item at its marked belt entrance${fluidSuffix}`;
}

function SectionNotice({ plan }) {
  const pipe = plan.bottlenecks[0];
  const reason = pipe
    ? `${title(pipe.name)} needs ${formatRate(pipe.rate / 60)} fluid/s. Each pipe carries up to ${formatRate(pipe.pipeCapacity / 60)} fluid/s.`
    : `Separate pipe networks keep each run within ${MAX_PIPE_EXTENT} tiles.`;
  return (
    <div className="section-notice" role="note">
      <strong>Auto-batched into {plan.sections} parallel sections</strong>
      <p>{reason} Feed each section at 1/{plan.sections} of the total rate.</p>
    </div>
  );
}

function budgetState(plan, value) {
  const budget = Number(value);
  const valid = Number.isInteger(budget) && budget >= 1 && budget <= MAX_MACHINES;
  const exceeded = Boolean(plan) && valid && plan.machineCount > budget;
  return { invalid: !valid || exceeded, canRaise: exceeded && plan.machineCount <= MAX_MACHINES };
}

// A blank or malformed rate parses to NaN, which no comparison would catch.
function invalidOutputRate(value, scale) {
  const rate = numericRate(value);
  return !Number.isFinite(rate) || rate <= 0 || rateExceeds(rate * scale, MAX_OUTPUT_RATE);
}

function MachineCount({ unit, value, onChange }) {
  const input = useRef(null);
  const custom = value !== undefined && value !== "";
  const count = Number(value);
  const invalid =
    custom && (!Number.isInteger(count) || count < (unit.required || 1) || count > MAX_MACHINES);
  return (
    <span className={`machine-count ${custom ? "custom" : ""}`}>
      <input
        ref={input}
        aria-label={`Count for ${title(unit.recipe)}`}
        aria-invalid={invalid || undefined}
        type="number"
        min={unit.required || 1}
        max={MAX_MACHINES}
        step="1"
        placeholder={String(unit.count)}
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value)}
      />
      {custom && (
        <button
          type="button"
          className="quiet"
          aria-label={`Size ${title(unit.recipe)} automatically`}
          title="Return to automatic sizing"
          onClick={() => {
            onChange("");
            input.current.focus();
          }}
        >
          <Icon name="reset" size={14} />
        </button>
      )}
    </span>
  );
}

let nextOutputId = 1;
const createOutput = (output) => ({ ...output, id: nextOutputId++ });
const initialConfig = () => ({
  ...DEFAULT_CONFIG,
  outputs: DEFAULT_CONFIG.outputs.map(createOutput),
});

export default function App() {
  const [config, setConfig] = useState(initialConfig);
  const [importOpen, setImportOpen] = useState(false);
  const [helmod, setHelmod] = useState("");
  const [importError, setImportError] = useState("");
  const importButton = useRef(null);
  const [status, setStatus] = useState("");
  const [view, setView] = useState("layout");
  // Reset and import replace the whole line; keep the previous one so either can be undone.
  const [undoConfig, setUndoConfig] = useState(null);
  useEffect(() => {
    if (!status || undoConfig) return;
    const timer = setTimeout(() => setStatus(""), 6500);
    return () => clearTimeout(timer);
  }, [status, undoConfig]);
  const update = (patch) => {
    setConfig((current) => ({ ...current, ...patch }));
    setStatus("");
    setUndoConfig(null);
  };
  const replaceConfig = (next, message) => {
    const previous = config;
    update(next);
    setUndoConfig(previous);
    setStatus(message);
  };
  const undo = () => {
    setConfig(undoConfig);
    setUndoConfig(null);
    setStatus("Previous line restored.");
  };
  // Planning and the SVG preview are heavy for large lines; let inputs update
  // first and recompute in a low-priority render that typing can interrupt.
  const plannedConfig = useDeferredValue(config);
  const result = useMemo(() => {
    try {
      const plan = planProduction(plannedConfig);
      const layout = plan.issues.length ? null : createLayout(plan);
      return {
        plan,
        layout,
        string: layout ? encodeBlueprint(layout.blueprint) : "",
      };
    } catch (error) {
      return { error: error.message };
    }
  }, [plannedConfig]);
  const { plan, layout, string } = result;
  const budget = budgetState(plan, config.maxMachines);
  const inputScale = rateScale(config.rateUnit, config.belt, config.inputStackSize);
  const outputScale = rateScale(config.rateUnit, config.belt, config.outputStackSize);
  const outputBeltCapacity = rateScale("belts", config.belt, config.outputStackSize);
  const selectedRecipes = config.outputs.map((output) => output.recipe);
  const updateOutput = (index, patch) =>
    update({
      outputs: config.outputs.map((output, i) => (i === index ? { ...output, ...patch } : output)),
    });
  const updateMachine = (recipe, patch) =>
    update({
      machineOverrides: {
        ...config.machineOverrides,
        [recipe]: { ...config.machineOverrides[recipe], ...patch },
      },
    });
  const setSpaceAge = (enabled) => {
    if (enabled) {
      update({ spaceAge: true });
      return;
    }
    const nextBelt = DEFAULT_CONFIG.belt;
    const nextInputStackSize = DEFAULT_CONFIG.inputStackSize;
    const nextOutputStackSize = DEFAULT_CONFIG.outputStackSize;
    const convertRate = (value, oldScale, newScale) => {
      const rate = numericRate(value);
      return Number.isFinite(rate) ? (rate * oldScale) / newScale : value;
    };
    const oldInputScale = rateScale(config.rateUnit, config.belt, config.inputStackSize);
    const oldOutputScale = rateScale(config.rateUnit, config.belt, config.outputStackSize);
    const nextInputScale = rateScale(config.rateUnit, nextBelt, nextInputStackSize);
    const nextOutputScale = rateScale(config.rateUnit, nextBelt, nextOutputStackSize);
    const machineOverrides = Object.fromEntries(
      Object.entries(config.machineOverrides).filter(
        ([, override]) => !MACHINES[override?.factory]?.spaceAge,
      ),
    );
    update({
      spaceAge: false,
      belt: nextBelt,
      inputStackSize: nextInputStackSize,
      outputStackSize: nextOutputStackSize,
      electronicsMachine: DEFAULT_CONFIG.electronicsMachine ?? "assembling",
      outputs: config.outputs.map((output) => ({
        ...output,
        rate: convertRate(output.rate, oldOutputScale, nextOutputScale),
      })),
      inputLimits: Object.fromEntries(
        Object.entries(config.inputLimits).map(([name, value]) => [
          name,
          isFluidName(name) ? value : convertRate(value, oldInputScale, nextInputScale),
        ]),
      ),
      machineOverrides,
    });
  };
  async function copy() {
    try {
      await navigator.clipboard.writeText(string);
      setStatus("Blueprint copied. Paste it into Import string in Factorio's blueprint library.");
    } catch {
      setView("export");
      setStatus("Clipboard access is unavailable. Select and copy the blueprint string.");
    }
  }
  function download() {
    const url = URL.createObjectURL(new Blob([string + "\n"], { type: "text/plain" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "factorio-router-blueprint.txt";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatus("Blueprint file downloaded.");
  }
  function importLine(event) {
    event.preventDefault();
    setImportError("");
    try {
      const imported = planHelmodString(helmod, {
        belt: config.belt,
        maxMachines: config.maxMachines,
        layoutMode: config.layoutMode,
        inputStackSize: config.inputStackSize,
        outputStackSize: config.outputStackSize,
        spaceAge: config.spaceAge,
      });
      const usesSpaceAge = Boolean(
        imported.spaceAge ||
        config.spaceAge ||
        config.belt === "turbo-transport-belt" ||
        config.inputStackSize > 1 ||
        config.outputStackSize > 1 ||
        imported.units.some((unit) => MACHINES[unit.factory]?.spaceAge),
      );
      const ignoredEffects = imported.warnings.some((warning) =>
        warning.startsWith("Helmod modules, beacons"),
      );
      replaceConfig(
        {
          ...DEFAULT_CONFIG,
          outputs: imported.outputs.map(({ name, rate }) =>
            createOutput({
              recipe: name,
              rate: rate / outputScale,
            }),
          ),
          belt: config.belt,
          maxMachines: config.maxMachines,
          layoutMode: config.layoutMode,
          rateUnit: config.rateUnit,
          inputStackSize: config.inputStackSize,
          outputStackSize: config.outputStackSize,
          spaceAge: usesSpaceAge,
          fromOre: true,
          externalItems: imported.inputs.map((input) => input.name),
          machineOverrides: Object.fromEntries(
            imported.units.map((unit) => [unit.recipe, { factory: unit.factory, count: unit.count }]),
          ),
        },
        `Helmod line imported. Its targets, inputs, and machine counts are now editable below. Built-in plant productivity is included where recipes allow it.${ignoredEffects ? " Helmod modules, beacons, and non-normal quality were ignored." : ""}`,
      );
      setImportOpen(false);
    } catch (error) {
      setImportError(error.message);
    }
  }
  return (
    <div className="app-shell">
      <InventorySymbols />
      <header className="app-header">
        <div className="header-inner">
          <h1 className="brand">
            <img src="./favicon.svg" width="41" height="41" alt="" />
            <span>
              Factorio <b>Router</b>
            </span>
          </h1>
          <span className="version-label">Production planner</span>
          <label className="space-age">
            <Icon name="planet" size={20} />
            Space Age
            <input
              type="checkbox"
              checked={Boolean(config.spaceAge)}
              onChange={(e) => setSpaceAge(e.target.checked)}
            />
          </label>
          <div className="header-actions">
            <button
              className="quiet"
              onClick={() => {
                replaceConfig(initialConfig(), "Example line restored.");
                setImportError("");
                setImportOpen(false);
              }}
            >
              <Icon name="reset" size={16} /> Reset example
            </button>
            <button
              ref={importButton}
              aria-expanded={importOpen}
              aria-controls={importOpen ? "helmod-import" : undefined}
              onClick={() => setImportOpen(!importOpen)}
            >
              <Icon name="upload" size={16} /> Import Helmod
            </button>
          </div>
        </div>
      </header>
      <main>
        {importOpen && (
          <form className="panel import-panel" id="helmod-import" onSubmit={importLine}>
            <h2>Import a Helmod line</h2>
            <p className="help">
              Paste a production line to load its targets, inputs and machine counts. Fluid outputs, burners,
              miners and modded machines are unsupported.
            </p>
            <textarea
              aria-label="Helmod export"
              rows="4"
              autoFocus // NOSONAR: opened by an explicit request to paste here
              spellCheck="false"
              value={helmod}
              aria-invalid={Boolean(importError) || undefined}
              aria-describedby={importError ? "helmod-error" : undefined}
              onChange={(e) => {
                setHelmod(e.target.value);
                setImportError("");
              }}
              placeholder="Paste a Helmod production line…"
            />
            {importError && (
              <p role="alert" id="helmod-error" className="error-text">
                {importError}
              </p>
            )}
            <div className="import-actions">
              <button type="submit" className="primary" disabled={!helmod.trim()}>
                Import machine counts
              </button>
              <button
                type="button"
                className="quiet"
                onClick={() => {
                  setImportOpen(false);
                  setImportError("");
                  importButton.current.focus();
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        )}
        <div className={`action-status-row${status && !undoConfig ? " notification" : ""}`}>
          <p role="status" aria-live="polite">
            {status}
          </p>
          {undoConfig && (
            <button className="text-button" onClick={undo}>
              Undo
            </button>
          )}
          {status && (
            <button
              className="quiet"
              aria-label="Dismiss message"
              onClick={() => {
                setStatus("");
                setUndoConfig(null);
              }}
            >
              <Icon name="close" />
            </button>
          )}
        </div>
        <div className="workspace">
          <aside className="configuration" aria-label="Production settings">
            <section className="panel">
              <div className="section-heading">
                <h2>
                  <Icon name="target" size={20} /> Output targets
                </h2>
                <select
                  className="rate-unit-select"
                  aria-label="Rate units"
                  value={config.rateUnit}
                  onChange={(e) => update(convertRateUnit(config, e.target.value))}
                >
                  {RATE_UNITS.map((unit) => (
                    <option key={unit} value={unit}>
                      {unit === "belts" ? "Belts" : unit}
                    </option>
                  ))}
                </select>
              </div>
              <div className="panel-body">
                {config.rateUnit === "belts" && (
                  <p className="help">
                    Enter a fraction or multiple of a belt. 1 output belt = {formatRate(outputScale / 60)}{" "}
                    items/s. Both lanes count. Extra belts are added only where needed.
                  </p>
                )}
                <div className="output-targets">
                  {config.outputs.map((output, i) => (
                    <div className="output-target" key={output.id}>
                      <div className="output-row">
                        <label className="sr-only" htmlFor={`rate-${i}`}>
                          Output rate {i + 1}
                        </label>
                        <RecipeSelect
                          label={`Output recipe ${i + 1}`}
                          selected={selectedRecipes}
                          value={output.recipe}
                          onChange={(recipe) => updateOutput(i, { recipe })}
                        />
                        <input
                          id={`rate-${i}`}
                          type="number"
                          min="0"
                          max={MAX_OUTPUT_RATE / outputScale}
                          step="any"
                          value={output.rate}
                          aria-invalid={
                            invalidOutputRate(output.rate, outputScale) || undefined
                          }
                          onChange={(e) => updateOutput(i, { rate: e.target.value })}
                        />
                        <button
                          className="remove"
                          aria-label={`Remove output ${i + 1}`}
                          disabled={config.outputs.length === 1}
                          onClick={() =>
                            update({
                              outputs: config.outputs.filter((_, index) => index !== i),
                            })
                          }
                        >
                          <Icon name="close" size={16} />
                        </button>
                      </div>
                      {numericRate(output.rate) > 0 && (
                        <OutputRate
                          rate={Number(output.rate) * outputScale}
                          capacity={outputBeltCapacity}
                          belts={plan?.transport.find((entry) => entry.name === output.recipe)?.belts ??
                            requiredLanes(Number(output.rate) * outputScale, outputBeltCapacity)}
                        />
                      )}
                    </div>
                  ))}
                </div>
                <button
                  className="add-output"
                  aria-label="+ Add output"
                  disabled={config.outputs.length >= MAX_OUTPUTS}
                  onClick={() =>
                    update({
                      outputs: [
                        ...config.outputs,
                        createOutput({
                          recipe: ["iron-gear-wheel", ...RECIPES.map((recipe) => recipe.id)].find(
                            (id) => !selectedRecipes.includes(id),
                          ),
                          rate: 60 / outputScale,
                        }),
                      ],
                    })
                  }
                >
                  <Icon name="plus" size={16} /> Add output
                </button>
                {config.outputs.length > 3 && (
                  <span className="target-count">
                    {config.outputs.length} / {MAX_OUTPUTS} targets
                  </span>
                )}
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={config.intermediates}
                    onChange={(e) => update({ intermediates: e.target.checked })}
                  />{" "}
                  Build intermediate products
                </label>
              </div>
            </section>
            <SettingsPanel heading="Machines & transport" icon="settings">
              <label className="field">
                Default assembler{" "}
                <ItemSelect
                  item={config.assembler}
                  value={config.assembler}
                  onChange={(e) => update({ assembler: e.target.value, machineOverrides: {} })}
                >
                  {Object.entries(MACHINES)
                    .filter(
                      ([id, machine]) =>
                        (!machine.spaceAge || config.spaceAge) &&
                        machine.categories?.includes("crafting") &&
                        RECIPES.some((recipe) => canCraft(id, recipe)),
                    )
                    .map(([id, machine]) => (
                      <option value={id} key={id}>
                        {machine.name}
                      </option>
                    ))}
                </ItemSelect>
              </label>
              {config.spaceAge && (
                <label className="field">
                  Electronics machine{" "}
                  <select
                    aria-label="Electronics machine"
                    value={config.electronicsMachine ?? "assembling"}
                    onChange={(e) => update({ electronicsMachine: e.target.value })}
                  >
                    <option value="assembling">Assembler</option>
                    <option value="electromagnetic-plant">Electromagnetic plant</option>
                  </select>
                </label>
              )}
              <div className="field-pair">
                <label className="field">
                  Belts{" "}
                  <ItemSelect
                    item={config.belt}
                    value={config.belt}
                    onChange={(e) => {
                      if (Object.hasOwn(BELTS, e.target.value)) update({ belt: e.target.value });
                    }}
                  >
                    {Object.entries(BELTS)
                      .filter(([id]) => config.spaceAge || id !== "turbo-transport-belt")
                      .map(([id, belt]) => (
                        <option key={id} value={id}>
                          {id === "turbo-transport-belt" ? "Green belt" : belt.name}
                        </option>
                      ))}
                  </ItemSelect>
                </label>
                <label className="field">
                  Machine budget{" "}
                  <input
                    type="number"
                    min="1"
                    max={MAX_MACHINES}
                    step="1"
                    value={config.maxMachines}
                    aria-invalid={budget.invalid || undefined}
                    onChange={(e) => update({ maxMachines: e.target.value })}
                  />
                </label>
              </div>
              {config.spaceAge && (
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={config.outputStackSize > 1}
                    onChange={(e) => update({ outputStackSize: e.target.checked ? 2 : 1 })}
                  />{" "}
                  Use stack inserters
                </label>
              )}
              {config.spaceAge && (
                <details className="stacking-options">
                  <summary>
                    Belt stacking{" "}
                    <span className="stacking-value">
                      {config.inputStackSize > 1 || config.outputStackSize > 1
                        ? `${config.inputStackSize}× in · ${config.outputStackSize}× out`
                        : "Unstacked"}
                    </span>
                    <Icon name="chevron" size={13} />
                  </summary>
                  <div className="field-pair">
                    {[
                      ["inputStackSize", "Input stacks"],
                      ["outputStackSize", "Output stacks"],
                    ].map(([key, label]) => (
                      <label className="field" key={key}>
                        {label}
                        <select
                          value={config[key]}
                          onChange={(e) => update({ [key]: Number(e.target.value) })}
                        >
                          <option value={1}>Unstacked</option>
                          {[2, 3, 4].map((size) => (
                            <option key={size} value={size}>
                              {size} items high
                            </option>
                          ))}
                        </select>
                      </label>
                    ))}
                  </div>
                  <p className="help">
                    Input stacks must arrive pre-stacked. Stack inserters load all machine outputs,
                    including intermediates. Input inserter speeds stay the same.
                  </p>
                  <p className="help">
                    2 high requires Stack inserter research; 3 / 4 high require Transport belt capacity 1 / 2.
                    Stack outputs wait for a full batch.
                  </p>
                </details>
              )}
              {config.belt === "turbo-transport-belt" && (
                <p className="help">Green belts require Space Age and Turbo transport belt research.</p>
              )}
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={config.fromOre}
                  onChange={(e) => update({ fromOre: e.target.checked })}
                  disabled={!config.intermediates}
                />{" "}
                Include electric smelting from ore
              </label>
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={config.layoutMode === "compact"}
                  onChange={(e) =>
                    update({
                      layoutMode: e.target.checked ? "compact" : "standard",
                    })
                  }
                />{" "}
                Compact layout
              </label>
            </SettingsPanel>
            <SettingsPanel heading="Input supply" icon="supply" unit={inputLimitHeader(config.rateUnit)}>
              {(plan?.sections > 1 || plan?.transport.some((entry) => entry.belts > 1) ||
                config.inputStackSize > 1 || config.rateUnit === "belts") && (
                <p className="help">
                  {inputSupplyHint(plan)}
                  {config.inputStackSize > 1 &&
                    ` Supply all belt inputs in stacks of at least ${config.inputStackSize}.`}
                  {config.rateUnit === "belts" &&
                    ` 1 input belt = ${formatRate(inputScale / 60)} items/s at ${config.inputStackSize} item${config.inputStackSize === 1 ? "" : "s"} high.`}
                </p>
              )}
              {plan?.inputs.map((input) => {
                const isFluid = input.type === "fluid";
                const scale = isFluid ? fluidRateScale(config.rateUnit) : inputScale;
                const need = input.rate / scale;
                const rawLimit = config.inputLimits[input.name];
                const hasLimit = rawLimit !== undefined && rawLimit !== "";
                const limit = numericRate(rawLimit);
                const invalidLimit = hasLimit && (!Number.isFinite(limit) || limit < 0);
                const short = hasLimit && !invalidLimit && rateExceeds(input.rate, limit * scale);
                const unitLabel = inputUnitLabel(isFluid, config.rateUnit);
                const canBuildLocally =
                  config.intermediates &&
                  config.externalItems.includes(input.name) &&
                  Object.hasOwn(recipeById, input.name);
                return (
                  <div className={`input-row ${short || invalidLimit ? "over-limit" : ""}`} key={input.name}>
                    <ItemIcon name={input.name} size={32} />
                    <div className="input-meta">
                      <label htmlFor={`supply-${input.name}`}>
                        {title(input.name)}
                        {isFluid && (
                          <>
                            {" "}
                            <span className="fluid-tag">pipe</span>
                          </>
                        )}
                        <small>
                          Needs {formatRate(need)} {unitLabel}
                          {inputRoutes(plan, input, scale)}
                          {invalidLimit && <strong> · must be 0 or greater</strong>}
                          {short && <strong> · limit is {formatRate(need - limit)} short</strong>}
                        </small>
                      </label>
                      {canBuildLocally && (
                        <button
                          type="button"
                          className="text-button inline-build-button"
                          onClick={() =>
                            update({
                              externalItems: config.externalItems.filter((item) => item !== input.name),
                            })
                          }
                        >
                          Build in line
                        </button>
                      )}
                    </div>
                    <input
                      aria-label={`${title(input.name)} supply limit`}
                      id={`supply-${input.name}`}
                      type="number"
                      min="0"
                      step="any"
                      placeholder="Unlimited"
                      value={config.inputLimits[input.name] ?? ""}
                      aria-invalid={short || invalidLimit || undefined}
                      onChange={(e) =>
                        update({
                          inputLimits: {
                            ...config.inputLimits,
                            [input.name]: e.target.value,
                          },
                        })
                      }
                    />
                  </div>
                );
              })}
              {!plan && <p className="help">Fix the targets above to calculate required inputs.</p>}
              {config.externalItems.length > 0 && (
                <button className="text-button" onClick={() => update({ externalItems: [] })}>
                  Build supplied intermediates again
                </button>
              )}
            </SettingsPanel>
          </aside>
          <div className="results">
            <section className="panel blueprint-panel" aria-label="Blueprint">
              <div className="result-heading">
                <div className="plan-title">
                  {plan && <ItemIcon name={plan.outputs[0].name} size={42} />}
                  <h2>{planHeading(plan)}</h2>
                  <span className={`status-chip ${layout ? "" : "invalid"}`}>
                    {layout ? "Layout ready" : "Check constraints"}
                  </span>
                </div>
                <div className="export-actions">
                  <button disabled={!layout} onClick={download}>
                    <Icon name="download" size={17} /> Download
                  </button>
                  <button className="primary" disabled={!layout} onClick={copy}>
                    <Icon name="copy" size={17} /> Copy blueprint
                  </button>
                </div>
              </div>
              {layout && plan.sections > 1 && <SectionNotice plan={plan} />}
              {layout && <BeltLoads plan={plan} rateUnit={plannedConfig.rateUnit} />}
              {result.error && (
                <div className="constraint-error" role="alert">
                  {result.error}
                </div>
              )}
              {!!plan?.issues.length && (
                <div className="constraint-error" role="alert">
                  <strong>This line exceeds your limits.</strong>
                  <ul>
                    {plan.issues.map((issue) => (
                      <li key={issue}>{issue}</li>
                    ))}
                  </ul>
                  {budget.canRaise && (
                    <button 
                      onClick={() => {
                        update({ maxMachines: plan.machineCount });
                        setStatus(`Machine budget raised to ${plan.machineCount}.`);
                      }}
                    >
                      Raise budget to {plan.machineCount}
                    </button>
                  )}
                </div>
              )}
              <div className="view-bar">
                <div className="view-tabs" role="tablist" aria-label="Blueprint views">
                  {VIEWS.map(([id, label], index) => (
                    <button
                      role="tab"
                      id={`tab-${id}`}
                      aria-controls={view === id ? `view-${id}` : undefined}
                      aria-selected={view === id}
                      tabIndex={view === id ? 0 : -1}
                      key={id}
                      onClick={() => setView(id)}
                      onKeyDown={(e) => {
                        const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
                        if (!step) return;
                        e.preventDefault();
                        const [next] = VIEWS[(index + step + VIEWS.length) % VIEWS.length];
                        setView(next);
                        e.currentTarget.parentElement.querySelector(`#tab-${next}`)?.focus();
                      }}
                    >
                      <Icon name={id} size={16} /> {label}
                    </button>
                  ))}
                </div>
                {layout && (
                  <span className="footprint">
                    <Icon name="size" size={16} />
                    Footprint: {layout.footprint.width} × {layout.footprint.height} tiles
                  </span>
                )}
              </div>
              <div role="tabpanel" id={`view-${view}`} aria-labelledby={`tab-${view}`}>
                <BlueprintViewPanel
                  layout={layout}
                  plan={plan}
                  view={view}
                  string={string}
                  transport={plannedConfig}
                />
              </div>
              {plan && (
                <div className="metrics">
                  <div>
                    <Icon name="machine" />
                    <strong>{plan.machineCount}</strong> machines
                  </div>
                  <div>
                    <Icon name="steps" />
                    <strong>{plan.units.length}</strong> production steps
                  </div>
                  <div>
                    <Icon name="entities" />
                    <strong>{layout?.blueprint.blueprint.entities.length ?? "—"}</strong> entities
                  </div>
                  <div>
                    <Icon name="inputs" />
                    <strong>{plan.inputs.length}</strong> input materials
                  </div>
                </div>
              )}
            </section>
            {plan && (
              <section className="panel production-panel">
                <div className="section-heading">
                  <h2>
                    <Icon name="production" size={20} /> Production line
                  </h2>
                  <span className="unit">
                    {plan.units.some((unit) => config.machineOverrides[unit.recipe]?.count)
                      ? "Custom counts"
                      : "Automatic sizing"}
                    {plan.sections > 1 && ` · ${plan.sections} parallel sections`}
                  </span>
                </div>
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Recipe</th>
                        <th>Machine</th>
                        <th>Count</th>
                        <th>{rateColumnHeading(config.rateUnit)}</th>
                        <th>
                          <span className="sr-only">Supply source</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {plan.units.map((unit) => (
                        <tr key={unit.recipe}>
                          <th scope="row">
                            <div className="recipe-name">
                              <ItemIcon name={unit.recipe} />
                              <div>
                                {title(unit.recipe)}
                                <small>
                                  {Math.round(unit.utilization * 100)}% crafting use
                                  {plan.sections > 1 &&
                                    unit.sectionCounts &&
                                    (() => {
                                      const min = Math.min(...unit.sectionCounts);
                                      const max = Math.max(...unit.sectionCounts);
                                      const perSection = min === max ? String(min) : `${min}–${max}`;
                                      return ` · ${perSection} per section`;
                                    })()}
                                </small>
                              </div>
                            </div>
                          </th>
                          <td>
                            <ItemSelect
                              item={unit.factory}
                              aria-label={`Machine for ${title(unit.recipe)}`}

                              value={unit.factory}
                              onChange={(e) =>
                                updateMachine(unit.recipe, {
                                  factory: e.target.value,
                                  count: "",
                                })
                              }
                            >
                              {Object.entries(MACHINES)
                                .filter(
                                  ([id, machine]) =>
                                    canCraft(id, recipeById[unit.recipe]) &&
                                    (config.spaceAge || !machine.spaceAge),
                                )
                                .map(([id, machine]) => (
                                  <option key={id} value={id}>
                                    {machine.name}
                                  </option>
                                ))}
                            </ItemSelect>
                          </td>
                          <td>
                            <MachineCount
                              unit={unit}
                              value={config.machineOverrides[unit.recipe]?.count}
                              onChange={(count) => updateMachine(unit.recipe, { count })}
                            />
                          </td>
                          <td data-rate-unit={rateColumnHeading(config.rateUnit)}>
                            {formatRate(
                              (unit.crafts *
                                unit.results[0].amount *
                                (1 + productivityFor(recipeById[unit.recipe], unit.factory))) /
                                outputScale,
                            )}
                          </td>
                          <td>
                            {!config.outputs.some((output) => output.recipe === unit.recipe) && (
                              <button
                                className="text-button"
                                onClick={() =>
                                  update({
                                    externalItems: [...config.externalItems, unit.recipe],
                                  })
                                }
                              >
                                Supply externally <Icon name="external" size={14} />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="help">
                  Leave a count blank to size machines automatically. Supply a recipe externally to remove its
                  production step.
                </p>
              </section>
            )}
            <details className="scope-note">
              <summary>Planning assumptions</summary>
              <p>
                {plan?.warnings.join(" ") ||
                  "Supports a curated catalog of vanilla and Space Age crafting recipes, including piped fluid inputs."}{" "}
                Fluid-output recipes, research bonuses, modules, beacons, quality, mining, and other Space Age
                machines and recipes are outside this version.
              </p>
            </details>
          </div>
        </div>
      </main>
    </div>
  );
}
