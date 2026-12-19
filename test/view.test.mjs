import test from "node:test";
import assert from "node:assert/strict";
import { blank } from "../dist/types.js";
import { csv, includes, review, selectRows } from "../dist/view.js";

const today = "2026-12-19";
const agents = [
  {
    id: "one",
    name: "Payables",
    runtime: "Configured",
    passport: {
      ...blank,
      owner: "Finance",
      lifecycle: "Production",
      technicalOwner: "Apps",
      risk: "High",
      nextReview: "2026-12-17",
      systems: "SAP",
    },
  },
  { id: "two", name: "Intake", runtime: "Configured" },
  {
    id: "three",
    name: "Compliance",
    runtime: "Configured",
    passport: { ...blank, owner: "Security", lifecycle: "Pilot", risk: "Critical", nextReview: today },
  },
];
const filters = {
  focus: "all",
  query: "",
  risk: "",
  lifecycle: "",
  schedule: "",
  sort: "name",
  descending: false,
};

test("UTC boundaries include today and the thirtieth day, with an explicit unscheduled category", () => {
  assert.equal(review("", today), "Unscheduled");
  assert.equal(review("2026-12-18", today), "Overdue");
  assert.equal(review(today, today), "Due soon");
  assert.equal(review("2027-01-18", today), "Due soon");
  assert.equal(review("2027-01-19", today), "Scheduled");
});

test("attention counts, filtering, partial passports and risk order", () => {
  const result = (patch) => selectRows(agents, { ...filters, ...patch }, today).map((a) => a.id);
  assert.deepEqual(result({ focus: "missing", schedule: "Unscheduled" }), ["two"]);
  assert.deepEqual(result({ focus: "risk", sort: "risk", descending: true }), ["three", "one"]);
  assert.deepEqual(result({ focus: "overdue", query: " sap ", lifecycle: "Production" }), ["one"]);
  assert.deepEqual(result({ query: "APPS", risk: "High" }), ["one"]);
  assert.deepEqual(result({ risk: "Unrated", lifecycle: "Unassigned" }), ["two"]);
  assert.deepEqual(result({ focus: "missing", risk: "High" }), []);
  assert.equal(includes(agents[1], "overdue", today), false);
  assert.equal(agents[0].id, "one");
});

test("CSV exports supplied rows only, quotes cells, and neutralizes formula prefixes", () => {
  const row = {
    ...agents[0],
    name: "=1+1",
    passport: {
      ...agents[0].passport,
      owner: "  @Finance",
      purpose: 'A, "B"',
      systems: "-1",
      approval: "+9",
    },
  };
  const out = csv({ source: "Gateway", checkedAt: today + "T00:00:00.000Z", agents }, [row]);
  assert.match(out, /"'=1\+1"/);
  assert.match(out, /"'  @Finance"/);
  assert.match(out, /"'-1","'\+9"/);
  assert.match(out, /"A, ""B"""/);
  assert.doesNotMatch(out, /Intake|Compliance/);
  assert.equal(out.split("\r\n").length, 3);
});
