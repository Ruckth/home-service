import type { ReactNode } from "react";
import type { OpsActionKey, OpsEvent, RowActionState } from "@/lib/ops-actions";

export type LeadStatus =
  | "new"
  | "qualified"
  | "quoted"
  | "booked"
  | "completed"
  | "review_requested"
  | "lost";

export type PricePath =
  | "fixed_price"
  | "estimate_range"
  | "site_assessment_required"
  | "emergency_callout";

export type DashboardLead = {
  _id: string;
  placeId: string;
  contactId?: string;
  itemId?: string;
  customerName: string;
  customerContact: string;
  contactChannel: string;
  problem: string;
  preferredTime?: string;
  status: LeadStatus;
  pricePath?: PricePath;
  firstResponseAt?: number;
  lostReason?: string;
  source?: string;
  campaign?: string;
  itemTitle?: string;
  itemCategory?: string;
  createdAt: number;
};

export type DashboardBooking = {
  _id: string;
  placeId?: string;
  contactId?: string;
  customerName: string;
  scheduledDate: string;
  arrivalWindowLabel: string;
  status: string;
  priceTotal: number;
  currency: string;
  source?: string;
  campaign?: string;
  itemTitle?: string;
  itemCategory?: string;
};

export type DashboardPlace = {
  _id: string;
  name?: string;
  phone?: string;
};

export type DashboardQuote = {
  _id: string;
  title: string;
  status: string;
  total: number;
  currency: string;
  token?: string;
  validUntil?: number;
  respondedAt?: number;
};

export type DashboardJob = {
  _id: string;
  bookingId: string;
  technicianName?: string;
  status: string;
  beforePhotos: string[];
  afterPhotos: string[];
};

export type DashboardPayment = {
  _id: string;
  bookingId: string;
  amount: number;
  currency: string;
  method: string;
  status: string;
};

export type DashboardReminder = {
  _id: string;
  serviceLabel: string;
  dueAt: number;
  status: string;
};

export type DashboardNotification = {
  _id: string;
  type: string;
  status: string;
  channel: string;
  message: string;
  scheduledAt: number;
  lastResult?: string;
};

export type DashboardData = {
  places: DashboardPlace[];
  leads: DashboardLead[];
  bookings: DashboardBooking[];
  quotes: DashboardQuote[];
  jobs: DashboardJob[];
  payments: DashboardPayment[];
  reminders: DashboardReminder[];
  reviews: Array<{ _id: string; status: string; rating?: number }>;
  cases: Array<{
    _id: string;
    summary: string;
    status: string;
    // Recovery accountability (Passport Phase 4); optional so older
    // dashboard payloads stay compatible.
    responseDueAt?: number;
    firstRespondedAt?: number;
    resolutionCode?: string;
    outcome?: string;
    outcomeCheckAt?: number;
    resolvedAt?: number;
  }>;
  notifications: DashboardNotification[];
  metrics: {
    leads: number;
    quotes: number;
    booked: number;
    assigned: number;
    completed: number;
    paid: number;
    reviews: number;
    repeatCustomers: number;
    openLeads?: number;
    pendingQuotes?: number;
    requestedBookings?: number;
    assignedJobs?: number;
    unpaidCompleted?: number;
    openCases?: number;
    dueReminders?: number;
    queuedNotifications?: number;
    avgResponseTimeSec?: number;
    overdueLeads?: number;
    revenue: number;
    avgJobValue: number;
    quoteAcceptanceRate: number;
    completionRate: number;
  };
};

export type Row = {
  id: string;
  title: string;
  meta: string;
  status: string;
  priority?: "high" | "normal" | "low";
  href?: string;
  action?: ReactNode;
};

export type QuoteLine = { label: string; qty: number; unitPrice: number };

export type PaymentMethod = "promptpay" | "cash" | "transfer";

export type OpsActions = {
  rowStates: Record<string, RowActionState>;
  events: OpsEvent[];
  runAction: (
    rowId: string,
    action: OpsActionKey,
    fn: () => Promise<unknown>,
    detail?: string
  ) => Promise<void>;
};
