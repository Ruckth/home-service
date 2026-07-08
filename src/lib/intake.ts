// Guided customer intake templates for quote-first / lead services.
//
// Free-text lead forms produce low-quality leads and slow merchant
// qualification. These templates capture structured, category-specific answers
// (leak location, electrical symptom, AC fault, urgency, property type, photos)
// and compose them into both a human-readable `problem` string and the
// structured `leads.answers` object stored in Convex.
//
// Pure, framework-agnostic so the same shapes power the UI and can be tested.

export type IntakeFieldType = "select" | "text" | "textarea" | "number";

export type IntakeField = {
  key: string;
  label: string;
  type: IntakeFieldType;
  options?: string[];
  placeholder?: string;
  /** When true the field must be answered before submit. */
  required?: boolean;
};

export type IntakeTemplate = {
  id: string;
  label: string;
  description: string;
  /** Lowercase keywords matched against a place's item categories. */
  categoryKeywords: string[];
  fields: IntakeField[];
};

const URGENCY_OPTIONS = ["Emergency now", "Today", "This week", "Flexible"];
const PROPERTY_OPTIONS = ["Condo", "House", "Townhome", "Shop", "Office"];

export const intakeTemplates: IntakeTemplate[] = [
  {
    id: "plumbing_leak",
    label: "Plumbing / leak",
    description: "Leaks, drips, blockages, and small plumbing repairs.",
    categoryKeywords: ["plumb", "leak", "water", "pipe", "drain"],
    fields: [
      {
        key: "location",
        label: "Where is the problem?",
        type: "select",
        options: [
          "Kitchen sink",
          "Bathroom",
          "Toilet",
          "Ceiling",
          "Wall",
          "Water heater",
          "Outdoor / other",
        ],
        required: true,
      },
      {
        key: "waterShutOff",
        label: "Is the water shut off?",
        type: "select",
        options: ["Yes, shut off", "No", "Not sure"],
      },
      {
        key: "propertyType",
        label: "Property type",
        type: "select",
        options: PROPERTY_OPTIONS,
      },
      {
        key: "urgency",
        label: "How urgent?",
        type: "select",
        options: URGENCY_OPTIONS,
        required: true,
      },
      {
        key: "details",
        label: "Anything else?",
        type: "textarea",
        placeholder: "How long has it been leaking, size of the drip, what you already tried...",
      },
    ],
  },
  {
    id: "electrical_issue",
    label: "Electrical",
    description: "Outlets, switches, lights, breakers, and wiring issues.",
    categoryKeywords: ["electric", "wiring", "outlet", "light", "power"],
    fields: [
      {
        key: "issueType",
        label: "What is happening?",
        type: "select",
        options: [
          "Outlet not working",
          "Switch problem",
          "Light fixture",
          "Breaker keeps tripping",
          "No power in an area",
          "Sparks or burning smell",
          "Other",
        ],
        required: true,
      },
      {
        key: "propertyType",
        label: "Property type",
        type: "select",
        options: PROPERTY_OPTIONS,
      },
      {
        key: "urgency",
        label: "How urgent?",
        type: "select",
        options: URGENCY_OPTIONS,
        required: true,
      },
      {
        key: "details",
        label: "Anything else?",
        type: "textarea",
        placeholder: "Which rooms, when it started, any recent electrical work...",
      },
    ],
  },
  {
    id: "ac_repair",
    label: "AC repair",
    description: "Air conditioning that is not cooling, leaking, or noisy.",
    categoryKeywords: ["air", "ac", "aircon", "cooling", "hvac"],
    fields: [
      {
        key: "symptom",
        label: "What is the AC doing?",
        type: "select",
        options: [
          "Not cooling",
          "Leaking water",
          "Strange noise",
          "Bad smell",
          "Not turning on",
          "Other",
        ],
        required: true,
      },
      {
        key: "unitType",
        label: "Unit type",
        type: "select",
        options: ["Wall unit", "Ceiling / hanging", "4-way cassette", "Window", "Not sure"],
      },
      {
        key: "units",
        label: "How many units?",
        type: "number",
        placeholder: "1",
      },
      {
        key: "urgency",
        label: "How urgent?",
        type: "select",
        options: URGENCY_OPTIONS,
        required: true,
      },
      {
        key: "details",
        label: "Anything else?",
        type: "textarea",
        placeholder: "Room size, how old the unit is, last cleaning/service...",
      },
    ],
  },
  {
    id: "general",
    label: "Something else",
    description: "Any other home service request.",
    categoryKeywords: [],
    fields: [
      {
        key: "serviceNeeded",
        label: "What do you need?",
        type: "text",
        placeholder: "e.g. move a sofa, install a shelf, general handyman",
        required: true,
      },
      {
        key: "propertyType",
        label: "Property type",
        type: "select",
        options: PROPERTY_OPTIONS,
      },
      {
        key: "urgency",
        label: "How urgent?",
        type: "select",
        options: URGENCY_OPTIONS,
        required: true,
      },
      {
        key: "details",
        label: "Details",
        type: "textarea",
        placeholder: "Describe the job, location, access, and anything the merchant should know.",
      },
    ],
  },
];

export function getIntakeTemplate(id: string): IntakeTemplate {
  return intakeTemplates.find((template) => template.id === id) ?? intakeTemplates[3];
}

/** Choose the best template for a place based on its service categories. */
export function pickTemplateForCategories(categories: string[]): IntakeTemplate {
  const haystack = categories.join(" ").toLowerCase();
  for (const template of intakeTemplates) {
    if (template.categoryKeywords.some((keyword) => haystack.includes(keyword))) {
      return template;
    }
  }
  return getIntakeTemplate("general");
}

export type IntakeValues = Record<string, string>;

export type IntakeAnswers = {
  service?: string;
  units?: number;
  propertyType?: string;
  area?: string;
  preferredDate?: string;
  urgency?: string;
  photos?: string[];
};

export type BuiltLead = {
  problem: string;
  answers: IntakeAnswers;
};

/** List the required field keys that are still empty. */
export function missingRequiredFields(
  template: IntakeTemplate,
  values: IntakeValues
): string[] {
  return template.fields
    .filter((field) => field.required && !String(values[field.key] ?? "").trim())
    .map((field) => field.key);
}

/**
 * Compose the structured `leads.answers` object and a readable `problem`
 * string from a template + the customer's answers + uploaded photo URLs.
 */
export function buildLeadFromIntake(
  template: IntakeTemplate,
  values: IntakeValues,
  photos: string[]
): BuiltLead {
  const parts: string[] = [`[${template.label}]`];
  for (const field of template.fields) {
    const value = String(values[field.key] ?? "").trim();
    if (!value) continue;
    parts.push(`${field.label}: ${value}`);
  }
  if (photos.length > 0) {
    parts.push(`Photos: ${photos.length} attached`);
  }

  const units = Number(values.units);
  const answers: IntakeAnswers = {
    service: template.label,
    ...(values.propertyType ? { propertyType: values.propertyType } : {}),
    ...(values.urgency ? { urgency: values.urgency } : {}),
    ...(Number.isFinite(units) && units > 0 ? { units } : {}),
    ...(photos.length > 0 ? { photos } : {}),
  };

  return { problem: parts.join(" · "), answers };
}
