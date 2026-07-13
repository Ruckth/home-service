import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import schema from "./schema";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

declare global {
  interface ImportMeta {
    glob(pattern: string): Record<string, () => Promise<unknown>>;
  }
}
const modules = import.meta.glob("./**/*.*s");

async function insertPlace(
  t: ReturnType<typeof convexTest>,
  over: Partial<Record<string, unknown>> = {}
): Promise<Id<"places">> {
  return t.run(async (ctx) =>
    ctx.db.insert("places", {
      name: "Cool Aircon Co",
      slug: "cool-aircon-co",
      tagline: "",
      description: "",
      city: "Bangkok",
      area: "Central",
      coverImageUrl: "https://example.com/cover.jpg",
      galleryImageUrls: [],
      isActive: true,
      createdAt: Date.now(),
      ...over,
    })
  );
}

async function insertItem(
  t: ReturnType<typeof convexTest>,
  placeId: Id<"places">,
  over: Partial<Record<string, unknown>> = {}
): Promise<Id<"items">> {
  return t.run(async (ctx) =>
    ctx.db.insert("items", {
      placeId,
      title: "AC Cleaning",
      description: "",
      category: "aircon",
      priceLabel: "THB 500",
      imageUrl: "https://example.com/item.jpg",
      isActive: true,
      createdAt: Date.now(),
      ...over,
    })
  );
}

describe("public catalog: active filtering (items place+active index)", () => {
  test("listPlaces returns only active places, each with only its own active items", async () => {
    const t = convexTest(schema, modules);
    const activePlace = await insertPlace(t, { slug: "active-place" });
    const inactivePlace = await insertPlace(t, {
      slug: "inactive-place",
      name: "Inactive Place",
      isActive: false,
    });

    await insertItem(t, activePlace, { title: "Active Item" });
    const inactiveItemId = await insertItem(t, activePlace, {
      title: "Inactive Item",
      isActive: false,
    });
    await insertItem(t, inactivePlace, { title: "Item at an inactive place" });

    const places = await t.query(api.marketplace.listPlaces, {});

    expect(places.map((p) => p.slug)).toEqual(["active-place"]);
    const [place] = places;
    expect(place.items.map((i) => i.title)).toEqual(["Active Item"]);
    expect(place.items.some((i) => i._id === inactiveItemId)).toBe(false);
  });

  test("getPlaceBySlug filters inactive items and hides inactive/missing places", async () => {
    const t = convexTest(schema, modules);
    const placeId = await insertPlace(t, { slug: "detail-place" });
    await insertItem(t, placeId, { title: "Visible" });
    await insertItem(t, placeId, { title: "Hidden", isActive: false });

    const visible = await t.query(api.marketplace.getPlaceBySlug, {
      slug: "detail-place",
    });
    expect(visible?.items.map((i) => i.title)).toEqual(["Visible"]);

    await insertPlace(t, { slug: "inactive-detail", isActive: false });
    const inactiveResult = await t.query(api.marketplace.getPlaceBySlug, {
      slug: "inactive-detail",
    });
    expect(inactiveResult).toBeNull();

    const missing = await t.query(api.marketplace.getPlaceBySlug, {
      slug: "does-not-exist",
    });
    expect(missing).toBeNull();
  });
});

describe("public catalog: bounded reads", () => {
  // Mirrors marketplace.ts's MAX_ACTIVE_ITEMS_PER_PLACE. A public catalog read
  // must never perform an unbounded scan, so both listPlaces and
  // getPlaceBySlug cap the active items returned for a single place.
  const MAX_ACTIVE_ITEMS_PER_PLACE = 50;

  test("a place's active item list is capped even when it has more active items than the bound", async () => {
    const t = convexTest(schema, modules);
    const placeId = await insertPlace(t, { slug: "big-catalog" });
    const overflow = MAX_ACTIVE_ITEMS_PER_PLACE + 5;
    await t.run(async (ctx) => {
      for (let i = 0; i < overflow; i++) {
        await ctx.db.insert("items", {
          placeId,
          title: `Item ${i}`,
          description: "",
          category: "aircon",
          priceLabel: "THB 500",
          imageUrl: "https://example.com/item.jpg",
          isActive: true,
          createdAt: Date.now(),
        });
      }
    });

    const places = await t.query(api.marketplace.listPlaces, {});
    expect(places[0]?.items.length).toBe(MAX_ACTIVE_ITEMS_PER_PLACE);

    const detail = await t.query(api.marketplace.getPlaceBySlug, {
      slug: "big-catalog",
    });
    expect(detail?.items.length).toBe(MAX_ACTIVE_ITEMS_PER_PLACE);
  });
});

describe("merchant place settings", () => {
  const merchantPost = {
    placeName: "Mapped Service Co",
    tagline: "Clear local service",
    placeDescription: "A merchant with a public map link.",
    city: "Bangkok",
    area: "Phrom Phong",
    galleryImageUrls: [],
    itemTitle: "Service visit",
    itemDescription: "A fixed-price local visit.",
    category: "Home service",
    priceLabel: "From THB 900",
  };

  test("persists a valid map URL and rejects non-http map links", async () => {
    const t = convexTest(schema, modules);
    const previousFlag = process.env.ALLOW_UNAUTHENTICATED_OPS;
    process.env.ALLOW_UNAUTHENTICATED_OPS = "1";

    try {
      const result = await t.mutation(api.marketplace.createMerchantPost, {
        ...merchantPost,
        mapUrl: "https://maps.google.com/?q=Phrom+Phong",
      });
      const place = await t.query(api.marketplace.getPlaceBySlug, {
        slug: result.slug,
      });
      expect(place?.mapUrl).toBe("https://maps.google.com/?q=Phrom+Phong");

      await expect(
        t.mutation(api.marketplace.createMerchantPost, {
          ...merchantPost,
          placeName: "Invalid map merchant",
          mapUrl: "javascript:alert(1)",
        })
      ).rejects.toThrow("Map link must be a valid http(s) URL.");
    } finally {
      if (previousFlag === undefined) {
        delete process.env.ALLOW_UNAUTHENTICATED_OPS;
      } else {
        process.env.ALLOW_UNAUTHENTICATED_OPS = previousFlag;
      }
    }
  });
});

describe("legacy operations: fail-closed guard", () => {
  test("direct dashboard access is rejected unless demo operations are explicitly enabled", async () => {
    const t = convexTest(schema, modules);
    await expect(t.query(api.marketplace.getOpsDashboard, {})).rejects.toThrow(
      "Unauthenticated operations are disabled"
    );
  });

  test("demo seed endpoints use the same direct-call guard", async () => {
    const t = convexTest(schema, modules);
    await expect(t.query(api.seed.getSeedInfo, {})).rejects.toThrow(
      "Unauthenticated operations are disabled"
    );
    await expect(t.mutation(api.seed.seedDemoWorkflow, {})).rejects.toThrow(
      "Unauthenticated operations are disabled"
    );
  });
});
