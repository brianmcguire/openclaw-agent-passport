export interface InventoryAgent {
  id: string;
  name: string;
  runtime: string;
  revision?: string;
  model?: string;
  plugins?: string[];
}

export const risks = ["Unrated", "Low", "Moderate", "High", "Critical"] as const;
export const classifications = ["Unclassified", "Public", "Internal", "Confidential", "Restricted"] as const;
export const stages = ["Unassigned", "Pilot", "Production", "Retiring", "Retired"] as const;

export interface PassportFields {
  owner: string;
  technicalOwner: string;
  purpose: string;
  risk: (typeof risks)[number];
  classification: (typeof classifications)[number];
  systems: string;
  approval: string;
  lastReview: string;
  nextReview: string;
  lifecycle: (typeof stages)[number];
}

export const blank: PassportFields = {
  owner: "",
  technicalOwner: "",
  purpose: "",
  risk: "Unrated",
  classification: "Unclassified",
  systems: "",
  approval: "",
  lastReview: "",
  nextReview: "",
  lifecycle: "Unassigned",
};
export interface PassportRecord extends PassportFields {
  version: string;
  updatedAt: string;
}
export interface Agent extends InventoryAgent {
  passport?: PassportRecord;
}
export interface Registry {
  source: "Enterprise" | "Gateway";
  namespace?: string;
  sourceKey: string;
  checkedAt: string;
  agents: Agent[];
}
