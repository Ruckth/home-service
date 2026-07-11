// Pure quiet-hours scheduling helper shared by the public and manual lead
// intake paths. No Convex imports, so both marketplace.ts and leadsCrm.ts can
// use it without an import cycle.

// Pilot market is Thailand (UTC+7). Outbound customer messages are held during
// quiet hours and released at the start of the next allowed window.
export const QUIET_HOURS_START = 21; // 21:00 local — stop sending
export const QUIET_HOURS_END = 8; // 08:00 local — resume sending
const TZ_OFFSET_HOURS = 7;

// Given a timestamp, return the earliest timestamp at which a customer message
// may be delivered: `now` if outside quiet hours, otherwise the next 08:00
// local. This only shifts *delivery*; the queue row is still created now, so
// the acknowledgement is always queued within seconds and remains observable.
export function nextDeliverableTime(now: number): number {
  const localHour = Math.floor(now / 3_600_000 + TZ_OFFSET_HOURS) % 24;
  const hour = (localHour + 24) % 24;
  const inQuietHours = hour >= QUIET_HOURS_START || hour < QUIET_HOURS_END;
  if (!inQuietHours) return now;

  // Advance to the next 08:00 local (expressed in UTC ms).
  const localMs = now + TZ_OFFSET_HOURS * 3_600_000;
  const dayStart = Math.floor(localMs / 86_400_000) * 86_400_000;
  let target = dayStart + QUIET_HOURS_END * 3_600_000; // 08:00 local today
  if (localMs >= target) target += 86_400_000; // already past → tomorrow 08:00
  return target - TZ_OFFSET_HOURS * 3_600_000;
}
