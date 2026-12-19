import { risks, type Agent, type PassportFields } from "./types.js";

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", ...children: (Node | string)[]) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  n.append(...children);
  return n;
}

const paths = {
  passport:
    "M6 2.5h12a2 2 0 0 1 2 2v15a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2ZM9 17.5h6M16.5 10a4.5 4.5 0 1 1-9 0 4.5 4.5 0 1 1 9 0Zm-9 0h9M12 5.5q-3.5 4.5 0 9 3.5-4.5 0-9Z",
  team: "M16 20v-1a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v1M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm4-3q6 3.5 0 7m1 3q4 1 4 6",
  missing: "M16 21a6 6 0 0 0-6-6H8a6 6 0 0 0-6 6M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0Zm6 0v5m0 4v.2",
  shield: "M12 2 3.5 5.5V11Q4 18 12 22q8-4 8.5-11V5.5L12 2Zm0 5v5m0 3v.2",
  calendar: "M8 2v4m8-4v4M3 10h18M5 4h14q2 0 2 2v13q0 2-2 2H5q-2 0-2-2V6q0-2 2-2Zm3 10h3m-3 3h6",
  refresh: "M20 10a8 8 0 1 0-.5 6M20 4v6h-6",
  download: "M12 3v12m-5-5 5 5 5-5M4 15v4q0 2 2 2h12q2 0 2-2v-4",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6",
  right: "m9 6 6 6-6 6",
  left: "m15 6-6 6 6 6",
  close: "M6 6l12 12M6 18 18 6",
  edit: "m3 21 5-1L21 7l-4-4L4 16zM14 6l4 4",
  up: "M12 20V4m-6 6 6-6 6 6",
  down: "M12 4v16m-6-6 6 6 6-6",
  check: "m4 12 5 5L20 6",
  folder: "M3 18V6q0-2 2-2h5l3 3h6q2 0 2 2v9q0 2-2 2H5q-2 0-2-2Z",
};
export type Icon = keyof typeof paths;
export function icon(name: Icon, size = 17) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", paths[name]);
  for (const [key, val] of Object.entries({
    viewBox: "0 0 24 24",
    width: String(size),
    height: String(size),
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "1.7",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
  }))
    svg.setAttribute(key, val);
  svg.append(path);
  return svg;
}
export function button(label: string, glyph?: Icon, cls = "", hideLabel = false) {
  const btn = el("button", "ap-btn " + cls);
  btn.type = "button";
  if (glyph) btn.append(icon(glyph));
  if (hideLabel) {
    btn.setAttribute("aria-label", label);
    btn.title = label;
  } else btn.append(label);
  return btn;
}
export function select(label: string, items: readonly string[], first?: string) {
  const field = el("select");
  field.setAttribute("aria-label", label);
  if (first) field.append(new Option(first, ""));
  for (const item of items) field.append(new Option(item, item));
  return field;
}
export function monogram(agent: Agent) {
  const words = agent.name.split(/[\s_-]+/u).filter(Boolean);
  const initials = words
    .slice(0, 2)
    .map((w) => Array.from(w)[0])
    .join("")
    .toUpperCase();
  const tone = Array.from(agent.id).reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 6, 0);
  const node = el("span", "ap-initial t" + tone, initials || "A");
  node.setAttribute("aria-hidden", "true");
  return node;
}
export function rating(name: PassportFields["risk"]) {
  const level = risks.indexOf(name);
  const bars = el("span", "ap-bars");
  bars.setAttribute("aria-hidden", "true");
  for (let i = 0; i < 4; i++) bars.append(el("i", i < level ? "fill" : ""));
  return el("span", "ap-risk r" + level, bars, name);
}
export function date(value: string) {
  return value
    ? new Intl.DateTimeFormat("en-US", {
        year: "numeric",
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      }).format(new Date(value))
    : "Unscheduled";
}
