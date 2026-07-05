type LineTemplate = {
  type: "text";
  text: string;
};

export function buildBookingConfirmationMessage(input: {
  bookingId: string;
  service: string;
  date: string;
  arrivalWindow: string;
  technicianName?: string;
  phone?: string;
}) {
  const technician = input.technicianName
    ? `\nTechnician: ${input.technicianName}`
    : "";
  const phone = input.phone ? `\nContact: ${input.phone}` : "";
  return {
    type: "text",
    text: `Booking confirmed #${input.bookingId}\nService: ${input.service}\nDate: ${input.date}\nWindow: ${input.arrivalWindow}${technician}${phone}`,
  } satisfies LineTemplate;
}

export function buildReminderMessage(input: {
  service: string;
  date: string;
  arrivalWindow: string;
  timing: "24h" | "final" | "en_route";
  etaMinutes?: number;
}) {
  const lead =
    input.timing === "24h"
      ? "Reminder: your service visit is tomorrow."
      : input.timing === "en_route"
        ? `Technician is on the way${input.etaMinutes ? `, ETA ${input.etaMinutes} min` : ""}.`
        : "Reminder: your technician will depart soon.";

  return {
    type: "text",
    text: `${lead}\nService: ${input.service}\nDate: ${input.date}\nWindow: ${input.arrivalWindow}`,
  } satisfies LineTemplate;
}

export function buildReviewRequestMessage(input: {
  reviewUrl: string;
  googleUrl?: string;
  facebookUrl?: string;
}) {
  const links = [
    `Internal review: ${input.reviewUrl}`,
    input.googleUrl ? `Google: ${input.googleUrl}` : undefined,
    input.facebookUrl ? `Facebook: ${input.facebookUrl}` : undefined,
  ]
    .filter(Boolean)
    .join("\n");

  return {
    type: "text",
    text: `Thank you for booking with us. Please leave a review:\n${links}`,
  } satisfies LineTemplate;
}

export async function pushLineMessage() {
  return {
    ok: false,
    reason:
      "LINE push is intentionally stubbed until LINE_CHANNEL_ACCESS_TOKEN is configured.",
  };
}
