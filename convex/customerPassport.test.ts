import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";

import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";

declare global {
  interface ImportMeta {
    glob(pattern: string): Record<string, () => Promise<unknown>>;
  }
}

const modules = import.meta.glob("./**/*.*s");

async function insertPlace(
  t: ReturnType<typeof convexTest>,
  slug: string
): Promise<Id<"places">> {
  return t.run((ctx) =>
    ctx.db.insert("places", {
      name: slug,
      slug,
      tagline: "",
      description: "",
      city: "Bangkok",
      area: "Central",
      coverImageUrl: "https://example.com/cover.jpg",
      galleryImageUrls: [],
      isActive: true,
      createdAt: 1,
    })
  );
}

async function configureOwner(
  t: ReturnType<typeof convexTest>,
  placeId: Id<"places">,
  subject: string
) {
  const owner = t.withIdentity({
    subject,
    name: subject,
    email: `${subject}@example.com`,
  });
  await owner.mutation(api.workspace.bootstrapWorkspaceOwner, { placeId });
  await owner.mutation(
    api.customerCarePassport.updateCustomerCarePassportSettings,
    { placeId, enabled: true, treatmentAllocationPercent: 50 }
  );
  return owner;
}

const property = {
  label: "Home",
  confirmedAddress: "99 Sukhumvit Road, Bangkok",
  area: "Sukhumvit",
  propertyType: "condo" as const,
  accessNotes: "Call reception",
};

async function createCustomer(
  owner: Awaited<ReturnType<typeof configureOwner>>,
  placeId: Id<"places">,
  suffix: string
) {
  return owner.mutation(api.customerPassport.createPassportCustomer, {
    placeId,
    name: `Customer ${suffix}`,
    phone: `081-234-${suffix.padStart(4, "0")}`,
    primaryChannel: "phone",
    property,
  });
}

describe("Customer Passport permissions and matching", () => {
  test("existing intake reuses normalized contacts only inside one merchant", async () => {
    const t = convexTest(schema, modules);
    const placeA = await insertPlace(t, "intake-normalized-a");
    const placeB = await insertPlace(t, "intake-normalized-b");
    const createLead = (placeId: Id<"places">, phone: string, name: string) =>
      t.mutation(api.marketplace.createLead, {
        placeId,
        customerName: name,
        customerContact: phone,
        contactChannel: "phone",
        problem: "AC service",
      });

    const firstLeadId = await createLead(placeA, "081-777-0100", "First");
    const repeatLeadId = await createLead(placeA, "+66 81 777 0100", "Repeat");
    const otherMerchantLeadId = await createLead(
      placeB,
      "0817770100",
      "Other merchant"
    );
    const contacts = await t.run(async (ctx) => {
      const first = await ctx.db.get(firstLeadId);
      const repeat = await ctx.db.get(repeatLeadId);
      const other = await ctx.db.get(otherMerchantLeadId);
      return {
        first: first?.contactId,
        repeat: repeat?.contactId,
        other: other?.contactId,
      };
    });
    expect(contacts.repeat).toBe(contacts.first);
    expect(contacts.other).not.toBe(contacts.first);
  });

  test("fails closed and permits office roles but never technicians", async () => {
    const t = convexTest(schema, modules);
    const placeId = await insertPlace(t, "passport-permissions");
    const owner = t.withIdentity({
      subject: "owner-permissions",
      email: "owner-permissions@example.com",
    });
    await owner.mutation(api.workspace.bootstrapWorkspaceOwner, { placeId });
    await expect(
      owner.mutation(api.customerPassport.createPassportCustomer, {
        placeId,
        name: "Disabled Customer",
        phone: "0812340000",
        property,
      })
    ).rejects.toThrow("not enabled");

    await owner.mutation(
      api.customerCarePassport.updateCustomerCarePassportSettings,
      { placeId, enabled: true, treatmentAllocationPercent: 50 }
    );
    const created = await createCustomer(owner, placeId, "1");

    await owner.mutation(api.workspace.inviteMember, {
      placeId,
      email: "dispatcher-passport@example.com",
      role: "dispatcher",
    });
    await owner.mutation(api.workspace.inviteMember, {
      placeId,
      email: "tech-passport@example.com",
      role: "technician",
    });
    const dispatcher = t.withIdentity({
      subject: "dispatcher-passport",
      email: "dispatcher-passport@example.com",
    });
    const technician = t.withIdentity({
      subject: "tech-passport",
      email: "tech-passport@example.com",
    });
    await dispatcher.mutation(api.workspace.ensureUser, {});
    await technician.mutation(api.workspace.ensureUser, {});

    expect(
      await dispatcher.query(api.customerPassport.getCustomerPassport, {
        placeId,
        contactId: created.contactId,
      })
    ).toMatchObject({ contact: { name: "Customer 1" } });
    await expect(
      technician.query(api.customerPassport.getCustomerPassport, {
        placeId,
        contactId: created.contactId,
      })
    ).rejects.toThrow();
    await expect(
      technician.mutation(api.customerPassport.createCustomerProperty, {
        placeId,
        contactId: created.contactId,
        ...property,
        label: "Second home",
      })
    ).rejects.toThrow();
  });

  test("does not reveal or reuse matching contacts across merchants", async () => {
    const t = convexTest(schema, modules);
    const placeA = await insertPlace(t, "passport-tenant-a");
    const placeB = await insertPlace(t, "passport-tenant-b");
    const ownerA = await configureOwner(t, placeA, "tenant-owner-a");
    const ownerB = await configureOwner(t, placeB, "tenant-owner-b");

    const first = await ownerA.mutation(
      api.customerPassport.createPassportCustomer,
      {
        placeId: placeA,
        name: "Merchant A Customer",
        phone: "081-555-0100",
        property,
      }
    );
    const second = await ownerB.mutation(
      api.customerPassport.createPassportCustomer,
      {
        placeId: placeB,
        name: "Merchant B Customer",
        phone: "+66 81 555 0100",
        property,
      }
    );
    expect(second.contactId).not.toBe(first.contactId);
    expect(
      await ownerB.query(api.customerPassport.findPassportCustomerMatches, {
        placeId: placeB,
        phone: "0815550100",
      })
    ).toHaveLength(1);
    await expect(
      ownerA.query(api.customerPassport.getCustomerPassport, {
        placeId: placeA,
        contactId: second.contactId,
      })
    ).rejects.toThrow();
    await expect(
      ownerA.mutation(api.customerPassport.createPassportCustomer, {
        placeId: placeA,
        name: "Accidental duplicate",
        phone: "+66 81 555 0100",
        property,
      })
    ).rejects.toThrow("reviewed before creating a duplicate");
    const duplicate = await ownerA.mutation(
      api.customerPassport.createPassportCustomer,
      {
        placeId: placeA,
        name: "Reviewed duplicate",
        phone: "+66 81 555 0100",
        allowDuplicate: true,
        property,
      }
    );
    expect(duplicate.contactId).not.toBe(first.contactId);
  });
});

describe("Customer Passport records and timeline", () => {
  test("validates categories, paginates, and archives without implicit restore", async () => {
    const t = convexTest(schema, modules);
    const placeId = await insertPlace(t, "passport-assets");
    const owner = await configureOwner(t, placeId, "asset-owner");
    const created = await createCustomer(owner, placeId, "2");

    await expect(
      owner.mutation(api.customerPassport.createServiceAsset, {
        placeId,
        contactId: created.contactId,
        propertyId: created.propertyId,
        category: "hvac_ac_unit",
        displayName: "Bedroom AC",
        location: "Bedroom",
        status: "active",
        details: { kind: "plumbing_fixture", fixtureType: "sink" },
      })
    ).rejects.toThrow("must match");

    const assetIds: Id<"serviceAssets">[] = [];
    for (const [displayName, location] of [
      ["Bedroom AC", "Bedroom"],
      ["Living AC", "Living room"],
      ["Office AC", "Office"],
    ]) {
      assetIds.push(
        await owner.mutation(api.customerPassport.createServiceAsset, {
          placeId,
          contactId: created.contactId,
          propertyId: created.propertyId,
          category: "hvac_ac_unit",
          displayName,
          location,
          status: "active",
          details: { kind: "hvac_ac_unit", capacityBtu: 12000 },
        })
      );
    }
    const firstPage = await owner.query(
      api.customerPassport.listCustomerPassportAssets,
      {
        placeId,
        contactId: created.contactId,
        paginationOpts: { numItems: 2, cursor: null },
      }
    );
    const secondPage = await owner.query(
      api.customerPassport.listCustomerPassportAssets,
      {
        placeId,
        contactId: created.contactId,
        paginationOpts: { numItems: 2, cursor: firstPage.continueCursor },
      }
    );
    expect(new Set([...firstPage.page, ...secondPage.page].map((row) => row._id)).size).toBe(3);

    await owner.mutation(api.customerPassport.archiveCustomerProperty, {
      placeId,
      contactId: created.contactId,
      propertyId: created.propertyId,
    });
    await owner.mutation(api.customerPassport.restoreCustomerProperty, {
      placeId,
      contactId: created.contactId,
      propertyId: created.propertyId,
    });
    const stored = await t.run(async (ctx) => ({
      property: await ctx.db.get(created.propertyId),
      assets: await Promise.all(assetIds.map((id) => ctx.db.get(id))),
      audits: await ctx.db
        .query("auditEvents")
        .withIndex("by_place_contact_created", (q) =>
          q.eq("placeId", placeId).eq("contactId", created.contactId)
        )
        .collect(),
    }));
    expect(stored.property?.archivedAt).toBeUndefined();
    expect(stored.assets.every((asset) => Boolean(asset?.archivedAt))).toBe(true);
    expect(stored.audits.some((row) => row.action === "passport.property.archived")).toBe(true);
  });

  test("legacy backfill is cursor-based, idempotent, and never invents a property", async () => {
    const t = convexTest(schema, modules);
    const placeId = await insertPlace(t, "passport-backfill");
    const owner = await configureOwner(t, placeId, "backfill-owner");
    const created = await createCustomer(owner, placeId, "3");
    const bookingId = await t.run((ctx) =>
      ctx.db.insert("bookings", {
        placeId,
        contactId: created.contactId,
        customerName: "Customer 3",
        customerContact: "0812340003",
        contactChannel: "phone",
        addressNotes: "UNCONFIRMED FREE TEXT",
        scheduledDate: "2026-07-01",
        arrivalWindowStart: "09:00",
        arrivalWindowEnd: "12:00",
        arrivalWindowLabel: "Morning",
        durationMinutes: 60,
        priceTotal: 900,
        currency: "THB",
        bookingModel: "instant",
        status: "completed",
        recurrence: "one_off",
        inputSummary: "Repair",
        createdAt: 100,
      })
    );
    const beforeProperties = await t.run((ctx) =>
      ctx.db.query("customerProperties").collect()
    );
    const run = () =>
      owner.mutation(api.customerPassport.backfillCustomerPassportTimeline, {
        placeId,
        contactId: created.contactId,
        source: "bookings",
        paginationOpts: { numItems: 10, cursor: null },
      });
    expect((await run()).created).toBe(1);
    expect((await run()).created).toBe(0);
    const after = await t.run(async (ctx) => ({
      properties: await ctx.db.query("customerProperties").collect(),
      sourceRows: await ctx.db
        .query("auditEvents")
        .withIndex("by_place_source", (q) =>
          q.eq("placeId", placeId).eq("sourceKey", `legacy:bookings:${bookingId}`)
        )
        .collect(),
    }));
    expect(after.properties).toHaveLength(beforeProperties.length);
    expect(after.sourceRows).toHaveLength(1);

    const importedPropertyId = await owner.mutation(
      api.customerPassport.createPropertyFromLegacyBooking,
      {
        placeId,
        contactId: created.contactId,
        bookingId,
        label: "Confirmed second address",
        confirmedAddress: "Confirmed by office, 20 Silom Road",
        propertyType: "office",
      }
    );
    const imported = await t.run((ctx) => ctx.db.get(importedPropertyId));
    expect(imported?.confirmedAddress).not.toContain("UNCONFIRMED");
  });
});
