import React, { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { EAST, NORTH, SOUTH, WEST, entitySize } from "./layout.js";
import { MACHINES } from "./recipeCatalog.js";
import { fluidRateScale, rateScale } from "./transport.js";
import { formatRate, title } from "./planner.js";
import { beltColor, Icon, ItemGlyph } from "./Icons.jsx";

const COLORS = {
  machine: "#67abcf",
  "chemical-plant": "#d990cf",
  "electromagnetic-plant": "#eab258",
  inserter: "#7ca9fa",
  "stack-inserter": "#cae6c1",
  pipe: "#6ddad4",
  input: "#f5b648",
  output: "#8bda83",
  pole: "#e18956",
};

// Below this many screen pixels per tile, chevrons and rails blur into the canvas.
const DETAIL_PITCH = 7;
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 10;

function machineLabel(name) {
  if (name === "electromagnetic-plant") return "EM";
  if (name === "electric-furnace") return "EF";
  if (name === "chemical-plant") return "CP";
  return `A${name.at(-1)}`;
}

// Local coordinates point up. Shared symbols keep long transport runs cheap
// to redraw and retain the direction and scale of each exported tile. Distant
// views swap the belt symbol for a solid run, so routes stay traceable.
function TileSymbols({ detailed }) {
  return (
    <defs>
      <pattern id="tile-grid" width="5" height="5" patternUnits="userSpaceOnUse">
        <path
          d="M0 0H5V5H0ZM1 0V5M2 0V5M3 0V5M4 0V5M0 1H5M0 2H5M0 3H5M0 4H5"
          fill="none"
          stroke="#838b88"
          strokeOpacity=".13"
          strokeWidth=".05"
        />
        <path d="M0 5V0H5" fill="none" stroke="#b0beb6" strokeOpacity=".16" strokeWidth=".09" />
        <path
          d="M0 .2V0H.2M4.8 0H5V.2M0 4.8V5H.2M4.8 5H5V4.8"
          fill="none"
          stroke="#b0beb6"
          strokeOpacity=".35"
          strokeWidth=".08"
        />
      </pattern>
      {detailed ? (
        <g id="track">
          <path d="M-.49-.51H.49V.51H-.49Z" fill="#101315" />
          <path d="M-.41-.5V.5M.41-.5V.5" stroke="#a09780" strokeWidth=".09" />
          <path d="M-.34-.47H.34V.47H-.34Z" fill="#544d3c" />
          <path d="M-.35-.37H.35M-.35.35H.35" stroke="#26251e" strokeWidth=".08" />
          <path d="m-.27.17.27-.3.27.3" stroke="currentColor" fill="none" strokeWidth=".16" />
        </g>
      ) : (
        <path id="track" d="M-.32-.5H.32V.5H-.32Z" fill="currentColor" fillOpacity=".8" />
      )}
      <g id="splitter">
        <use href="#track" x="-.5" />
        <use href="#track" x=".5" />
        <rect
          x="-.93"
          y="-.36"
          width="1.86"
          height=".72"
          fill="url(#steel)"
          stroke="#121412"
          strokeWidth=".09"
        />
        <path d="M-.7 0H.7" stroke="#1a1a15" strokeWidth=".35" />
        <path d="M-.7 0H.7" stroke="currentColor" strokeWidth=".27" strokeDasharray=".2 .1" />
      </g>
      <g id="tunnel">
        <use href="#track" />
        <path d="M-.39.15v-.47h.78v.47" fill="#1a1713" stroke="currentColor" strokeWidth=".18" />
        <path d="M-.27-.33h.54" stroke="#372d1e" strokeWidth=".13" strokeDasharray=".1 .12" />
      </g>
      <g id="pipe">
        <rect
          x="-.44"
          y="-.44"
          width=".88"
          height=".88"
          fill="#285251"
          stroke={COLORS.pipe}
          strokeWidth=".07"
        />
        <circle r=".27" fill="#122222" stroke="#c2f4ec" strokeWidth=".08" />
      </g>
      <g id="pipe-to-ground">
        <use href="#pipe" />
        <path d="M0-.42V.15M-.4.24H.4" fill="none" stroke={COLORS.pipe} strokeWidth=".24" />
      </g>
      <g id="pole">
        <rect x="-.36" y="-.36" width=".72" height=".72" fill="#623a29" stroke="#eaa573" strokeWidth=".1" />
        <circle r=".18" fill="#ffe0a2" />
      </g>
      <g id="arm">
        <circle r=".39" fill="#283346" stroke="currentColor" strokeWidth=".1" />
        <path d="M0 .4V-.42M-.25-.12 0-.42.25-.12" stroke="currentColor" strokeWidth=".18" fill="none" />
      </g>
    </defs>
  );
}

function Machine({ entity }) {
  const [size] = entitySize(entity);
  return (
    <g transform={`scale(${size / 40})`} color={COLORS[entity.name] || COLORS.machine}>
      <rect x="-19" y="-19" width="38" height="38" fill="#161c20" stroke="#080a0a" strokeWidth="2" />
      <rect x="-17" y="-17" width="34" height="34" fill="currentColor" />
      <rect x="-17" y="-17" width="34" height="34" fill="url(#glint)" />
      <g className="machine-detail">
        <path d="M-18-11h7v-7m29 7h-7v-7m-29 29h7v7m29-7h-7v7" stroke="#31373a" strokeWidth="3" fill="none" />
        <rect x="-12" y="-12" width="24" height="24" fill="#14202a" stroke="#273238" strokeWidth="2" />
        <ItemGlyph name={entity.recipe || entity.name} x="-12" y="-12" width="24" height="24" />
        <rect x="-8" y="9" width="16" height="10" fill="#121818" />
        <text textAnchor="middle" y="17" fontSize="9" fontWeight="700" fill="#f9ecd3">
          {machineLabel(entity.name)}
        </text>
      </g>
    </g>
  );
}

function tileName(entity) {
  const { name } = entity;
  if (name === "medium-electric-pole") return "pole";
  if (name === "pipe" || name === "pipe-to-ground") return name;
  if (name.includes("inserter")) return "arm";
  if (name.endsWith("splitter")) return "splitter";
  if (name.includes("underground")) return "tunnel";
  return "track";
}

function Transport({ entity }) {
  const tile = tileName(entity);
  // Inserters point toward pickup in the blueprint. The symbol shows flow.
  const reverse = tile === "arm" || (tile === "tunnel" && entity.type === "output");
  const angle = (entity.direction || 0) * 22.5 + (reverse ? 180 : 0);
  const color = tile === "arm" ? COLORS[entity.name] || COLORS.inserter : beltColor(entity.name);
  return <use href={`#${tile}`} transform={`rotate(${angle})`} color={color} />;
}

function Entity({ entity }) {
  const { x, y } = entity.position;
  return (
    <g className="entity" transform={`translate(${x} ${y})`}>
      <title>
        {title(entity.name)}
        {entity.recipe ? ` · ${title(entity.recipe)}` : ""} · {x}, {y}
        {entity.type ? ` · ${entity.type}` : ""}
        {entity.override_stack_size ? ` · ${entity.override_stack_size} items per batch` : ""}
      </title>
      {Object.hasOwn(MACHINES, entity.name) ? <Machine entity={entity} /> : <Transport entity={entity} />}
    </g>
  );
}

const directions = { [NORTH]: [0, -1], [EAST]: [1, 0], [SOUTH]: [0, 1], [WEST]: [-1, 0] };

function findUndergroundEnd(ends, name, { x, y }, travel) {
  const [dx, dy] = directions[travel];
  // Eleven tiles is the longest possible endpoint distance (turbo belt).
  for (let distance = 1; distance <= 11; distance++) {
    const x2 = x + dx * distance;
    const y2 = y + dy * distance;
    if (ends.get(`${name}:${x2},${y2}`) === travel) return { x: x2, y: y2 };
  }
  return null;
}

// Draw below the surface entities so a belt crossing the tunnel stays visible.
function UndergroundLinks({ entities }) {
  const ends = new Map();
  const links = [];
  for (const {
    name,
    direction,
    type,
    position: { x, y },
  } of entities) {
    if (type === "output" || name === "pipe-to-ground") {
      ends.set(`${name}:${x},${y}`, direction);
    }
  }
  for (const { name, direction, type, position } of entities) {
    const pipe = name === "pipe-to-ground";
    if (pipe ? direction !== WEST && direction !== NORTH : type !== "input") continue;
    // Pipe directions face the surface connection, opposite the buried run.
    const travel = pipe ? (direction + 8) % 16 : direction;
    const end = findUndergroundEnd(ends, name, position, travel);
    if (!end) continue;
    const { x, y } = position;
    links.push(
      <line
        key={`${x},${y}`}
        x1={x}
        y1={y}
        x2={end.x}
        y2={end.y}
        stroke={pipe ? COLORS.pipe : beltColor(name)}
      />,
    );
  }
  return (
    <g strokeWidth=".18" strokeDasharray=".36 .24" opacity=".72">
      {links}
    </g>
  );
}

const Factory = memo(function Factory({ blueprint }) {
  const positions = new Map(blueprint.entities.map((e) => [e.entity_number, e.position]));
  return (
    <>
      <UndergroundLinks entities={blueprint.entities} />
      {blueprint.wires.map(([a, , b]) => {
        const start = positions.get(a);
        const end = positions.get(b);
        return (
          <line
            key={`${a}-${b}`}
            x1={start.x}
            y1={start.y}
            x2={end.x}
            y2={end.y}
            stroke={COLORS.pole}
            strokeOpacity=".8"
            strokeWidth=".085"
          />
        );
      })}
      {blueprint.entities.map((entity) => (
        <Entity key={entity.entity_number} entity={entity} />
      ))}
    </>
  );
});

function portName(port) {
  const section = port.section ? ` #${port.section}` : "";
  const belt = port.belt ? ` · Belt ${port.belt}` : "";
  return title(port.item) + (port.fluid ? " (pipe)" : "") + section + belt;
}

function portWidth(port) {
  return Math.max(121, portName(port).length * 7 + 49);
}

function portRate(port, { rateUnit, belt, inputStackSize, outputStackSize }) {
  const stack = port.kind === "input" ? inputStackSize : outputStackSize;
  const scale = port.fluid ? fluidRateScale(rateUnit) : rateScale(rateUnit, belt, stack);
  const rate = formatRate(port.rate / scale);
  if (rateUnit === "belts" && !port.fluid) return `${rate} belts`;
  return `${rate}/${rateUnit === "items/min" ? "min" : "s"}`;
}

function Port({ port, rate, scale, compact, width, shift }) {
  const input = port.kind === "input";
  const name = portName(port);
  const accent = port.fluid ? COLORS.pipe : COLORS[port.kind];
  const leader = 34;
  const offset = input ? -width - leader : leader;
  return (
    <g transform={`translate(${port.x + 0.5} ${port.y + 0.5})`}>
      <title>
        {port.kind}: {name} · {rate}
      </title>
      {compact ? (
        <g transform={`scale(${scale})`}>
          <text
            x="0"
            y="-10"
            textAnchor={input ? "start" : "end"}
            fontSize="14"
            fontWeight="600"
            stroke="#15191b"
            strokeWidth="4"
            paintOrder="stroke"
            fill={accent}
          >
            {name}
          </text>
        </g>
      ) : (
        <g transform={`scale(${scale})`}>
          <path
            d={input ? `M-34 ${shift} L-14 0` : `M8 0 L28 ${shift}`}
            fill="none"
            stroke={accent}
            strokeWidth="1.5"
          />
          <g transform={`translate(${offset} ${shift - 20})`}>
            <rect width={width} height="40" fill="#202324" stroke="#535455" />
            <ItemGlyph name={port.item} x="5" y="6" width="28" height="28" />
            <text x="39" y="16" fontSize="14" fontWeight="600" fill="#f3f0e8">
              {name}
            </text>
            <text x="39" y="32" fontSize="13" fill={accent} fontWeight="600">
              {rate}
            </text>
          </g>
          <path
            d="M-6 0H6m-5-5 5 5-5 5"
            transform={`translate(${input ? -14 : leader - 8} ${input ? 0 : shift})`}
            fill="none"
            stroke={accent}
            strokeWidth="2"
          />
        </g>
      )}
    </g>
  );
}

// Pack each side in flow order. Leave enough room for the remaining labels
// below each port, and lead displaced labels back to their actual belt or pipe.
function PortColumn({ ports, transport, compact, scale, top, height }) {
  if (!ports.length) return null;
  const ordered = ports.toSorted((a, b) => a.y - b.y);
  const width = Math.max(...ports.map(portWidth));
  const size = Math.min(scale, height / (ordered.length * 46));
  let lower = top + size * 23;
  const upper = top + height - size * 23;
  return ordered.map((port, index) => {
    const y = port.y + 0.5;
    const last = upper - (ordered.length - index - 1) * size * 46;
    const position = Math.max(lower, Math.min(y, last));
    lower = position + size * 46;
    const next = ordered[index + 1];
    const gap = next ? next.y - port.y : Infinity;
    return (
      <Port
        key={`${port.item}-${port.x}-${port.y}`}
        port={port}
        rate={portRate(port, transport)}
        width={width}
        scale={compact ? Math.min(scale, gap / 28) : size}
        compact={compact}
        shift={(position - y) / size}
      />
    );
  });
}

function SectionMarkers({ layout, fontSize }) {
  const { bounds, sectionBounds } = layout;
  return sectionBounds.map((band, index) => {
    const next = sectionBounds[index + 1];
    const y = next && (band.bottom + next.top) / 2;
    return (
      <g key={band.section}>
        <text x={bounds.left} y={band.top - 0.7} fill="#c3c0b6" fontSize={fontSize}>
          Section {band.section}
        </text>
        {next && (
          <line
            x1={bounds.left}
            x2={bounds.right}
            y1={y}
            y2={y}
            stroke="#99958e"
            strokeDasharray=".6 .6"
            strokeWidth=".1"
          />
        )}
      </g>
    );
  });
}

function Drawing({ layout, transport, width, height, zoom }) {
  const { bounds, footprint, sections, blueprint } = layout;
  const ports = layout.annotations.filter((a) => a.kind !== "machine");
  // Small screens put text above the entrances instead of reserving side columns.
  const compact = width < 640;
  const margin = Math.max(...ports.map(portWidth)) + 43;
  const gutter = compact ? 18 : Math.min(width * 0.26, margin);
  const pitch = Math.min(
    Math.max(1, width - 2 * gutter) / footprint.width,
    Math.max(1, height - 60) / footprint.height,
  );
  const labelScale = (compact ? 1 : gutter / margin) / pitch;
  const w = width / pitch;
  const h = height / pitch;
  const detailed = pitch * zoom >= DETAIL_PITCH;
  const x = (bounds.left + bounds.right + 1 - w) / 2;
  const y = (bounds.top + bounds.bottom + 1 - h) / 2;
  return (
    <svg
      role="img"
      className={detailed ? undefined : "distant"}
      aria-label={`Blueprint with ${blueprint.blueprint.entities.length} entities`}
      viewBox={`${x} ${y} ${w} ${h}`}
      style={{ width: `${zoom * 100}%`, height: `${zoom * 100}%` }}
    >
      <TileSymbols detailed={detailed} />
      <rect x={x} y={y} width={w} height={h} fill="url(#tile-grid)" />
      {sections > 1 && <SectionMarkers layout={layout} fontSize={Math.max(1.2, 11 / pitch)} />}
      <Factory blueprint={blueprint.blueprint} />
      {["input", "output"].map((kind) => (
        <PortColumn
          key={kind}
          ports={ports.filter((a) => a.kind === kind)}
          transport={transport}
          top={y}
          height={h}
          scale={labelScale}
          compact={compact}
        />
      ))}
    </svg>
  );
}

function Legend({ materials }) {
  const has = (name) => materials.some((item) => item.name === name);
  const belt = materials.find((item) => item.name.endsWith("transport-belt"));
  const entries = [
    [COLORS.machine, "Machines"],
    [has("chemical-plant") && COLORS["chemical-plant"], "Chemical plant"],
    [has("electromagnetic-plant") && COLORS["electromagnetic-plant"], "Electromagnetic plant"],
    [belt && beltColor(belt.name), "Belts & crossings"],
    [has("pipe") && COLORS.pipe, "Pipes"],
    [COLORS.inserter, "Inserters"],
    [has("stack-inserter") && COLORS["stack-inserter"], "Stack outputs"],
    [COLORS.pole, "Power"],
  ];
  return (
    <div className="legend">
      {entries.map(
        ([color, label]) =>
          color && (
            <span key={label}>
              <i style={{ background: color }} />
              {label}
            </span>
          ),
      )}
    </div>
  );
}

function Viewport({ layout, transport, expanded, onExpand, expandButton }) {
  const scroll = useRef(null);
  const drag = useRef(null);
  const center = useRef(null);
  const [zoom, setZoom] = useState(1);
  const [{ width, height }, setSize] = useState({ width: 900, height: 480 });
  useLayoutEffect(() => {
    const element = scroll.current;
    if (!globalThis.ResizeObserver) return;
    const observer = new ResizeObserver(([{ contentRect }]) => {
      if (contentRect.width && contentRect.height) setSize(contentRect);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const element = scroll.current;
    if (!center.current) return;
    element.scrollLeft = center.current.x - element.clientWidth / 2;
    element.scrollTop = center.current.y - element.clientHeight / 2;
  }, [zoom]);

  // Keep one point still while zooming: the pointer, or the middle of the view.
  function changeZoom(target, pointer) {
    const element = scroll.current;
    const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, target));
    if (next === zoom) return;
    const ratio = Math.max(1, next) / Math.max(1, zoom);
    const { x, y } = pointer ?? { x: element.clientWidth / 2, y: element.clientHeight / 2 };
    center.current = {
      x: (element.scrollLeft + x) * ratio + element.clientWidth / 2 - x,
      y: (element.scrollTop + y) * ratio + element.clientHeight / 2 - y,
    };
    setZoom(next);
  }
  // Browsers report a trackpad pinch as Ctrl + wheel. A plain wheel still scrolls
  // the page. React's wheel listener is passive, so it could not stop page zoom.
  useEffect(() => {
    const element = scroll.current;
    const onWheel = (event) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const box = element.getBoundingClientRect();
      const step = Math.max(-40, Math.min(40, event.deltaY));
      changeZoom(Math.round(zoom * Math.exp(-step / 120) * 100) / 100, {
        x: event.clientX - box.left,
        y: event.clientY - box.top,
      });
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  });
  function zoomKeys(event) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const target = { "+": zoom + 0.5, "=": zoom + 0.5, "-": zoom - 0.5, 0: 1 }[event.key];
    if (!target && target !== 0) return;
    event.preventDefault();
    changeZoom(target);
  }
  function startPan(event) {
    if (event.button !== 0 || zoom <= 1 || event.pointerType === "touch") return;
    const element = event.currentTarget;
    element.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX + element.scrollLeft, y: event.clientY + element.scrollTop };
  }
  function pan(event) {
    if (!drag.current) return;
    event.currentTarget.scrollLeft = drag.current.x - event.clientX;
    event.currentTarget.scrollTop = drag.current.y - event.clientY;
  }

  return (
    <div className="viewer">
      <section // NOSONAR: focusable scroll region; keys zoom the drawing it contains
        ref={scroll}
        className={`preview-scroll ${zoom > 1 ? "pannable" : ""}`}
        tabIndex={0} // NOSONAR: scrollable region needs keyboard focus to pan in Safari (WCAG 2.1.1)
        aria-label="Blueprint preview, scroll to pan when zoomed"
        onKeyDown={zoomKeys}
        onPointerDown={startPan}
        onPointerMove={pan}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
      >
        <Drawing layout={layout} transport={transport} width={width} height={height} zoom={zoom} />
      </section>
      <div className="preview-toolbar">
        <Legend materials={layout.materials} />
        <div className="zoom-controls">
          <button
            aria-label="Zoom out"
            title="Zoom out"
            disabled={zoom <= MIN_ZOOM}
            onClick={() => changeZoom(zoom - 0.5)}
          >
            <Icon name="minus" size={16} />
          </button>
          <span title="Pinch or Ctrl + scroll over the drawing to zoom">{Math.round(zoom * 100)}%</span>
          <button
            aria-label="Zoom in"
            title="Zoom in"
            disabled={zoom >= MAX_ZOOM}
            onClick={() => changeZoom(zoom + 0.5)}
          >
            <Icon name="plus" size={16} />
          </button>
          <button aria-label="Fit" title="Fit to view" onClick={() => changeZoom(1)}>
            <Icon name="fit" />
          </button>
          <button
            ref={expandButton}
            aria-label={expanded ? "Close expanded layout" : "Expand layout"}
            title={expanded ? "Close expanded layout (Esc)" : "Expand layout"}
            onClick={onExpand}
          >
            <Icon name={expanded ? "collapse" : "expand"} />
          </button>
        </div>
      </div>
    </div>
  );
}

function BlueprintPreview({ layout, transport }) {
  const dialog = useRef(null);
  const expandButton = useRef(null);
  const [expanded, setExpanded] = useState(false);
  const restoreFocus = useRef(false);
  useLayoutEffect(() => {
    if (expanded) {
      dialog.current.showModal();
      restoreFocus.current = true;
    } else if (restoreFocus.current) {
      expandButton.current.focus({ preventScroll: true });
    }
  }, [expanded]);
  return expanded ? (
    <dialog ref={dialog} aria-label="Expanded layout" onClose={() => setExpanded(false)}>
      <Viewport layout={layout} transport={transport} expanded onExpand={() => dialog.current.close()} />
    </dialog>
  ) : (
    <Viewport
      layout={layout}
      transport={transport}
      expandButton={expandButton}
      onExpand={() => setExpanded(true)}
    />
  );
}

export default memo(BlueprintPreview);
