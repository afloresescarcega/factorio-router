# Factorio Router interface

The planner opens on an editable production line. The drawing, build list and blueprint string all describe the same export. Keep the current recipe, constraint status and export buttons together so a player can change one setting and check the result.

## Workspace

- The header holds the Space Age switch, Reset example and Import Helmod. An import opens in place. Reset and import offer Undo until the next edit.
- Output targets stays open. Machines & transport and Input supply are disclosures. They start closed on phones so the drawing is within reach. Closing a section keeps its values and validation.
- The selected recipe heads the blueprint panel. Its status uses a lamp and text. The tabs share a single footprint measurement. A single row of totals sits under the active view.
- The production table follows the blueprint. At widths below 766 pixels **inside the table container**, each step groups the recipe and rate above the machine and count controls. Keep the row header and accessible field names at every width. Automatic counts are muted placeholders; a pinned count is amber with a button that returns it to automatic sizing.
- Keep operating instructions near the relevant controls. Longer explanations live under Planning assumptions or in the blueprint string view.

## Materials and typography

The metal finish comes from a faint inline SVG grain, a highlight along the upper edge and a shaded lower edge. Panels and buttons use a raised edge. Inputs and the drawing sit in recesses. Keep corners square. The parallel grooves in each heading fill the space between its title and its controls.

Use the tokens in [App.css](../frontend/src/App.css) for new controls.

| Token | Purpose |
| --- | --- |
| `--ground` | Dark graphite behind the workspace |
| `--panel`, `--raised` | Brushed panel surface and edge |
| `--well`, `--sunken` | Input wells and readouts |
| `--canvas` | Drawing grid |
| `--ink`, `--muted` | Primary and supporting text |
| `--amber` | Copy blueprint, current tab, checked controls, focus and hover |
| `--green` | Ready status and destination markers |
| `--error` | Constraint messages and invalid input limits |

Titillium Web carries labels, values and recipe names. Use Barlow Condensed for the wordmark and short panel headings. Both ship with the app through Fontsource. The [font notices](../frontend/public/font-licenses.txt) ship in the static build.

## Items and drawing

[Icons.jsx](../frontend/src/Icons.jsx) defines the control icons and original inventory symbols. Each item belongs to a visual family. A 40-unit symbol can appear in a selector, the build list, a machine or a port label. Keep the item name beside its icon. No game sprites are required.

[BlueprintPreview.jsx](../frontend/src/BlueprintPreview.jsx) draws the entities in their exported positions. One grid square is one tile. Belt chevrons follow travel, inserters point from pickup to drop, and dashed links show buried runs under the surface entities. The diagram uses the selected belt tier and shows a machine's recipe where available.

Port labels use the current rate unit, including distinct input and output stack heights. When a line splits, each entrance shows its share. Wide views reserve space outside the route for labels and connect crowded labels to their ports. Narrow views put names directly above the route. Below seven screen pixels per tile, belts become solid runs in the belt color and machines become plain blocks so routes stay traceable. Zoom, drag, Fit and Expand affect only the view.

## Interaction and accessibility

- Buttons have a pressed state and keyboard focus outline. Preserve the native behavior of selects, number inputs and disclosures.
- Keep one tab stop in the blueprint tab list. Left and right arrows move between views. The drawing accepts keyboard scrolling, `+` / `-` to zoom and `0` to fit. A pinch or Ctrl + scroll zooms around the pointer; a plain scroll always moves the page. Escape closes the expanded layout and restores focus to Expand.
- Pair color with words, shapes or icons. On a failed constraint, remove the stale blueprint and disable export. Name the constraint and mark every field that causes it with `aria-invalid`, which carries the error styling. Offer a one-click fix when only one value would resolve it, such as raising the machine budget.
- Maintain at least 4.5:1 contrast for body text. Respect reduced motion preferences.
