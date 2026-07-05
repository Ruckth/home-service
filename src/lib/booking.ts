// Shared, framework-agnostic booking logic for the first booking slice
// (Cleaning + AC cleaning, Model A "instant" / Model B "request").
//
// These are pure functions so the same price/duration math powers the
// customer UI, and can be reused server-side or in tests without React or
// Convex. See docs/home-services/booking-slice.md for the design.

export type BookingModel = "instant" | "request" | "quote" | "survey";

export type PricePath =
  | "fixed_price"
  | "estimate_range"
  | "site_assessment_required"
  | "emergency_callout";

export type PriceUnit =
  | "flat"
  | "per_unit"
  | "per_room"
  | "per_sqft"
  | "per_hour";

export type Cadence = "one_off" | "weekly" | "biweekly" | "monthly";

export type BookingStatus =
  | "requested"
  | "confirmed"
  | "en_route"
  | "in_progress"
  | "completed"
  | "cancelled"
  | "no_show";

export type UnitType = {
  key: string;
  label: string;
  /** Multiplier applied to basePrice for this unit type (default 1). */
  priceMultiplier?: number;
  /** Extra minutes this unit type adds per unit (overrides durationPerUnit). */
  durationMinutes?: number;
};

export type AddOn = {
  key: string;
  label: string;
  price: number;
  durationMinutes?: number;
};

/**
 * Booking metadata attached to an `items` row. When present, the item is
 * bookable; when absent, the item stays a lead/quote-only listing.
 */
export type BookingConfig = {
  bookingModel: BookingModel;
  pricePath?: PricePath;
  priceUnit: PriceUnit;
  /** Base or per-unit price depending on priceUnit. */
  basePrice: number;
  currency?: string;
  /** Room-based pricing (priceUnit "per_room"). */
  perBedroom?: number;
  perBathroom?: number;
  /** Area-based pricing (priceUnit "per_sqft"). */
  perSqft?: number;
  /** Hourly pricing (priceUnit "per_hour"). */
  hourlyRate?: number;
  minUnits?: number;
  /** Base visit duration in minutes. */
  durationMinutes: number;
  /** Extra minutes added per unit / per room. */
  durationPerUnit?: number;
  unitTypes?: UnitType[];
  addOns?: AddOn[];
  requiresSiteVisit?: boolean;
  recurringEnabled?: boolean;
  serviceIntervalMonths?: number;
  warrantyLabel?: string;
  checklist?: string[];
};

export type ArrivalWindow = {
  start: string; // "13:00"
  end: string; // "15:00"
  label: string; // "Afternoon 13:00–15:00"
};

/**
 * Merchant availability used to generate selectable arrival windows.
 * Kept intentionally simple: available weekdays + a fixed set of windows.
 */
export type AvailabilityConfig = {
  /** Available weekdays, 0 = Sunday .. 6 = Saturday. */
  weekdays: number[];
  arrivalWindows: ArrivalWindow[];
  /** Earliest bookable day, as an offset from today (default 1 = tomorrow). */
  leadTimeDays?: number;
  /** How many days ahead to offer (default 14). */
  horizonDays?: number;
};

export type BookingInput = {
  unitTypeKey?: string;
  unitCount?: number;
  bedrooms?: number;
  bathrooms?: number;
  sqft?: number;
  hours?: number;
  addOnKeys?: string[];
};

export type PriceLine = { label: string; amount: number };

export type BookingQuote = {
  total: number;
  currency: string;
  durationMinutes: number;
  lines: PriceLine[];
};

const CURRENCY_DEFAULT = "THB";

function clampCount(value: number | undefined, min: number): number {
  if (!Number.isFinite(value ?? NaN)) return min;
  return Math.max(min, Math.floor(value as number));
}

/**
 * Compute price, duration, and a human-readable breakdown for a bookable item
 * given the customer's inputs. Deterministic and side-effect free.
 */
export function calculateBookingQuote(
  config: BookingConfig,
  input: BookingInput
): BookingQuote {
  const currency = config.currency ?? CURRENCY_DEFAULT;
  const lines: PriceLine[] = [];
  let total = 0;
  let durationMinutes = config.durationMinutes;

  switch (config.priceUnit) {
    case "per_unit": {
      const count = clampCount(input.unitCount, config.minUnits ?? 1);
      const unitType = config.unitTypes?.find(
        (type) => type.key === input.unitTypeKey
      );
      const multiplier = unitType?.priceMultiplier ?? 1;
      const unitPrice = Math.round(config.basePrice * multiplier);
      const subtotal = unitPrice * count;
      lines.push({
        label: `${unitType?.label ?? "Unit"} × ${count}`,
        amount: subtotal,
      });
      total += subtotal;
      const perUnitMinutes =
        unitType?.durationMinutes ?? config.durationPerUnit ?? 0;
      durationMinutes = config.durationMinutes + perUnitMinutes * count;
      break;
    }
    case "per_room": {
      const bedrooms = clampCount(input.bedrooms, 0);
      const bathrooms = clampCount(input.bathrooms, 0);
      lines.push({ label: "Base visit", amount: config.basePrice });
      total += config.basePrice;
      if (config.perBedroom && bedrooms > 0) {
        const amount = config.perBedroom * bedrooms;
        lines.push({ label: `Bedrooms × ${bedrooms}`, amount });
        total += amount;
      }
      if (config.perBathroom && bathrooms > 0) {
        const amount = config.perBathroom * bathrooms;
        lines.push({ label: `Bathrooms × ${bathrooms}`, amount });
        total += amount;
      }
      const rooms = bedrooms + bathrooms;
      durationMinutes =
        config.durationMinutes + (config.durationPerUnit ?? 0) * rooms;
      break;
    }
    case "per_sqft": {
      const sqft = clampCount(input.sqft, 0);
      const perSqft = config.perSqft ?? 0;
      const area = Math.round(perSqft * sqft);
      lines.push({ label: "Base visit", amount: config.basePrice });
      total += config.basePrice;
      if (area > 0) {
        lines.push({ label: `${sqft} sqft`, amount: area });
        total += area;
      }
      durationMinutes =
        config.durationMinutes + Math.round((sqft / 100) * (config.durationPerUnit ?? 0));
      break;
    }
    case "per_hour": {
      const hours = clampCount(input.hours, 1);
      const rate = config.hourlyRate ?? config.basePrice;
      const amount = rate * hours;
      lines.push({ label: `${hours} h × ${rate}`, amount });
      total += amount;
      durationMinutes = hours * 60;
      break;
    }
    case "flat":
    default: {
      lines.push({ label: "Flat rate", amount: config.basePrice });
      total += config.basePrice;
      break;
    }
  }

  const selectedAddOns = (config.addOns ?? []).filter((addOn) =>
    input.addOnKeys?.includes(addOn.key)
  );
  for (const addOn of selectedAddOns) {
    lines.push({ label: addOn.label, amount: addOn.price });
    total += addOn.price;
    durationMinutes += addOn.durationMinutes ?? 0;
  }

  return { total, currency, durationMinutes, lines };
}

const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH_LABELS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

export type DateOption = {
  /** ISO date "YYYY-MM-DD". */
  value: string;
  /** Short human label, e.g. "Mon 7 Jul". */
  label: string;
  weekday: number;
};

function toIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Generate the list of bookable dates from an availability config, honouring
 * lead time and horizon and filtering to the merchant's available weekdays.
 */
export function generateDateOptions(
  availability: AvailabilityConfig,
  from: Date = new Date()
): DateOption[] {
  const leadTimeDays = availability.leadTimeDays ?? 1;
  const horizonDays = availability.horizonDays ?? 14;
  const options: DateOption[] = [];

  for (let offset = leadTimeDays; offset <= horizonDays; offset += 1) {
    const date = new Date(from);
    date.setDate(from.getDate() + offset);
    const weekday = date.getDay();
    if (!availability.weekdays.includes(weekday)) continue;
    options.push({
      value: toIsoDate(date),
      label: `${WEEKDAY_LABELS[weekday]} ${date.getDate()} ${MONTH_LABELS[date.getMonth()]}`,
      weekday,
    });
  }

  return options;
}

export function formatCurrency(amount: number, currency = CURRENCY_DEFAULT): string {
  return `${currency} ${amount.toLocaleString("en-US")}`;
}

export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (rest === 0) return `${hours} h`;
  return `${hours} h ${rest} min`;
}

export function serviceCycleLabel(months?: number): string {
  if (!months) return "As needed";
  if (months === 1) return "Monthly";
  if (months === 3) return "Every 3 months";
  if (months === 6) return "Every 6 months";
  if (months === 12) return "Annual";
  return `Every ${months} months`;
}

export const CADENCE_LABELS: Record<Cadence, string> = {
  one_off: "One-off",
  weekly: "Weekly",
  biweekly: "Every 2 weeks",
  monthly: "Monthly",
};

/** Build a compact human summary of the booking inputs for storage/display. */
export function summarizeBookingInput(
  config: BookingConfig,
  input: BookingInput
): string {
  const parts: string[] = [];
  if (config.priceUnit === "per_unit") {
    const unitType = config.unitTypes?.find((t) => t.key === input.unitTypeKey);
    parts.push(`${input.unitCount ?? 1}× ${unitType?.label ?? "unit"}`);
  }
  if (config.priceUnit === "per_room") {
    parts.push(`${input.bedrooms ?? 0} bed / ${input.bathrooms ?? 0} bath`);
  }
  if (config.priceUnit === "per_sqft") {
    parts.push(`${input.sqft ?? 0} sqft`);
  }
  if (config.priceUnit === "per_hour") {
    parts.push(`${input.hours ?? 1} h`);
  }
  const addOns = (config.addOns ?? []).filter((a) =>
    input.addOnKeys?.includes(a.key)
  );
  if (addOns.length > 0) {
    parts.push(`add-ons: ${addOns.map((a) => a.label).join(", ")}`);
  }
  return parts.join(" · ");
}
