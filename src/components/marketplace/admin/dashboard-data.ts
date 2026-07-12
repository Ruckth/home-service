import { formatCurrency } from "@/lib/booking";
import type {
  DashboardData,
  DashboardQuote,
  PaymentMethod,
  PricePath,
  Row,
} from "./types";

export const fallback: DashboardData = {
  places: [
    { _id: "demo-place-1", name: "Bangkok Home Fix", phone: "089-555-0188" },
  ],
  leads: [
    {
      _id: "demo-lead-1",
      placeId: "demo-place-1",
      customerName: "Kanda S.",
      customerContact: "@kanda-home",
      contactChannel: "line",
      problem: "AC wall unit is leaking after heavy use. Customer sent photos and wants a visit this weekend.",
      preferredTime: "Sat morning",
      status: "new",
      source: "facebook_ads",
      campaign: "rainy-season-ac",
      itemTitle: "AC not cooling / leaking — repair",
      itemCategory: "Air conditioning",
      createdAt: 1783184400000,
    },
    {
      _id: "demo-lead-2",
      placeId: "demo-place-1",
      customerName: "Narin T.",
      customerContact: "089-555-0188",
      contactChannel: "phone",
      problem: "Kitchen sink leak under cabinet. Needs price range before booking.",
      preferredTime: "Today after 5pm",
      status: "qualified",
      pricePath: "estimate_range",
      firstResponseAt: 1783181700000,
      source: "google_ads",
      campaign: "emergency-plumbing",
      itemTitle: "Leak inspection and small plumbing repair",
      itemCategory: "Plumbing",
      createdAt: 1783180800000,
    },
  ],
  bookings: [
    {
      _id: "demo-booking-1",
      placeId: "demo-place-1",
      customerName: "Ploy M.",
      scheduledDate: "2026-07-05",
      arrivalWindowLabel: "Morning 09:00-12:00",
      status: "requested",
      priceTotal: 1400,
      currency: "THB",
      source: "line",
      campaign: "repeat-cleaning",
      itemTitle: "Deep clean",
      itemCategory: "Cleaning",
    },
    {
      _id: "demo-booking-2",
      placeId: "demo-place-1",
      customerName: "Anan R.",
      scheduledDate: "2026-07-05",
      arrivalWindowLabel: "Afternoon 13:00-16:00",
      status: "completed",
      priceTotal: 900,
      currency: "THB",
      source: "google_ads",
      campaign: "emergency-plumbing",
      itemTitle: "Leak inspection and small plumbing repair",
      itemCategory: "Plumbing",
    },
  ],
  quotes: [
    {
      _id: "demo-quote-1",
      title: "AC leak diagnosis and drain cleaning",
      status: "sent",
      total: 1200,
      currency: "THB",
      token: "quote_demo_1",
      validUntil: 1783789200000,
    },
  ],
  jobs: [
    {
      _id: "demo-job-1",
      bookingId: "demo-booking-2",
      technicianName: "Somchai",
      status: "completed",
      beforePhotos: ["https://images.unsplash.com/photo-1621905252507-b35492cc74b4?auto=format&fit=crop&w=600&q=80"],
      afterPhotos: ["https://images.unsplash.com/photo-1581092160607-ee22621dd758?auto=format&fit=crop&w=600&q=80"],
    },
  ],
  payments: [
    {
      _id: "demo-payment-1",
      bookingId: "demo-booking-2",
      amount: 900,
      currency: "THB",
      method: "promptpay",
      status: "paid",
    },
  ],
  reminders: [
    {
      _id: "demo-reminder-1",
      serviceLabel: "Wall unit AC deep clean",
      dueAt: 1798736400000,
      status: "scheduled",
    },
  ],
  reviews: [
    { _id: "demo-review-1", status: "requested" },
    { _id: "demo-review-2", status: "submitted", rating: 3 },
  ],
  cases: [
    {
      _id: "demo-case-1",
      summary: "Low review: customer wants faster arrival notice",
      status: "open",
    },
  ],
  notifications: [
    {
      _id: "demo-notification-1",
      type: "booking_confirmation",
      status: "sent",
      channel: "line",
      message: "Booking confirmed for Anan R. — 2026-07-05 Afternoon 13:00-16:00.",
      scheduledAt: 1783180800000,
      lastResult: "simulated delivery (no transport configured)",
    },
    {
      _id: "demo-notification-2",
      type: "review_request",
      status: "sent",
      channel: "line",
      message: "Thanks Anan R.! How did we do? Leave a quick review.",
      scheduledAt: 1783188000000,
      lastResult: "simulated delivery (no transport configured)",
    },
    {
      _id: "demo-notification-3",
      type: "reminder_24h",
      status: "queued",
      channel: "line",
      message: "Reminder: your service is tomorrow — 2026-07-05 Morning 09:00-12:00.",
      scheduledAt: 1783094400000,
    },
  ],
  metrics: {
    leads: 2,
    quotes: 1,
    booked: 2,
    assigned: 1,
    completed: 1,
    paid: 1,
    reviews: 2,
    repeatCustomers: 0,
    openLeads: 2,
    pendingQuotes: 1,
    requestedBookings: 1,
    assignedJobs: 0,
    unpaidCompleted: 0,
    openCases: 1,
    dueReminders: 0,
    queuedNotifications: 1,
    avgResponseTimeSec: 900,
    overdueLeads: 1,
    revenue: 900,
    avgJobValue: 900,
    quoteAcceptanceRate: 0,
    completionRate: 50,
  },
};

export const NOTIFICATION_TYPE_LABELS: Record<string, string> = {
  booking_confirmation: "Booking confirmation",
  reminder_24h: "Reminder (24h)",
  reminder_final: "Final reminder",
  en_route: "En-route notice",
  review_request: "Review request",
  book_again: "Book-again reminder",
  quote_follow_up: "Quote follow-up",
};

export const PRICE_PATH_LABELS: Record<PricePath, string> = {
  fixed_price: "Fixed price",
  estimate_range: "Estimate range",
  site_assessment_required: "Site assessment",
  emergency_callout: "Emergency callout",
};

export const PRICE_PATH_OPTIONS: PricePath[] = [
  "fixed_price",
  "estimate_range",
  "site_assessment_required",
  "emergency_callout",
];

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  promptpay: "PromptPay",
  cash: "Cash",
  transfer: "Bank transfer",
};

export const funnelStages = [
  "Lead",
  "Quote",
  "Booked",
  "Assigned",
  "Completed",
  "Paid",
  "Review",
  "Repeat",
];

// Human-friendly first-response duration for the dashboard KPI.
export function formatResponseTime(seconds: number | undefined): string {
  if (!seconds || seconds <= 0) return "—";
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  return rem > 0 ? `${hours}h ${rem}m` : `${hours}h`;
}

export function normalizeDashboard(data?: Partial<DashboardData>): DashboardData {
  if (!data) return fallback;
  return {
    places: data.places ?? fallback.places,
    leads: data.leads ?? fallback.leads,
    bookings: data.bookings ?? fallback.bookings,
    quotes: data.quotes ?? fallback.quotes,
    jobs: data.jobs ?? fallback.jobs,
    payments: data.payments ?? fallback.payments,
    reminders: data.reminders ?? fallback.reminders,
    reviews: data.reviews ?? fallback.reviews,
    cases: data.cases ?? fallback.cases,
    notifications: data.notifications ?? [],
    metrics: { ...fallback.metrics, ...data.metrics },
  };
}

export function openLeads(dashboard: DashboardData) {
  return dashboard.leads.filter((lead) =>
    ["new", "qualified"].includes(lead.status)
  ).length;
}

// Fallback overdue calc used only when the query does not supply the metric
// (e.g. demo mode). Matches the 2h first-response SLA in getOpsDashboard.
export function overdueLeads(dashboard: DashboardData, now: number) {
  const SLA_MS = 2 * 60 * 60 * 1000;
  return dashboard.leads.filter(
    (lead) =>
      lead.status === "new" &&
      lead.firstResponseAt === undefined &&
      now - lead.createdAt > SLA_MS
  ).length;
}

export function pendingQuotes(dashboard: DashboardData) {
  return dashboard.quotes.filter((quote) =>
    ["sent", "viewed"].includes(quote.status)
  ).length;
}

export function unpaidCompleted(dashboard: DashboardData) {
  const paidBookingIds = new Set(
    dashboard.payments
      .filter((payment) => payment.status === "paid")
      .map((payment) => payment.bookingId)
  );
  return dashboard.bookings.filter(
    (booking) => booking.status === "completed" && !paidBookingIds.has(booking._id)
  ).length;
}

export function buildNeedsActionRows(dashboard: DashboardData, now: number): Row[] {
  const paidBookingIds = new Set(
    dashboard.payments
      .filter((payment) => payment.status === "paid")
      .map((payment) => payment.bookingId)
  );

  const leadRows = dashboard.leads
    .filter((lead) => ["new", "qualified"].includes(lead.status))
    .slice(0, 4)
    .map((lead) => ({
      id: `lead-${lead._id}`,
      title: `Lead: ${lead.customerName}`,
      meta: `${lead.contactChannel} · ${lead.source || "direct"} · ${lead.problem}`,
      status: lead.status,
      priority: lead.status === "new" ? "high" : "normal",
    }) satisfies Row);

  const quoteRows = dashboard.quotes
    .filter((quote) => ["sent", "viewed"].includes(quote.status))
    .slice(0, 3)
    .map((quote) => ({
      id: `quote-${quote._id}`,
      title: `Quote follow-up: ${quote.title}`,
      meta: formatCurrency(quote.total, quote.currency),
      status: quote.status,
      priority: "high",
    }) satisfies Row);

  const bookingRows = dashboard.bookings
    .filter((booking) => booking.status === "requested")
    .slice(0, 3)
    .map((booking) => ({
      id: `booking-${booking._id}`,
      title: `Accept booking: ${booking.customerName}`,
      meta: `${booking.scheduledDate} · ${booking.arrivalWindowLabel}`,
      status: booking.status,
      priority: "high",
    }) satisfies Row);

  const unpaidRows = dashboard.bookings
    .filter(
      (booking) =>
        booking.status === "completed" && !paidBookingIds.has(booking._id)
    )
    .slice(0, 3)
    .map((booking) => ({
      id: `unpaid-${booking._id}`,
      title: `Collect payment: ${booking.customerName}`,
      meta: formatCurrency(booking.priceTotal, booking.currency),
      status: "unpaid",
      priority: "high",
    }) satisfies Row);

  const reminderRows = dashboard.reminders
    .filter((reminder) => reminder.status === "scheduled" && reminder.dueAt <= now)
    .slice(0, 3)
    .map((reminder) => ({
      id: `reminder-${reminder._id}`,
      title: `Callback due: ${reminder.serviceLabel}`,
      meta: `due ${new Date(reminder.dueAt).toLocaleDateString("en-GB")}`,
      status: reminder.status,
      priority: "high",
    }) satisfies Row);

  const reviewRows = dashboard.reviews
    .filter((review) => typeof review.rating === "number" && review.rating <= 3)
    .slice(0, 3)
    .map((review) => ({
      id: `review-${review._id}`,
      title: `Recover low review: ${review.rating}/5`,
      meta: "call customer before requesting a public review",
      status: review.status,
      priority: "high",
    }) satisfies Row);

  const caseRows = dashboard.cases
    .filter((item) => item.status === "open")
    .slice(0, 3)
    .map((item) => ({
      id: `case-${item._id}`,
      title: `Case: ${item.summary}`,
      meta: "customer service",
      status: item.status,
      priority: "high",
    }) satisfies Row);

  return [
    ...leadRows,
    ...quoteRows,
    ...bookingRows,
    ...unpaidRows,
    ...reminderRows,
    ...reviewRows,
    ...caseRows,
  ].slice(0, 12);
}

export function quoteNextAction(quote: DashboardQuote): string {
  switch (quote.status) {
    case "draft":
      return "Finish and send";
    case "sent":
      return "Awaiting customer — share link / follow up";
    case "viewed":
      return "Customer viewed — follow up";
    case "accepted":
      return "Accepted — schedule & confirm in Bookings";
    case "converted":
      return "In booking path";
    case "declined":
      return "Declined — re-quote or mark lead lost";
    case "expired":
      return "Expired — send a fresh quote";
    default:
      return "Review";
  }
}
