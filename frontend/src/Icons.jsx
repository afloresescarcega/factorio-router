import React from "react";
import { MACHINES } from "./recipeCatalog.js";

const paths = {
  target:
    "M12 2v4m0 12v4M2 12h4m12 0h4M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
  settings: "M3 6h4m4 0h10M3 18h4m4 0h10M3 12h10m4 0h4M7 4h4v4H7zM7 16h4v4H7zM13 10h4v4h-4z",
  supply: "M12 2v11m-5-5 5 5 5-5M7 6H5L2 16v5h20v-5L19 6h-2M2 16h6l1 2h6l1-2h6",
  reset: "M3 4v6h6M3 10a9 9 0 1 1 1.8 8",
  plus: "M5 12h14M12 5v14",
  minus: "M5 12h14",
  close: "m6 6 12 12M6 18 18 6",
  copy: "M9 9h12v13H9zM5 16H3V2h12v3",
  download: "M12 2v13m-5-5 5 5 5-5M3 15v6h18v-6",
  upload: "M12 16V2m-5 5 5-5 5 5M3 15v6h18v-6",
  layout: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  materials: "M4 5h1m4 0h12M4 12h1m4 0h12M4 19h1m4 0h12",
  export: "m7 6-5 6 5 6m10-12 5 6-5 6m-3-15-4 18",
  expand: "M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6",
  collapse: "M9 3v6H3m18 0h-6V3m0 18v-6h6M3 15h6v6",
  fit: "M3 7V3h4m10 0h4v4m0 10v4h-4M7 21H3v-4M8 8h8v8H8z",
  size: "M3 4h18v16H3zM7 4v4m5-4v3m5-3v4M3 12h4m-4 4h3",
  machine: "M3 21V3h4l1 10 6-4v4l7-4v12ZM7 17h1m4 0h1m4 0h1",
  steps: "M2 3h6v6H2zM16 15h6v6h-6zM8 6h11v5M16 18H5v-5",
  entities: "m12 2 9 5v10l-9 5-9-5V7zm0 20V12m-9-5 9 5 9-5",
  inputs: "m12 2 10 5-10 5L2 7zM2 12l10 5 10-5M2 17l10 5 10-5",
  production: "M6 21a4 4 0 1 1 0-8h12a4 4 0 1 1 0 8H6zm0-4h.1m5.9 0h.1m5.9 0h.1M4 3h6v6H4zm10 0h6v6h-6z",
  planet: "M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M4.5 12C-4 19 2 22 13 15S25 4 18 6",
  external: "M3 12h15m-5-5 5 5-5 5m8-14v18",
  chevron: "m5 9 7 7 7-7",
};

export function Icon({ name, size = 18 }) {
  return (
    <svg
      className="icon"
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="square"
      strokeLinejoin="miter"
    >
      <path d={paths[name]} />
    </svg>
  );
}

// All inventory artwork uses a 40-unit square. The layout reuses the same
// symbols for its recipe overlays and input/output markers.
const colors = {
  "electronic-circuit": "#67bd50",
  "advanced-circuit": "#d25746",
  "processing-unit": "#478de0",
  "automation-science-pack": "#f0473a",
  "logistic-science-pack": "#7dd446",
  "military-science-pack": "#88939e",
  "chemical-science-pack": "#389cff",
  "production-science-pack": "#cd61dc",
  "utility-science-pack": "#f4ce3b",
  "iron-plate": "#becbd3",
  "copper-plate": "#ef8a51",
  "steel-plate": "#a7a298",
  "stone-brick": "#c2a888",
  "plastic-bar": "#e6e7db",
  "copper-cable": "#fd944d",
  "iron-ore": "#91b2c7",
  "copper-ore": "#e6804f",
  coal: "#56565c",
  stone: "#a3997a",
  sulfur: "#f3d54c",
  "petroleum-gas": "#bb8bac",
  water: "#59baff",
  "sulfuric-acid": "#ffe851",
  lubricant: "#9ada36",
  "assembling-machine-1": "#979896",
  "assembling-machine-2": "#5798c2",
  "assembling-machine-3": "#a1bd52",
  "chemical-plant": "#df7f53",
  "electric-furnace": "#c7a081",
  "electromagnetic-plant": "#edaf43",
  "fast-inserter": "#68b6f4",
  "long-handed-inserter": "#eb6153",
  "stack-inserter": "#d3e6ca",
};

export function beltColor(name) {
  if (name.startsWith("turbo-")) return "#70d477";
  if (name.startsWith("express-")) return "#63b6f1";
  if (name.startsWith("fast-")) return "#f56756";
  return "#ffbf42";
}

function itemSymbol(name) {
  if (/circuit|processing-unit|module/.test(name)) return "circuit";
  if (/plate|plastic-bar|brick/.test(name)) return "plate";
  if (/ore$|^coal$|^stone$|^sulfur$/.test(name)) return "ore";
  if (Object.hasOwn(MACHINES, name)) return "machine";
  if (name.endsWith("science-pack")) return "flask";
  if (name.includes("inserter")) return "inserter";
  if (/belt|splitter/.test(name)) return "belt";
  if (/pole|substation/.test(name)) return "pole";
  if (/^pipe|^iron-stick$/.test(name)) return "pipe";
  if (/^water$|^lubricant$|^petroleum-gas$|^sulfuric-acid$/.test(name)) return "fluid";
  if (name === "copper-cable") return "cable";
  if (name.includes("gear") || name.includes("engine")) return "gear";
  return "crate";
}

export function ItemGlyph({ name, ...props }) {
  const symbol = itemSymbol(name);
  const color = symbol === "belt" ? beltColor(name) : colors[name] || "#e4ae50";
  return <use href={`#item-${symbol}`} color={color} {...props} />;
}

export function ItemIcon({ name, size = 30 }) {
  return (
    <svg className="item-icon" aria-hidden="true" width={size} height={size} viewBox="0 0 40 40">
      <ItemGlyph name={name} width="40" height="40" />
    </svg>
  );
}

export function InventorySymbols() {
  return (
    <svg aria-hidden="true" width="0" height="0" className="symbols">
      <defs>
        <linearGradient id="glint" x2=".25" y2="1">
          <stop stopColor="#fff" stopOpacity=".5" />
          <stop offset=".4" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#170f09" stopOpacity=".43" />
        </linearGradient>
        <linearGradient id="steel" x2=".3" y2="1">
          <stop stopColor="#e6edf0" />
          <stop offset=".45" stopColor="#838c94" />
          <stop offset=".53" stopColor="#555b63" />
          <stop offset="1" stopColor="#2e3439" />
        </linearGradient>
        <symbol id="item-circuit" viewBox="0 0 40 40">
          <g transform="rotate(-14 20 20) skewX(-5) translate(2)">
            <path d="M2 8h36v26H2z" fill="#142419" stroke="#0b120c" strokeWidth="2" />
            <path d="M2 6h36v25H2z" fill="currentColor" stroke="#163522" strokeWidth="1.5" />
            <path d="M2 6h36v25H2z" fill="url(#glint)" />
            <path d="M3 29V7h34" fill="none" stroke="#fff" strokeOpacity=".52" />
            <path
              d="M6 11h5l6 6h15m-25 5 4-4h9l7 7h5M21 9v5m-7 10v4m12-7h9m-6-7v-4"
              stroke="#c9ffb8"
              strokeWidth="1.3"
              fill="none"
            />
            <path d="M7 29h22M12 14h14m-14 8h14" stroke="#ffdb75" strokeWidth="3" strokeDasharray="2.2 1.6" />
            <path d="M12 13h14v10H12zM29 9h6v6h-6zM5 18h5v7H5z" fill="#202523" stroke="#111710" />
            <path d="M13 22v-8h12m5 0v-4h4" stroke="#777c70" fill="none" strokeWidth="1.5" />
            <path d="M5 10h3m23 16h3" stroke="#ffe495" strokeWidth="3" />
          </g>
        </symbol>
        <symbol id="item-plate" viewBox="0 0 40 40">
          {[6, 0].map((y) => (
            <g key={y} transform={`translate(0 ${y})`}>
              <path
                d="M2 17 16 5l22 6v5L24 29 2 23Z"
                fill="currentColor"
                stroke="#211b16"
                strokeWidth="1.5"
              />
              <path d="M2 17 24 23 38 11v5L24 29 2 23Z" opacity=".48" />
              <path d="M2 17 16 5l22 6-14 12Z" fill="url(#glint)" stroke="#fff" strokeOpacity=".48" />
              <path d="m6 17 12-10m4 14 12-10" stroke="#fff" opacity=".25" strokeWidth="2" />
            </g>
          ))}
        </symbol>
        <symbol id="item-cable" viewBox="0 0 40 40">
          <g fill="none" strokeWidth="4" transform="rotate(-20 20 20)">
            {[26, 22, 18, 14].map((y) => (
              <g key={y}>
                <ellipse cx="20" cy={y} rx="14" ry="8" stroke="#522816" strokeWidth="6" />
                <ellipse cx="20" cy={y} rx="14" ry="8" stroke="currentColor" />
                <path d={`M7 ${y - 2}q7 -8 19 -5M10 ${y + 5}l4 1`} stroke="#ffd7a0" strokeWidth="1.7" />
              </g>
            ))}
          </g>
        </symbol>
        <symbol id="item-gear" viewBox="0 0 40 40">
          <path
            d="M16 2h8l1 5 3 1 5-2 4 6-3 4 1 3 4 2-2 8-5-1-3 4-1 5h-7l-3-4-4-1-4 3-5-6 3-5-1-3-6-2 1-7 6-1 3-3-1-4z"
            fill="url(#steel)"
            stroke="#222"
            strokeWidth="2"
          />
          <circle cx="20" cy="20" r="8" fill="#212326" stroke="#c1c6c8" strokeWidth="2" />
        </symbol>
        <symbol id="item-machine" viewBox="0 0 40 40">
          <path d="M2 2h36v36H2z" fill="url(#steel)" stroke="#1a1919" strokeWidth="2" />
          <path d="M5 5h30v30H5z" fill="currentColor" stroke="#202225" strokeWidth="2" />
          <path d="M5 5h30v30H5z" fill="url(#glint)" />
          <path d="M4 9h6V4m26 5h-6V4M4 30h6v6m26-6h-6v6" stroke="#252a2d" strokeWidth="3" fill="none" />
          <circle cx="20" cy="20" r="12" fill="#252727" stroke="#9fa7ac" strokeWidth="1.5" />
          <use href="#item-gear" x="9" y="9" width="22" height="22" />
          <path d="M13 4h8m-8 32h8" stroke="#ffcb58" strokeWidth="2" />
        </symbol>
        <symbol id="item-belt" viewBox="0 0 40 40">
          <g transform="rotate(35 20 20)">
            <path d="M7 4h26v32H7z" fill="url(#steel)" stroke="#17191b" strokeWidth="2" />
            <path d="M10 4h20v32H10z" fill="#343435" />
            <path d="M10 6h20M10 13h20M10 20h20M10 27h20M10 34h20" stroke="#171817" strokeWidth="2" />
            <path d="m12 15 8-5 8 5m-16 11 8-5 8 5" stroke="currentColor" strokeWidth="5" fill="none" />
            <path d="M7 7v26m26 0V7" stroke="#beada1" strokeWidth="2" strokeDasharray="5 3" />
          </g>
        </symbol>
        <symbol id="item-flask" viewBox="0 0 40 40">
          <path
            d="M14 3h12v4h-2v9l12 17-2 3H6l-2-3 12-17V7h-2z"
            fill="#819398"
            stroke="#e6ebe8"
            strokeWidth="2"
          />
          <path d="M14 21h12l8 13H6z" fill="currentColor" />
          <path d="M18 7v10l-9 15" stroke="#fff" strokeWidth="2.5" fill="none" opacity=".7" />
        </symbol>
        <symbol id="item-fluid" viewBox="0 0 40 40">
          <path
            d="M20 2Q7 18 7 25a13 13 0 0 0 26 0Q33 18 20 2"
            fill="currentColor"
            stroke="#242628"
            strokeWidth="2"
          />
          <path d="M18 14q-10 12-2 17" stroke="#fff" opacity=".7" strokeWidth="3" fill="none" />
        </symbol>
        <symbol id="item-ore" viewBox="0 0 40 40">
          <path
            d="m2 27 5-14 8-1 8-8 10 6 5 18-13 8-18-2Z"
            fill="currentColor"
            stroke="#181515"
            strokeWidth="2"
          />
          <path d="m4 26 8-4 6 5 5-12 9 5 2-6 4 14-13 8-18-2Z" opacity=".4" />
          <path d="m7 13 8-1-4 7zm9-1 7-8 9 6-9 3zm4 16 4-10 4 3Z" fill="#fff" opacity=".45" />
        </symbol>
        <symbol id="item-pole" viewBox="0 0 40 40">
          <path d="M11 37 18 4h4l7 33-16-14 12-8M29 37 13 23" stroke="#b3bfc7" strokeWidth="3" fill="none" />
          <path d="M4 8h32M8 15h24" stroke="#d29254" strokeWidth="4" />
        </symbol>
        <symbol id="item-inserter" viewBox="0 0 40 40">
          <path d="M5 30h26v7H5z" fill="url(#steel)" />
          <path d="m16 31-6-18 17-6" stroke="#131619" strokeWidth="10" fill="none" />
          <path d="m16 31-6-18 17-6" stroke="currentColor" strokeWidth="6" fill="none" />
          <circle cx="10" cy="13" r="5" fill="url(#steel)" />
          <path d="m36 6-7-1-2 8 7 5" stroke="#c7cdd0" strokeWidth="3" fill="none" />
        </symbol>
        <symbol id="item-pipe" viewBox="0 0 40 40">
          <path d="m3 23 22-20 12 13-22 20Z" fill="url(#steel)" stroke="#27282a" strokeWidth="2" />
          <ellipse
            cx="10"
            cy="29"
            rx="7"
            ry="9"
            transform="rotate(-45 10 29)"
            fill="#161717"
            stroke="#a8b3b9"
            strokeWidth="3"
          />
        </symbol>
        <symbol id="item-crate" viewBox="0 0 40 40">
          <path d="M4 6h32v29H4z" fill="url(#steel)" stroke="#161719" strokeWidth="2" />
          <path d="M9 7v27m22 0V7M4 14h32" stroke="#484340" strokeWidth="3" />
          <path d="M16 13h8v6h-8z" fill="currentColor" />
        </symbol>
      </defs>
    </svg>
  );
}
