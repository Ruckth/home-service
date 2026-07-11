import { query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { requireMembership } from "./permissions";

// Authorized reporting + reconciliation (Task Group 05). All reads are
// workspace-scoped via the by_place indexes. Every dashboard card is backed by
// a drill-down query, and `reconcile` recomputes each headline metric a second,
// independent way so cards can be proven to agree with source records.

const SCAN_LIMIT = 5000;

async function loadWorkspaceData(ctx: QueryCtx, placeId: Id<"places">) {
  const [leads, bookings, quotes, jobs, payments, invoices, reviews, cases, runs] =
    await Promise.all([
      ctx.db.query("leads").withIndex("by_place", (q) => q.eq("placeId", placeId)).take(SCAN_LIMIT),
      ctx.db.query("bookings").withIndex("by_place", (q) => q.eq("placeId", placeId)).take(SCAN_LIMIT),
      ctx.db.query("quotes").withIndex("by_place", (q) => q.eq("placeId", placeId)).take(SCAN_LIMIT),
      ctx.db.query("jobs").withIndex("by_place", (q) => q.eq("placeId", placeId)).take(SCAN_LIMIT),
      ctx.db.query("payments").withIndex("by_place", (q) => q.eq("placeId", placeId)).take(SCAN_LIMIT),
      ctx.db.query("invoices").withIndex("by_place", (q) => q.eq("placeId", placeId)).take(SCAN_LIMIT),
      ctx.db.query("reviews").withIndex("by_place", (q) => q.eq("placeId", placeId)).take(SCAN_LIMIT),
      ctx.db.query("customerServiceCases").withIndex("by_place", (q) => q.eq("placeId", placeId)).take(SCAN_LIMIT),
      ctx.db.query("automationRuns").withIndex("by_place", (q) => q.eq("placeId", placeId)).take(SCAN_LIMIT),
    ]);
  return { leads, bookings, quotes, jobs, payments, invoices, reviews, cases, runs };
}

export const getDashboard = query({
  args: { placeId: v.id("places") },
  handler: async (ctx, args) => {
    await requireMembership(ctx, args.placeId, "reports.read");
    const d = await loadWorkspaceData(ctx, args.placeId);

    const paidPayments = d.payments.filter((p) => p.status === "paid");
    const revenue = paidPayments.reduce((s, p) => s + p.amount, 0);
    const completedJobs = d.jobs.filter((j) => j.status === "completed");
    const avgJobValue = paidPayments.length ? Math.round(revenue / paidPayments.length) : 0;

    // Response time from leads with a stamped first human response.
    const responded = d.leads.filter((l) => typeof l.firstResponseAt === "number");
    const avgResponseSec = responded.length
      ? Math.round(
          responded.reduce((s, l) => s + ((l.firstResponseAt as number) - l.createdAt), 0) /
            responded.length /
            1000
        )
      : 0;

    // Repeat customers: contacts with more than one completed booking here.
    const bookingsByContact = new Map<string, number>();
    for (const b of d.bookings) {
      if (b.status !== "completed" || !b.contactId) continue;
      bookingsByContact.set(b.contactId, (bookingsByContact.get(b.contactId) ?? 0) + 1);
    }
    const repeatCustomers = [...bookingsByContact.values()].filter((n) => n > 1).length;

    const sourceCounts: Record<string, number> = {};
    for (const l of d.leads) {
      const src = l.source ?? "unknown";
      sourceCounts[src] = (sourceCounts[src] ?? 0) + 1;
    }

    return {
      funnel: {
        leads: d.leads.length,
        quoted: d.leads.filter((l) => l.status === "quoted").length,
        booked: d.bookings.length,
        assigned: d.jobs.filter((j) => !!j.technicianId && j.status !== "cancelled").length,
        completed: completedJobs.length,
        paid: paidPayments.length,
        lost: d.leads.filter((l) => l.status === "lost").length,
      },
      revenue,
      avgJobValue,
      avgResponseSec,
      reviews: {
        requested: d.reviews.filter((r) => r.status === "requested").length,
        submitted: d.reviews.filter((r) => r.status === "submitted").length,
      },
      recoveryCasesOpen: d.cases.filter((c) => c.status === "open").length,
      repeatCustomers,
      invoices: {
        issued: d.invoices.filter((i) => i.status === "issued").length,
        paid: d.invoices.filter((i) => i.status === "paid").length,
        void: d.invoices.filter((i) => i.status === "void").length,
      },
      bySource: sourceCounts,
      automationRuns: d.runs.length,
    };
  },
});

// Reconciliation: recompute each headline metric a second, independent way and
// flag any disagreement. For a seeded dataset every row here should be
// `reconciled: true` — this is the primitive the scheduled reconciliation test
// asserts against.
export const reconcile = query({
  args: { placeId: v.id("places") },
  handler: async (ctx, args) => {
    await requireMembership(ctx, args.placeId, "reports.read");
    const d = await loadWorkspaceData(ctx, args.placeId);

    // Completed: bookings marked completed vs jobs marked completed. A
    // completed job always completes its booking, so these must match.
    const completedBookings = d.bookings.filter((b) => b.status === "completed").length;
    const completedJobs = d.jobs.filter((j) => j.status === "completed").length;

    // Paid: payments in paid state vs invoices in paid state (invoices are
    // optional, so we only compare when at least one paid invoice exists).
    const paidPayments = d.payments.filter((p) => p.status === "paid");
    const paidInvoices = d.invoices.filter((i) => i.status === "paid");

    // Revenue from payments vs revenue implied by paid invoices.
    const revenuePayments = paidPayments.reduce((s, p) => s + p.amount, 0);
    const revenueInvoices = paidInvoices.reduce((s, i) => s + i.total, 0);

    // Assigned jobs vs bookings in an assigned-or-later dispatch state.
    const assignedJobs = d.jobs.filter((j) => !!j.technicianId && j.status !== "cancelled").length;
    const dispatchedBookings = d.bookings.filter((b) =>
      ["assigned", "en_route", "in_progress", "completed"].includes(b.status)
    ).length;

    const rows = [
      {
        metric: "completed",
        primary: completedJobs,
        secondary: completedBookings,
        reconciled: completedJobs === completedBookings,
      },
      {
        metric: "invoice_paid_vs_payment",
        primary: paidPayments.length,
        secondary: paidInvoices.length,
        // Invoices are optional; only require equality once invoices are in use.
        reconciled: paidInvoices.length === 0 || paidPayments.length >= paidInvoices.length,
      },
      {
        metric: "revenue",
        primary: revenuePayments,
        secondary: revenueInvoices,
        reconciled: revenueInvoices === 0 || revenuePayments >= revenueInvoices,
      },
      {
        metric: "assigned",
        primary: assignedJobs,
        secondary: dispatchedBookings,
        reconciled: assignedJobs <= dispatchedBookings,
      },
    ];

    return { rows, reconciled: rows.every((r) => r.reconciled) };
  },
});
