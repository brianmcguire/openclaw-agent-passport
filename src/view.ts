import { blank, risks, type Agent, type Registry } from "./types.js";

export type Focus = "all" | "missing" | "risk" | "overdue";
export type Sort = "name" | "owner" | "lifecycle" | "risk" | "nextReview";
export const schedules = ["Overdue", "Due soon", "Scheduled", "Unscheduled"] as const;
export function review(next: string, today: string): (typeof schedules)[number] {
  if (!next) return "Unscheduled";
  if (next < today) return "Overdue";
  return Date.parse(next) - Date.parse(today) <= 30 * 86400000 ? "Due soon" : "Scheduled";
}

export function includes(row: Agent, focus: Focus, today: string): boolean {
  const p = row.passport ?? blank;
  switch (focus) {
    case "missing":
      return !p.owner;
    case "risk":
      return p.risk === "High" || p.risk === "Critical";
    case "overdue":
      return review(p.nextReview, today) === "Overdue";
    case "all":
      return true;
  }
}

export interface Filters {
  focus: Focus;
  query: string;
  risk: string;
  lifecycle: string;
  schedule: string;
  sort: Sort;
  descending: boolean;
}

const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });

export function selectRows(agents: Agent[], f: Filters, today: string): Agent[] {
  const q = f.query.trim().toLowerCase();
  return agents
    .filter((row) => {
      const p = row.passport ?? blank;
      return (
        includes(row, f.focus, today) &&
        (!f.risk || p.risk === f.risk) &&
        (!f.lifecycle || p.lifecycle === f.lifecycle) &&
        (!f.schedule || review(p.nextReview, today) === f.schedule) &&
        (!q ||
          [
            row.id,
            row.name,
            p.owner,
            p.technicalOwner,
            p.systems,
            p.purpose,
            p.classification,
            row.model,
            ...(row.plugins ?? []),
          ].some((v) => v?.toLowerCase().includes(q)))
      );
    })
    .sort((a, b) => {
      const key = f.sort;
      const x = a.passport ?? blank,
        y = b.passport ?? blank;
      const order =
        key === "risk"
          ? risks.indexOf(x.risk) - risks.indexOf(y.risk)
          : key === "name"
            ? collator.compare(a.name, b.name)
            : collator.compare(x[key], y[key]);
      return (
        (f.descending ? -order : order) || collator.compare(a.name, b.name) || collator.compare(a.id, b.id)
      );
    });
}

function quote(value = "") {
  // Guard against spreadsheet formulas even after leading whitespace is removed.
  const safe = /^[\s\uFEFF]*[=+@\-\t\r\n＝＋＠－]/u.test(value) ? "'" + value : value;
  return '"' + safe.replaceAll('"', '""') + '"';
}
export function csv(registry: Registry, rows: Agent[]): string {
  const header = [
    "Source",
    "Namespace",
    "Checked UTC",
    "Agent ID",
    "Agent",
    "Source state",
    "Selected revision",
    "Configured model",
    "Selected plugins",
    "Business owner",
    "Technical owner",
    "Purpose",
    "Lifecycle",
    "Risk",
    "Data classification",
    "Connected systems",
    "Human approvals",
    "Last review",
    "Next review",
    "Review status",
    "Passport updated UTC",
  ];
  const lines = rows.map((row) => {
    const p = row.passport ?? blank;
    return [
      registry.source,
      registry.namespace,
      registry.checkedAt,
      row.id,
      row.name,
      row.runtime,
      row.revision,
      row.model,
      row.plugins?.join(", "),
      p.owner,
      p.technicalOwner,
      p.purpose,
      p.lifecycle,
      p.risk,
      p.classification,
      p.systems,
      p.approval,
      p.lastReview,
      p.nextReview,
      review(p.nextReview, registry.checkedAt.slice(0, 10)),
      row.passport?.updatedAt,
    ];
  });
  return [header, ...lines].map((line) => line.map(quote).join(",")).join("\r\n") + "\r\n";
}
