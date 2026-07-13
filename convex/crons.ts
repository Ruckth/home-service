import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

// Scheduled delivery loop for the notification queue. Every few minutes the
// cron calls the internal action that drains due, queued notifications. Keeping
// the sweep on a short interval means
// booking confirmations and en-route notices go out promptly while reminders
// and quote follow-ups fire close to their scheduled time. Email is delivered
// through Resend; the other channels remain simulated until configured.
const crons = cronJobs();

crons.interval(
  "process due notifications",
  { minutes: 5 },
  internal.notifications.processDueNotifications,
  {}
);

// Asset care reminders (Passport Phase 3): due scheduled plans queue their
// one asset-specific message; the sweep is idempotent per plan.
crons.interval(
  "process due care plans",
  { minutes: 15 },
  internal.assetCarePlans.processDueCarePlans,
  {}
);

export default crons;
