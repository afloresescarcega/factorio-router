// @vitest-environment jsdom
import React from "react";
import { render, screen, fireEvent, within } from "@testing-library/react";
import App from "./App.jsx";
import { decodeBlueprint } from "./blueprintFactory.js";
import { HelmodFactory } from "./helmodFactory.js";
import { entitySize } from "./layout.js";
import { MAX_OUTPUTS } from "./planner.js";

function showExport() {
  fireEvent.click(screen.getByRole("tab", { name: "Blueprint string" }));
  return screen.getByLabelText("Import this string in Factorio");
}

function footprint(entities) {
  const edges = entities.map((entity) => {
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

test("starts with a usable native plan and a preview of its exported entities", () => {
  render(<App />);
  expect(
    screen.getByRole("heading", { name: "Factorio Router", level: 1 }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("region", {
      name: "Blueprint preview, scroll to pan when zoomed",
    }),
  ).toHaveAttribute("tabindex", "0");
  expect(
    screen.getByRole("img", { name: /Blueprint with/ }),
  ).toBeInTheDocument();
  const data = decodeBlueprint(showExport().value);
  expect(
    data.blueprint.entities.some((e) => e.recipe === "electronic-circuit"),
  ).toBe(true);
  expect(screen.getByRole("button", { name: /Copy blueprint/ })).toBeEnabled();
});

test("zooming and fitting the layout leave the exported plan intact", () => {
  render(<App />);
  const original = showExport().value;
  fireEvent.click(screen.getByRole("tab", { name: "Layout" }));
  fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
  expect(screen.getByText("150%")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Fit" }));
  expect(screen.getByText("100%")).toBeInTheDocument();
  const out = screen.getByRole("button", { name: "Zoom out" });
  fireEvent.click(out);
  expect(out).toBeDisabled();
  expect(screen.getByText("50%")).toBeInTheDocument();
  expect(showExport().value).toBe(original);
});

test("port labels follow the selected units and independent belt stack sizes", () => {
  render(<App />);
  const preview = () => within(screen.getByRole("img", { name: /Blueprint with/ }));
  expect(preview().getByText("90/min")).toBeInTheDocument();
  const units = screen.getByLabelText("Rate units");
  fireEvent.change(units, { target: { value: "items/s" } });
  expect(preview().getByText("1.5/s")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("checkbox", { name: "Space Age" }));
  fireEvent.change(screen.getByLabelText("Input stacks"), { target: { value: "2" } });
  fireEvent.change(units, { target: { value: "belts" } });
  expect(preview().getByText("0.05 belts")).toBeInTheDocument();
  expect(preview().getByText("0.07 belts")).toBeInTheDocument();
});

test("collapsing settings retains overrides and validation", () => {
  render(<App />);
  const supply = screen.getByText("Input supply").closest("summary");
  const limit = screen.getByLabelText("Iron plate supply limit");
  fireEvent.change(limit, { target: { value: "10" } });
  fireEvent.click(supply);
  expect(limit).not.toBeVisible();
  expect(screen.getByRole("alert")).toHaveTextContent("only 10/min is available");
  fireEvent.click(supply);
  expect(limit).toBeVisible();
  expect(limit).toHaveValue(10);
  expect(limit).toHaveAttribute("aria-invalid", "true");
});

test("changing rates updates the export; infeasible supply removes it until corrected", () => {
  render(<App />);
  const before = showExport().value;
  fireEvent.change(screen.getByLabelText("Output rate 1"), {
    target: { value: "120" },
  });
  expect(showExport().value).not.toBe(before);
  const limit = screen.getByLabelText("Iron plate supply limit");
  fireEvent.change(limit, { target: { value: "10" } });
  expect(screen.getByRole("alert")).toHaveTextContent(
    "only 10/min is available",
  );
  expect(screen.getByRole("button", { name: /Copy blueprint/ })).toBeDisabled();
  expect(
    screen.queryByLabelText("Import this string in Factorio"),
  ).not.toBeInTheDocument();
  fireEvent.change(limit, { target: { value: "120" } });
  expect(screen.getByRole("button", { name: /Copy blueprint/ })).toBeEnabled();
});

test("compact layout reduces the exported footprint and can be switched back", () => {
  render(<App />);
  const control = screen.getByRole("checkbox", { name: "Compact layout" });
  expect(control).not.toBeChecked();
  const standardString = showExport().value;
  const standard = decodeBlueprint(standardString).blueprint;
  const standardSize = footprint(standard.entities);
  expect(screen.getByText(/Footprint:/)).toHaveTextContent(
    `Footprint: ${standardSize.width} × ${standardSize.height} tiles`,
  );
  fireEvent.click(screen.getByRole("tab", { name: "Layout", exact: true }));
  expect(
    screen.getByText(`Footprint: ${standardSize.width} × ${standardSize.height} tiles`),
  ).toBeInTheDocument();
  fireEvent.click(control);
  const compact = decodeBlueprint(showExport().value).blueprint;
  const compactSize = footprint(compact.entities);
  expect(compactSize.area).toBeLessThan(standardSize.area);
  expect(screen.getByText(/Footprint:/)).toHaveTextContent(
    `Footprint: ${compactSize.width} × ${compactSize.height} tiles`,
  );
  fireEvent.click(screen.getByRole("tab", { name: "Layout", exact: true }));
  expect(
    screen.getByText(`Footprint: ${compactSize.width} × ${compactSize.height} tiles`),
  ).toBeInTheDocument();
  const recipes = (blueprint) =>
    blueprint.entities.map((entity) => entity.recipe).filter(Boolean).sort();
  expect(recipes(compact)).toEqual(recipes(standard));
  expect(screen.getByRole("button", { name: /Copy blueprint/ })).toBeEnabled();
  fireEvent.click(control);
  expect(showExport().value).toBe(standardString);
  fireEvent.click(control);
  fireEvent.click(screen.getByRole("button", { name: "Reset example" }));
  expect(control).not.toBeChecked();
  expect(showExport().value).toBe(standardString);
});

test("invalid manual machine counts can be corrected without losing their controls", () => {
  render(<App />);
  const count = screen.getByLabelText("Count for Electronic circuit");
  fireEvent.change(count, { target: { value: "-1" } });
  expect(screen.getByRole("alert")).toHaveTextContent("whole number");
  fireEvent.change(screen.getByLabelText("Count for Electronic circuit"), {
    target: { value: "4" },
  });
  expect(screen.getByRole("button", { name: /Copy blueprint/ })).toBeEnabled();
});

test("users can add outputs, supply an intermediate externally, and reset", () => {
  render(<App />);
  fireEvent.click(screen.getByRole("button", { name: /Add output/ }));
  expect(screen.getByLabelText("Output recipe 2")).toBeInTheDocument();
  const row = screen.getByRole("row", { name: /Copper cable/ });
  fireEvent.click(
    within(row).getByRole("button", { name: "Supply externally" }),
  );
  expect(
    screen.getByLabelText("Copper cable supply limit"),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Reset example" }));
  expect(screen.queryByLabelText("Output recipe 2")).not.toBeInTheDocument();
  expect(
    screen.queryByLabelText("Copper cable supply limit"),
  ).not.toBeInTheDocument();
});

test("copy failure offers a selectable string and no false success message", async () => {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) },
  });
  render(<App />);
  fireEvent.click(screen.getByRole("button", { name: /Copy blueprint/ }));
  expect(await screen.findByRole("status")).toHaveTextContent(
    "Clipboard access is unavailable",
  );
  expect(
    screen.getByLabelText("Import this string in Factorio"),
  ).toBeInTheDocument();
});

test("Helmod imports become editable native targets and machine counts", () => {
  render(<App />);
  fireEvent.click(screen.getByRole("checkbox", { name: "Compact layout" }));
  const encoded = HelmodFactory.encodeHelmod({
    root: {
      type: "recipe",
      name: "iron-gear-wheel",
      factory: { name: "assembling-machine-1", count: 2 },
    },
  });
  fireEvent.click(screen.getByRole("button", { name: "Import Helmod" }));
  fireEvent.change(screen.getByLabelText("Helmod export"), {
    target: { value: encoded },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Import machine counts" }),
  );
  expect(screen.getByLabelText("Output recipe 1")).toHaveValue(
    "iron-gear-wheel",
  );
  expect(screen.getByLabelText("Output rate 1")).toHaveValue(90);
  expect(screen.getByLabelText("Count for Iron gear wheel")).toHaveValue(2);
  expect(screen.getByLabelText("Count for Iron gear wheel")).toBeEnabled();
  expect(screen.getByRole("checkbox", { name: "Compact layout" })).toBeChecked();
  fireEvent.change(screen.getByLabelText("Output rate 1"), {
    target: { value: "45" },
  });
  expect(screen.getByRole("button", { name: /Copy blueprint/ })).toBeEnabled();
  expect(
    decodeBlueprint(showExport().value).blueprint.entities.filter(
      (entity) => entity.recipe === "iron-gear-wheel",
    ),
  ).toHaveLength(2);
});

test("rate units convert targets and supply together without changing the blueprint", () => {
  render(<App />);
  fireEvent.change(screen.getByLabelText("Iron plate supply limit"), { target: { value: "60" } });
  const original = showExport().value;
  fireEvent.change(screen.getByLabelText("Rate units"), { target: { value: "items/s" } });
  expect(screen.getByLabelText("Output rate 1")).toHaveValue(1);
  expect(screen.getByLabelText("Iron plate supply limit")).toHaveValue(1);
  expect(showExport().value).toBe(original);
  fireEvent.change(screen.getByLabelText("Rate units"), { target: { value: "belts" } });
  expect(screen.getByLabelText("Output rate 1").valueAsNumber).toBeCloseTo(1 / 15, 10);
  expect(screen.getByText(/Enter a fraction or multiple/)).toHaveTextContent("Both lanes count");
  expect(showExport().value).toBe(original);
  fireEvent.change(screen.getByLabelText("Rate units"), { target: { value: "items/min" } });
  expect(screen.getByLabelText("Output rate 1")).toHaveValue(60);
  expect(showExport().value).toBe(original);
});

test("the advanced circuit layout shows both cable lanes and offers stack inserters without stacked inputs", () => {
  render(<App />);
  expect(screen.queryByLabelText("Use stack inserters")).not.toBeInTheDocument();
  fireEvent.click(screen.getByLabelText("Space Age"));
  fireEvent.change(screen.getByLabelText("Output recipe 1"), { target: { value: "advanced-circuit" } });
  fireEvent.change(screen.getByLabelText("Belts"), { target: { value: "turbo-transport-belt" } });
  fireEvent.click(screen.getByLabelText("Include electric smelting from ore"));
  fireEvent.click(screen.getByLabelText("Compact layout"));
  fireEvent.change(screen.getByLabelText("Rate units"), { target: { value: "items/s" } });
  fireEvent.change(screen.getByLabelText("Output rate 1"), { target: { value: "4" } });
  expect(screen.getByText(/4 items\/s · 240 items\/min/)).toHaveTextContent("6.67% of output belt");
  const loads = screen.getByText("Belt loads").closest("summary");
  expect(loads).toHaveTextContent("Copper cable · 40 / 60 items/s · 66.67% · Both lanes");
  expect(screen.queryByRole("note")).not.toBeInTheDocument();
  const toggle = screen.getByLabelText("Use stack inserters");
  expect(toggle).toBeVisible();
  fireEvent.click(toggle);
  expect(screen.getByLabelText("Output stacks")).toHaveValue("2");
  expect(screen.getByLabelText("Input stacks")).toHaveValue("1");
  const stacked = decodeBlueprint(showExport().value).blueprint;
  const arms = stacked.entities.filter((e) => e.name === "stack-inserter");
  expect(arms).toHaveLength(127);
  expect(arms.every((e) => e.override_stack_size === 2)).toBe(true);
  fireEvent.click(toggle);
  expect(decodeBlueprint(showExport().value).blueprint.entities.some((e) => e.name === "stack-inserter")).toBe(false);
});

test("green belts and independent stacking generate real entities and recover safely from overload", () => {
  render(<App />);
  expect(screen.queryByText("Belt stacking")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("checkbox", { name: "Space Age" }));
  expect(screen.getByText("Belt stacking").closest("details")).not.toHaveAttribute("open");
  fireEvent.change(screen.getByLabelText("Output recipe 1"), { target: { value: "copper-cable" } });
  fireEvent.change(screen.getByLabelText("Belts"), { target: { value: "turbo-transport-belt" } });
  fireEvent.change(screen.getByLabelText("Input stacks"), { target: { value: "4" } });
  fireEvent.change(screen.getByLabelText("Output stacks"), { target: { value: "4" } });
  fireEvent.change(screen.getByLabelText("Rate units"), { target: { value: "belts" } });
  fireEvent.change(screen.getByLabelText("Output rate 1"), { target: { value: "0.5" } });
  const exported = decodeBlueprint(showExport().value).blueprint;
  expect(exported.entities.some((entity) => entity.name === "turbo-transport-belt")).toBe(true);
  expect(exported.entities.filter((entity) => entity.name === "stack-inserter").every((entity) => entity.override_stack_size === 4)).toBe(true);
  expect(screen.getByText(/120 items\/s · 7,200 items\/min/)).toHaveTextContent("50% of output belt");
  fireEvent.change(screen.getByLabelText("Output rate 1"), { target: { value: "0.501" } });
  expect(screen.getByText("Belt loads").closest("summary")).toHaveTextContent("50.1% · Both lanes");
  expect(screen.getByLabelText("Import this string in Factorio")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Download" })).toBeEnabled();
  expect(screen.getByRole("button", { name: /Copy blueprint/ })).toBeEnabled();
  fireEvent.change(screen.getByLabelText("Output rate 1"), { target: { value: "0.5" } });
  expect(screen.queryByRole("note")).not.toBeInTheDocument();
  expect(showExport().value).toBeTruthy();
  // 60 plates/s fits on both lanes of one unstacked green belt.
  fireEvent.change(screen.getByLabelText("Input stacks"), { target: { value: "1" } });
  expect(screen.getByText("Belt loads").closest("summary")).toHaveTextContent("Copper plate · 60 / 60 items/s · 100% · Feed both lanes");
  expect(screen.getByRole("button", { name: /Copy blueprint/ })).toBeEnabled();
  fireEvent.change(screen.getByLabelText("Input stacks"), { target: { value: "2" } });
  expect(screen.queryByRole("note")).not.toBeInTheDocument();
  expect(showExport().value).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Reset example" }));
  expect(screen.getByLabelText("Belts")).toHaveValue("transport-belt");
  expect(screen.getByLabelText("Rate units")).toHaveValue("items/min");
  expect(screen.queryByLabelText("Input stacks")).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Output stacks")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("checkbox", { name: "Space Age" }));
  expect(screen.getByLabelText("Input stacks")).toHaveValue("1");
  expect(screen.getByLabelText("Output stacks")).toHaveValue("1");
});

test("blank rate stays invalid across units and can be corrected", () => {
  render(<App />);
  fireEvent.change(screen.getByLabelText("Output rate 1"), { target: { value: "" } });
  fireEvent.change(screen.getByLabelText("Rate units"), { target: { value: "items/s" } });
  expect(screen.getByLabelText("Output rate 1")).toHaveValue(null);
  expect(screen.getByRole("button", { name: /Copy blueprint/ })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Output rate 1"), { target: { value: "1" } });
  expect(screen.getByRole("button", { name: /Copy blueprint/ })).toBeEnabled();
});

test("all catalog targets can be added without duplicate selections or an oversized title", () => {
  render(<App />);
  // Keep the preview hidden while editing a large invalid plan.
  fireEvent.change(screen.getByLabelText("Machine budget"), { target: { value: "1" } });
  const addOutput = screen.getByRole("button", { name: /Add output/ });
  for (let i = 1; i < MAX_OUTPUTS; i++) fireEvent.click(addOutput);
  const recipes = screen.getAllByRole("combobox", { name: /Output recipe/ });
  expect(recipes).toHaveLength(MAX_OUTPUTS);
  expect(new Set(recipes.map((select) => select.value)).size).toBe(MAX_OUTPUTS);
  expect(addOutput).toBeDisabled();
  expect(screen.getByRole("heading", { name: `${MAX_OUTPUTS} output targets` })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Remove output 2" }));
  expect(addOutput).toBeEnabled();
}, 30000);

test("Helmod import keeps Space Age settings and converts canonical rates to the selected unit", () => {
  render(<App />);
  fireEvent.click(screen.getByRole("checkbox", { name: "Space Age" }));
  fireEvent.change(screen.getByLabelText("Belts"), { target: { value: "turbo-transport-belt" } });
  fireEvent.change(screen.getByLabelText("Input stacks"), { target: { value: "2" } });
  fireEvent.change(screen.getByLabelText("Output stacks"), { target: { value: "3" } });
  fireEvent.change(screen.getByLabelText("Rate units"), { target: { value: "items/s" } });
  fireEvent.click(screen.getByRole("button", { name: "Import Helmod" }));
  fireEvent.change(screen.getByLabelText("Helmod export"), { target: { value: HelmodFactory.encodeHelmod({
    type: "recipe", name: "copper-cable", factory: { name: "assembling-machine-3", count: 2 },
  }) } });
  fireEvent.click(screen.getByRole("button", { name: "Import machine counts" }));
  expect(screen.getByLabelText("Output rate 1")).toHaveValue(6);
  expect(screen.getByLabelText("Input stacks")).toHaveValue("2");
  expect(screen.getByLabelText("Output stacks")).toHaveValue("3");
  const blueprint = decodeBlueprint(showExport().value).blueprint;
  expect(blueprint.entities.filter((entity) => entity.name === "stack-inserter")).toHaveLength(2);
});

test("Space Age controls are hidden by default and reset Space Age choices when disabled", () => {
  render(<App />);
  const spaceAge = screen.getByRole("checkbox", { name: "Space Age" });
  expect(spaceAge).not.toBeChecked();
  expect(screen.queryByText("Belt stacking")).not.toBeInTheDocument();
  expect(screen.queryByRole("option", { name: /Green belt/ })).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Electronics machine")).not.toBeInTheDocument();

  fireEvent.click(spaceAge);
  expect(screen.getByText("Belt stacking")).toBeInTheDocument();
  expect(screen.getByLabelText("Electronics machine")).toHaveValue("assembling");
  expect(screen.getByRole("option", { name: /Green belt/ })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Belts"), { target: { value: "turbo-transport-belt" } });
  fireEvent.change(screen.getByLabelText("Input stacks"), { target: { value: "2" } });
  fireEvent.change(screen.getByLabelText("Output stacks"), { target: { value: "4" } });
  fireEvent.change(screen.getByLabelText("Electronics machine"), { target: { value: "electromagnetic-plant" } });
  fireEvent.change(screen.getByLabelText("Machine for Copper cable"), { target: { value: "electromagnetic-plant" } });
  expect(decodeBlueprint(showExport().value).blueprint.entities.some((entity) => entity.name === "electromagnetic-plant")).toBe(true);

  fireEvent.click(spaceAge);
  expect(spaceAge).not.toBeChecked();
  expect(screen.getByLabelText("Belts")).toHaveValue("transport-belt");
  expect(screen.queryByRole("option", { name: /Green belt/ })).not.toBeInTheDocument();
  expect(screen.queryByText("Belt stacking")).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Electronics machine")).not.toBeInTheDocument();
  expect(screen.getByLabelText("Machine for Copper cable")).toHaveValue("assembling-machine-2");
  expect(decodeBlueprint(showExport().value).blueprint.entities.some((entity) => entity.name === "electromagnetic-plant")).toBe(false);
});

test("electronics machine selection uses and previews the electromagnetic plant", () => {
  render(<App />);
  fireEvent.click(screen.getByRole("checkbox", { name: "Space Age" }));
  fireEvent.change(screen.getByLabelText("Electronics machine"), { target: { value: "electromagnetic-plant" } });

  const blueprint = decodeBlueprint(showExport().value).blueprint;
  expect(blueprint.entities.some((entity) => entity.name === "electromagnetic-plant")).toBe(true);
  expect(
    within(screen.getByRole("row", { name: /Electronic circuit/ })).getByText("60"),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("tab", { name: "Layout", exact: true }));
  expect(screen.getAllByText("EM").length).toBeGreaterThan(0);
  expect(document.querySelector(".legend")).toHaveTextContent("Electromagnetic plant");
});

test("importing a Helmod electromagnetic plant enables Space Age", () => {
  render(<App />);
  const encoded = HelmodFactory.encodeHelmod({
    type: "recipe",
    name: "electronic-circuit",
    factory: { name: "electromagnetic-plant", count: 2 },
  });
  fireEvent.click(screen.getByRole("button", { name: "Import Helmod" }));
  fireEvent.change(screen.getByLabelText("Helmod export"), { target: { value: encoded } });
  fireEvent.click(screen.getByRole("button", { name: "Import machine counts" }));

  expect(screen.getByRole("checkbox", { name: "Space Age" })).toBeChecked();
  expect(screen.getByLabelText("Electronics machine")).toBeInTheDocument();
  expect(screen.getByLabelText("Machine for Electronic circuit")).toHaveValue("electromagnetic-plant");
});

test("reset can be undone, and any later edit drops the undo", () => {
  render(<App />);
  fireEvent.change(screen.getByLabelText("Output rate 1"), { target: { value: "120" } });
  fireEvent.click(screen.getByRole("button", { name: "Reset example" }));
  expect(screen.getByLabelText("Output rate 1")).toHaveValue(60);
  expect(screen.getByRole("status")).toHaveTextContent("Example line restored.");
  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  expect(screen.getByLabelText("Output rate 1")).toHaveValue(120);
  expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Reset example" }));
  fireEvent.change(screen.getByLabelText("Output rate 1"), { target: { value: "30" } });
  expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
});

test("view tabs follow the arrow keys with a single tab stop", () => {
  render(<App />);
  const layout = screen.getByRole("tab", { name: "Layout", exact: true });
  expect(layout).toHaveAttribute("tabindex", "0");
  fireEvent.keyDown(layout, { key: "ArrowRight" });
  const materials = screen.getByRole("tab", { name: "Build list" });
  expect(materials).toHaveAttribute("aria-selected", "true");
  expect(materials).toHaveFocus();
  expect(layout).toHaveAttribute("tabindex", "-1");
  fireEvent.keyDown(layout, { key: "ArrowLeft" });
  expect(screen.getByRole("tab", { name: "Blueprint string" })).toHaveAttribute("aria-selected", "true");
});

test("a supply limit below demand is flagged on its own field", () => {
  render(<App />);
  const limit = screen.getByLabelText("Iron plate supply limit");
  expect(limit).not.toHaveAttribute("aria-invalid");
  fireEvent.change(limit, { target: { value: "10" } });
  expect(limit).toHaveAttribute("aria-invalid", "true");
  expect(screen.getByText(/limit is 50 short/)).toBeInTheDocument();
  expect(screen.getByLabelText("Copper plate supply limit")).not.toHaveAttribute("aria-invalid");

  // E1: Tiny deficit rejected by rateExceeds must also mark the field invalid.
  fireEvent.change(limit, { target: { value: "59.99999999" } });
  expect(screen.getByRole("alert")).toHaveTextContent(/Iron plate needs/);
  expect(limit).toHaveAttribute("aria-invalid", "true");

  // Negative limits show a non-negative error rather than a misleading "short" delta.
  fireEvent.change(limit, { target: { value: "-5" } });
  expect(limit).toHaveAttribute("aria-invalid", "true");
  expect(screen.getByText(/must be 0 or greater/i, { selector: "strong" })).toBeInTheDocument();
  expect(screen.queryByText(/limit is 65 short/)).not.toBeInTheDocument();
});

test("output feedback uses full belts and numbered exits without blocking export", () => {
  render(<App />);
  expect(screen.getByText(/^1 item\/s · 60 items\/min/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Output rate 1"), { target: { value: "1000" } });
  expect(screen.getByText(/55.56% of 2 output belts/)).toBeInTheDocument();
  expect(screen.queryByRole("note")).not.toBeInTheDocument();
  expect(screen.getByText("Electronic circuit · Belt 2")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Copy blueprint/ })).toBeEnabled();
});

test("cable changes from two lanes to one when upgrading red belts to blue", () => {
  render(<App />);
  fireEvent.change(screen.getByLabelText("Rate units"), { target: { value: "items/s" } });
  fireEvent.change(screen.getByLabelText("Output rate 1"), { target: { value: "7" } });
  fireEvent.change(screen.getByLabelText("Belts"), { target: { value: "fast-transport-belt" } });
  fireEvent.click(screen.getByRole("checkbox", { name: "Include electric smelting from ore" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Compact layout" }));

  const summary = screen.getByText("Belt loads").closest("summary");
  expect(summary).toHaveTextContent("Copper cable · 21 / 30 items/s · 70% · Both lanes");
  expect(screen.getByText(/Needs 7 \/ sec/)).toBeInTheDocument();
  expect(screen.queryByText("Section 1")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Copy blueprint/ })).toBeEnabled();
  expect(decodeBlueprint(showExport().value).blueprint.label).not.toContain("(2×)");

  fireEvent.change(screen.getByLabelText("Belts"), { target: { value: "express-transport-belt" } });
  expect(summary).toHaveTextContent("Copper cable · 21 / 45 items/s · 46.67% · One lane");
  expect(screen.queryByRole("note")).not.toBeInTheDocument();
});

test("numbered feed belts collapse into one when supplies arrive stacked", () => {
  render(<App />);
  fireEvent.change(screen.getByLabelText("Output recipe 1"), { target: { value: "iron-gear-wheel" } });
  fireEvent.change(screen.getByLabelText("Output rate 1"), { target: { value: "900" } });
  expect(screen.getByText(/Needs 1,800 \/ min · 2 belts of 900/)).toBeInTheDocument();
  expect(screen.getByText("Iron plate · Belt 2")).toBeInTheDocument();
  fireEvent.click(screen.getByLabelText("Space Age"));
  fireEvent.change(screen.getByLabelText("Input stacks"), { target: { value: "2" } });
  expect(screen.queryByText("Iron plate · Belt 2")).not.toBeInTheDocument();
  expect(screen.getByText(/Needs 1,800 \/ min · Feed both lanes/)).toBeInTheDocument();
  expect(screen.getByLabelText("Use stack inserters")).not.toBeChecked();
});

test("pipe capacity still creates separate sections with aligned inputs", () => {
  render(<App />);
  fireEvent.click(screen.getByLabelText("Space Age"));
  fireEvent.change(screen.getByLabelText("Belts"), { target: { value: "turbo-transport-belt" } });
  fireEvent.click(screen.getByLabelText("Use stack inserters"));
  fireEvent.change(screen.getByLabelText("Output recipe 1"), { target: { value: "sulfur" } });
  fireEvent.change(screen.getByLabelText("Output rate 1"), { target: { value: "4900" } });
  expect(screen.getByRole("note")).toHaveTextContent("2 parallel sections");
  expect(screen.getByRole("note")).toHaveTextContent("1,200 fluid/s");
  expect(screen.getByText("Section 2")).toBeInTheDocument();
  expect(decodeBlueprint(showExport().value).blueprint.label).toContain("(2×)");
});

test("processing units show piped sulfuric acid, pipe legend, and export valid pipe entities", () => {
  render(<App />);
  fireEvent.change(screen.getByLabelText("Belts"), {
    target: { value: "express-transport-belt" },
  });
  fireEvent.change(screen.getByLabelText("Output rate 1"), {
    target: { value: "15" },
  });
  fireEvent.change(screen.getByLabelText("Output recipe 1"), {
    target: { value: "processing-unit" },
  });
  expect(screen.getByLabelText("Sulfuric acid supply limit")).toBeInTheDocument();
  expect(screen.getByText(/Needs 75 fluid\/min/)).toBeInTheDocument();
  expect(screen.getByLabelText("Petroleum gas supply limit")).toBeInTheDocument();
  expect(screen.getByText(/Needs 600 fluid\/min/)).toBeInTheDocument();
  expect(screen.getByLabelText("Machine for Plastic bar")).toHaveValue("chemical-plant");
  expect(screen.getAllByText("CP").length).toBeGreaterThan(0);
  expect(document.querySelector(".legend")).toHaveTextContent("Chemical plant");
  expect(document.querySelector(".legend")).toHaveTextContent("Pipes");
  expect(screen.getByText("Sulfuric acid (pipe)")).toBeInTheDocument();
  expect(screen.getByText("Petroleum gas (pipe)")).toBeInTheDocument();

  const blueprint = decodeBlueprint(showExport().value).blueprint;
  expect(blueprint.entities.some((e) => e.recipe === "processing-unit")).toBe(true);
  expect(blueprint.entities.some((e) => e.name === "chemical-plant" && e.recipe === "plastic-bar")).toBe(true);
  expect(blueprint.entities.some((e) => e.name === "pipe")).toBe(true);
  expect(blueprint.entities.some((e) => e.name === "pipe-to-ground")).toBe(true);

  // Switching to belts mode keeps fluid inputs in fluid/s instead of belts.
  fireEvent.change(screen.getByLabelText("Rate units"), {
    target: { value: "belts" },
  });
  expect(screen.getByText(/Needs 1.25 fluid\/s/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("tab", { name: "Layout" }));
  expect(screen.getByText("1.25/s")).toBeInTheDocument();
  expect(showExport().value).toBeTruthy();
  expect(screen.getByText(/Needs 10 fluid\/s/)).toBeInTheDocument();

  // Enforces fluid supply limit and recovers when cleared.
  fireEvent.change(screen.getByLabelText("Sulfuric acid supply limit"), {
    target: { value: "0.5" },
  });
  expect(screen.getByRole("alert")).toHaveTextContent("Sulfuric acid needs 75/min");
  expect(screen.getByRole("button", { name: /Copy blueprint/ })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Sulfuric acid supply limit"), {
    target: { value: "" },
  });
  expect(screen.getByRole("button", { name: /Copy blueprint/ })).toBeEnabled();

  // Supplying plastic externally removes chemical plants and offers a per-item Build in line toggle.
  const plasticRow = screen.getByRole("row", { name: /Plastic bar/ });
  fireEvent.click(within(plasticRow).getByRole("button", { name: "Supply externally" }));
  expect(screen.getByLabelText("Plastic bar supply limit")).toBeInTheDocument();
  expect(screen.queryByLabelText("Petroleum gas supply limit")).not.toBeInTheDocument();
  const plasticInputRow = screen.getByLabelText("Plastic bar supply limit").closest(".input-row");
  fireEvent.click(within(plasticInputRow).getByRole("button", { name: "Build in line" }));
  expect(screen.queryByLabelText("Plastic bar supply limit")).not.toBeInTheDocument();
  expect(screen.getByLabelText("Petroleum gas supply limit")).toBeInTheDocument();
  expect(screen.getByLabelText("Machine for Plastic bar")).toHaveValue("chemical-plant");
});

test("all six vanilla science packs are selectable, grouped properly, and export valid blueprints", () => {
  render(<App />);
  const select = screen.getByLabelText("Output recipe 1");
  const groups = Object.fromEntries(
    Array.from(select.querySelectorAll("optgroup")).map((group) => [
      group.label,
      Array.from(group.querySelectorAll("option")).map((opt) => opt.value),
    ]),
  );
  expect(groups["Logistics"]).toContain("rail");
  expect(groups["Production"]).toContain("productivity-module");
  for (const pack of [
    "automation-science-pack",
    "logistic-science-pack",
    "military-science-pack",
    "chemical-science-pack",
    "production-science-pack",
    "utility-science-pack",
  ]) {
    expect(groups["Intermediate products"]).toContain(pack);
  }

  // Switch to the export tab before selecting multi-stage science lines so jsdom
  // skips rendering large SVG previews while verifying inputs and exports.
  fireEvent.click(screen.getByRole("tab", { name: "Blueprint string" }));
  fireEvent.change(screen.getByLabelText("Belts"), {
    target: { value: "express-transport-belt" },
  });
  fireEvent.change(screen.getByLabelText("Output rate 1"), {
    target: { value: "15" },
  });
  fireEvent.change(select, { target: { value: "utility-science-pack" } });
  expect(screen.getByLabelText("Lubricant supply limit")).toBeInTheDocument();
  expect(screen.getByLabelText("Sulfuric acid supply limit")).toBeInTheDocument();
  expect(screen.getByLabelText("Petroleum gas supply limit")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Copy blueprint/ })).toBeEnabled();
  const utilityBp = decodeBlueprint(
    screen.getByLabelText("Import this string in Factorio").value,
  ).blueprint;
  expect(utilityBp.entities.some((e) => e.recipe === "utility-science-pack")).toBe(true);
  expect(utilityBp.entities.some((e) => e.recipe === "flying-robot-frame")).toBe(true);

  fireEvent.change(select, { target: { value: "chemical-science-pack" } });
  expect(screen.getByLabelText("Water supply limit")).toBeInTheDocument();
  expect(screen.getByLabelText("Petroleum gas supply limit")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Copy blueprint/ })).toBeEnabled();
  const chemBp = decodeBlueprint(
    screen.getByLabelText("Import this string in Factorio").value,
  ).blueprint;
  expect(chemBp.entities.some((e) => e.recipe === "chemical-science-pack")).toBe(true);
  expect(chemBp.entities.some((e) => e.recipe === "sulfur")).toBe(true);
}, 30000);

test("an exceeded machine budget is flagged on its field and can be raised in one click", () => {
  render(<App />);
  const budget = screen.getByLabelText("Machine budget");
  expect(budget).not.toHaveAttribute("aria-invalid");
  fireEvent.change(budget, { target: { value: "1" } });
  expect(budget).toHaveAttribute("aria-invalid", "true");
  fireEvent.click(screen.getByRole("button", { name: "Raise budget to 6" }));
  expect(budget).toHaveValue(6);
  expect(budget).not.toHaveAttribute("aria-invalid");
  expect(screen.getByRole("button", { name: /Copy blueprint/ })).toBeEnabled();
  // A malformed budget has no single correct value to offer.
  fireEvent.change(budget, { target: { value: "" } });
  expect(budget).toHaveAttribute("aria-invalid", "true");
  expect(screen.queryByRole("button", { name: /Raise budget/ })).not.toBeInTheDocument();
});

test("a pinned machine count is validated in place and can return to automatic sizing", () => {
  render(<App />);
  const count = screen.getByLabelText("Count for Electronic circuit");
  const name = "Size Electronic circuit automatically";
  expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
  fireEvent.change(count, { target: { value: "1" } });
  expect(count).toHaveAttribute("aria-invalid", "true");
  fireEvent.change(count, { target: { value: "8" } });
  expect(count).not.toHaveAttribute("aria-invalid");
  fireEvent.click(screen.getByRole("button", { name }));
  expect(count).toHaveValue(null);
  expect(count).toHaveFocus();
  expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
});

test("Helmod import needs a string, explains failures, and cancels back to its button", () => {
  render(<App />);
  const open = screen.getByRole("button", { name: "Import Helmod" });
  fireEvent.click(open);
  const field = screen.getByLabelText("Helmod export");
  expect(field).toHaveFocus();
  const submit = screen.getByRole("button", { name: "Import machine counts" });
  expect(submit).toBeDisabled();
  fireEvent.change(field, { target: { value: "not a line" } });
  fireEvent.click(submit);
  expect(field).toHaveAccessibleDescription(screen.getByRole("alert").textContent);
  fireEvent.change(field, { target: { value: "edited" } });
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(field).not.toBeInTheDocument();
  expect(open).toHaveFocus();
});

test("the drawing zooms from the keyboard and with a pinch, but not a plain scroll", () => {
  render(<App />);
  const drawing = screen.getByRole("region", { name: /Blueprint preview/ });
  fireEvent.keyDown(drawing, { key: "+" });
  expect(screen.getByText("150%")).toBeInTheDocument();
  fireEvent.keyDown(drawing, { key: "0" });
  expect(screen.getByText("100%")).toBeInTheDocument();
  expect(fireEvent.wheel(drawing, { deltaY: -40 })).toBe(true);
  expect(screen.getByText("100%")).toBeInTheDocument();
  expect(fireEvent.wheel(drawing, { deltaY: -40, ctrlKey: true })).toBe(false);
  expect(screen.getByText("140%")).toBeInTheDocument();
});

test.each(["", "0", "-5", "1e12"])("output rate %j is flagged on its own field until corrected", (value) => {
  render(<App />);
  const rate = screen.getByLabelText("Output rate 1");
  expect(rate).not.toHaveAttribute("aria-invalid");
  fireEvent.change(rate, { target: { value } });
  expect(rate).toHaveAttribute("aria-invalid", "true");
  fireEvent.change(rate, { target: { value: "60" } });
  expect(rate).not.toHaveAttribute("aria-invalid");
});
