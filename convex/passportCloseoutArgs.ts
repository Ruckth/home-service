import { v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";

// Leaf module: the closeout argument contract shared by every completion path
// (fieldService.completeJob, marketplace.updateJobStatus, office enrichment).
// Kept import-free (besides generated types) so those modules can all evaluate
// the validator at definition time without a circular-import TDZ.

const assetCategoryArg = v.union(
  v.literal("hvac_ac_unit"),
  v.literal("plumbing_fixture"),
  v.literal("plumbing_system")
);

const assetDetailsArg = v.union(
  v.object({
    kind: v.literal("hvac_ac_unit"),
    unitType: v.optional(v.string()),
    capacityBtu: v.optional(v.number()),
    refrigerant: v.optional(v.string()),
  }),
  v.object({
    kind: v.literal("plumbing_fixture"),
    fixtureType: v.optional(v.string()),
    material: v.optional(v.string()),
  }),
  v.object({
    kind: v.literal("plumbing_system"),
    systemType: v.optional(v.string()),
    material: v.optional(v.string()),
  })
);

// The contract requires the next-care decision to be explicit at closeout:
// default cadence, a custom date, or no follow-up. Nothing is created silently.
const nextCareArg = v.union(
  v.object({ choice: v.literal("default") }),
  v.object({ choice: v.literal("custom_date"), dueAt: v.number() }),
  v.object({ choice: v.literal("no_follow_up") })
);

export const assetCloseoutArg = v.object({
  // Exactly one of assetId (existing) or newAsset (minimal capture) is set.
  assetId: v.optional(v.id("serviceAssets")),
  newAsset: v.optional(
    v.object({
      propertyId: v.optional(v.id("customerProperties")),
      category: assetCategoryArg,
      displayName: v.string(),
      location: v.string(),
      details: v.optional(assetDetailsArg),
    })
  ),
  serviceType: v.string(),
  diagnosis: v.optional(v.string()),
  workPerformed: v.optional(v.string()),
  materials: v.optional(v.array(v.string())),
  recommendation: v.optional(v.string()),
  warrantyEndsAt: v.optional(v.number()),
  nextCare: nextCareArg,
});

export type AssetCloseoutInput = {
  assetId?: Id<"serviceAssets">;
  newAsset?: {
    propertyId?: Id<"customerProperties">;
    category: Doc<"serviceAssets">["category"];
    displayName: string;
    location: string;
    details?: Doc<"serviceAssets">["details"];
  };
  serviceType: string;
  diagnosis?: string;
  workPerformed?: string;
  materials?: string[];
  recommendation?: string;
  warrantyEndsAt?: number;
  nextCare:
    | { choice: "default" }
    | { choice: "custom_date"; dueAt: number }
    | { choice: "no_follow_up" };
};

export type CloseoutResult = {
  recorded: number;
  deduped: number;
  carePlansDrafted: number;
  skippedReason: "feature_disabled" | "no_contact" | null;
};
