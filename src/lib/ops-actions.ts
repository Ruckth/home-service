// Centralized metadata for admin/ops actions so per-row feedback and the
// operational event log stay consistent across the dashboard. Keeping the
// labels and event copy here (instead of scattered inline strings) is the
// lightweight "action command layer" the merchant plan asks for.

export type RowActionState = "idle" | "saving" | "success" | "error";

export const OPS_ACTION_LABELS = {
  qualify: "Lead qualified",
  classify: "Lead classified",
  lost: "Lead marked lost",
  quote: "Quote sent",
  accept: "Booking accepted",
  assign: "Technician assigned",
  payment: "Payment collected",
  retention_sent: "Callback sent",
  retention_dismissed: "Callback dismissed",
  case_responded: "Recovery first response recorded",
  case_resolved: "Case resolved",
  case_outcome: "Recovery outcome recorded",
  care_scheduled: "Care reminder scheduled",
  care_sent: "Care reminder sent",
  care_paused: "Care plan paused",
  care_resumed: "Care plan resumed",
  care_dismissed: "Care plan dismissed",
  care_callback: "Care callback opened",
} as const;

export type OpsActionKey = keyof typeof OPS_ACTION_LABELS;

export type OpsEvent = {
  id: string;
  at: number;
  action: OpsActionKey;
  label: string;
  detail?: string;
};

export function makeEventId() {
  return `evt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}
