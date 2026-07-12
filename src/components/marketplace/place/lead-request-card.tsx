"use client";

import { useMemo, useState, type FormEvent } from "react";
import {
  CheckCircle2,
  MessageSquare,
  Phone,
} from "lucide-react";
import { useMutation } from "convex/react";
import { type FunctionArgs } from "convex/server";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api } from "../../../../convex/_generated/api";
import { type Attribution } from "@/lib/attribution";
import { type Place } from "@/lib/demo-data";
import { CustomerPhotoField } from "@/components/marketplace/customer-photo-field";
import {
  buildLeadFromIntake,
  getIntakeTemplate,
  intakeTemplates,
  missingRequiredFields,
  pickTemplateForCategories,
  type IntakeField,
  type IntakeValues,
} from "@/lib/intake";

type LeadChannel = "phone" | "line" | "facebook" | "email";

type LeadCardProps = {
  place: Place;
  convexReady: boolean;
  attribution?: Attribution;
  variant?: "primary" | "secondary";
};

type CreateLead = (args: FunctionArgs<typeof api.marketplace.createLead>) => Promise<unknown>;

export function LeadCard(props: LeadCardProps) {
  return props.convexReady ? <ConnectedLeadCard {...props} /> : <LeadCardContent {...props} />;
}

function ConnectedLeadCard(props: LeadCardProps) {
  const createLead = useMutation(api.marketplace.createLead);

  return <LeadCardContent {...props} createLead={createLead} />;
}

function LeadCardContent({
  place,
  convexReady,
  attribution,
  variant = "primary",
  createLead,
}: LeadCardProps & {
  createLead?: CreateLead;
}) {
  const categories = useMemo(
    () => place.items.map((item) => item.category),
    [place.items]
  );
  const defaultTemplate = useMemo(
    () => pickTemplateForCategories(categories),
    [categories]
  );

  const [templateId, setTemplateId] = useState(defaultTemplate.id);
  const template = getIntakeTemplate(templateId);
  const [values, setValues] = useState<IntakeValues>({});
  const [photos, setPhotos] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [preferredTime, setPreferredTime] = useState("");
  const [channel, setChannel] = useState<LeadChannel>("line");
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">(
    "idle"
  );
  const [savedRef, setSavedRef] = useState<string | null>(null);
  const [invalid, setInvalid] = useState<string[]>([]);
  const isSecondary = variant === "secondary";

  function setValue(key: string, value: string) {
    setValues((current) => ({ ...current, [key]: value }));
    setStatus("idle");
    setInvalid((current) => current.filter((k) => k !== key));
  }

  function switchTemplate(id: string) {
    setTemplateId(id);
    setValues({});
    setInvalid([]);
    setStatus("idle");
  }

  function resetForm() {
    setValues({});
    setPhotos([]);
    setName("");
    setContact("");
    setPreferredTime("");
    setStatus("idle");
    setSavedRef(null);
    setInvalid([]);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const missing = missingRequiredFields(template, values);
    const missingContact = [
      ...(name.trim() ? [] : ["_name"]),
      ...(contact.trim() ? [] : ["_contact"]),
    ];
    if (missing.length > 0 || missingContact.length > 0) {
      setInvalid([...missing, ...missingContact]);
      setStatus("error");
      return;
    }

    const { problem, answers } = buildLeadFromIntake(template, values, photos);

    // Demo mode: no backend, so preview the confirmation without persistence.
    if (!convexReady || !place._id) {
      setSavedRef("demo-preview");
      setStatus("saved");
      return;
    }

    if (!createLead) {
      setStatus("error");
      return;
    }

    setStatus("saving");
    try {
      const leadId = await createLead({
        placeId: place._id as never,
        customerName: name.trim(),
        customerContact: contact.trim(),
        contactChannel: channel,
        problem,
        ...(preferredTime.trim() ? { preferredTime: preferredTime.trim() } : {}),
        answers,
        ...(attribution ? { attribution } : {}),
      });
      setSavedRef(String(leadId));
      setStatus("saved");
    } catch {
      setStatus("error");
    }
  }

  if (status === "saved") {
    return (
      <LeadConfirmation
        place={place}
        requestRef={savedRef}
        channel={channel}
        convexReady={convexReady}
        photoCount={photos.length}
        onReset={resetForm}
      />
    );
  }

  return (
    <Card className="h-fit p-5">
      <div className="flex items-center gap-2">
        <MessageSquare className="size-5" />
        <h2 className="text-xl font-semibold">
          {isSecondary ? "Or request a custom quote" : "Request a quote"}
        </h2>
      </div>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">
        Answer a few quick questions so the merchant can price and schedule
        faster. Add photos if you have them.
      </p>

      <form onSubmit={onSubmit} className="mt-5 space-y-4">
        <div className="space-y-2">
          <Label>What do you need?</Label>
          <div className="flex flex-wrap gap-2">
            {intakeTemplates.map((option) => (
              <Button
                key={option.id}
                type="button"
                size="sm"
                variant={option.id === templateId ? "default" : "outline"}
                onClick={() => switchTemplate(option.id)}
              >
                {option.label}
              </Button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{template.description}</p>
        </div>

        {template.fields.map((field) => (
          <IntakeFieldInput
            key={field.key}
            field={field}
            value={values[field.key] ?? ""}
            invalid={invalid.includes(field.key)}
            onChange={(value) => setValue(field.key, value)}
          />
        ))}

        <CustomerPhotoField value={photos} onChange={setPhotos} />

        <div className="space-y-2">
          <Label htmlFor="lead-name">Name</Label>
          <Input
            id="lead-name"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setInvalid((current) => current.filter((k) => k !== "_name"));
            }}
            placeholder="Your name"
            aria-invalid={invalid.includes("_name")}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="lead-contact">Contact</Label>
          <Input
            id="lead-contact"
            value={contact}
            onChange={(event) => {
              setContact(event.target.value);
              setInvalid((current) => current.filter((k) => k !== "_contact"));
            }}
            placeholder="LINE ID, phone, or email"
            aria-invalid={invalid.includes("_contact")}
          />
        </div>
        <div className="space-y-2">
          <Label>Preferred channel</Label>
          <div className="grid grid-cols-2 gap-2">
            {(["line", "phone", "facebook", "email"] as LeadChannel[]).map(
              (value) => (
                <Button
                  key={value}
                  type="button"
                  variant={channel === value ? "default" : "outline"}
                  onClick={() => setChannel(value)}
                >
                  {value}
                </Button>
              )
            )}
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="lead-preferred-time">Preferred time</Label>
          <Input
            id="lead-preferred-time"
            value={preferredTime}
            onChange={(event) => setPreferredTime(event.target.value)}
            placeholder="Tomorrow morning, weekend, after 6pm..."
          />
        </div>

        <Button type="submit" className="w-full" disabled={status === "saving"}>
          {status === "saving" ? "Saving..." : "Send request"}
        </Button>
        {status === "error" && invalid.length > 0 ? (
          <p className="text-sm text-destructive">
            Please complete the highlighted required fields.
          </p>
        ) : null}
        {status === "error" && invalid.length === 0 ? (
          <p className="text-sm text-destructive">
            Could not send this request. Please try again.
          </p>
        ) : null}
        {!convexReady ? (
          <p className="text-xs text-muted-foreground">
            Demo mode: this request is previewed but not saved. Run `pnpm exec
            convex dev` to enable real lead capture.
          </p>
        ) : null}
      </form>
    </Card>
  );
}

function IntakeFieldInput({
  field,
  value,
  invalid,
  onChange,
}: {
  field: IntakeField;
  value: string;
  invalid: boolean;
  onChange: (value: string) => void;
}) {
  const id = `intake-${field.key}`;
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>
        {field.label}
        {field.required ? <span className="text-destructive"> *</span> : null}
      </Label>
      {field.type === "select" ? (
        <select
          id={id}
          value={value}
          aria-invalid={invalid}
          onChange={(event) => onChange(event.target.value)}
          className="h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive"
        >
          <option value="">Select...</option>
          {(field.options ?? []).map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      ) : field.type === "textarea" ? (
        <Textarea
          id={id}
          value={value}
          rows={3}
          placeholder={field.placeholder}
          aria-invalid={invalid}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : (
        <Input
          id={id}
          type={field.type === "number" ? "number" : "text"}
          inputMode={field.type === "number" ? "numeric" : undefined}
          value={value}
          placeholder={field.placeholder}
          aria-invalid={invalid}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </div>
  );
}

function LeadConfirmation({
  place,
  requestRef,
  channel,
  convexReady,
  photoCount,
  onReset,
}: {
  place: Place;
  requestRef: string | null;
  channel: LeadChannel;
  convexReady: boolean;
  photoCount: number;
  onReset: () => void;
}) {
  const shortRef =
    requestRef && requestRef !== "demo-preview"
      ? requestRef.slice(-6).toUpperCase()
      : "PREVIEW";

  return (
    <Card className="h-fit p-5">
      <div className="flex items-center gap-2 text-emerald-600">
        <CheckCircle2 className="size-5" />
        <h2 className="text-xl font-semibold">Request sent</h2>
      </div>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">
        {convexReady
          ? `Thanks. ${place.name} has your request and will follow up on ${channel}.`
          : `Demo preview. With Convex running, ${place.name} would receive this request and follow up on ${channel}.`}
      </p>

      <div className="mt-4 rounded-lg border border-border p-4">
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm text-muted-foreground">Request reference</span>
          <Badge variant="secondary">#{shortRef}</Badge>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          Keep this reference if you follow up on {channel}.
          {photoCount > 0 ? ` ${photoCount} photo(s) attached.` : ""}
        </p>
      </div>

      <div className="mt-4">
        <p className="text-sm font-medium">What happens next</p>
        <ol className="mt-2 space-y-2 text-sm text-muted-foreground">
          <li className="flex gap-2">
            <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary text-[11px] font-semibold text-primary-foreground">
              1
            </span>
            The merchant reviews your details and photos.
          </li>
          <li className="flex gap-2">
            <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary text-[11px] font-semibold text-primary-foreground">
              2
            </span>
            You get a quote or scheduling reply on {channel}, usually same day.
          </li>
          <li className="flex gap-2">
            <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary text-[11px] font-semibold text-primary-foreground">
              3
            </span>
            After confirming, you receive reminders before the visit.
          </li>
        </ol>
      </div>

      <div className="mt-5 flex flex-wrap gap-2">
        {place.lineUrl ? (
          <Button asChild variant="outline">
            <a href={place.lineUrl} target="_blank" rel="noreferrer">
              <MessageSquare />
              Message on LINE
            </a>
          </Button>
        ) : null}
        {place.phone ? (
          <Button asChild variant="outline">
            <a href={`tel:${place.phone}`}>
              <Phone />
              Call {place.phone}
            </a>
          </Button>
        ) : null}
        <Button type="button" variant="ghost" onClick={onReset}>
          Send another request
        </Button>
      </div>
    </Card>
  );
}
