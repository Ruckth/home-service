"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { CheckCircle2, MessageCircle, Send, X } from "lucide-react";
import { useMutation } from "convex/react";
import { type FunctionArgs } from "convex/server";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api } from "../../../../convex/_generated/api";
import { type Attribution } from "@/lib/attribution";
import { type Place } from "@/lib/demo-data";

type CreateLead = (
  args: FunctionArgs<typeof api.marketplace.createLead>
) => Promise<unknown>;

type FloatingLeadChatProps = {
  place: Place;
  convexReady: boolean;
  attribution?: Attribution;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
};

type ChatStep = "request" | "name" | "contact" | "saving" | "sent";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "textarea:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

function focusableWithin(container: HTMLElement | null): HTMLElement[] {
  if (!container) return [];
  return Array.from(
    container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
  ).filter((element) => element.offsetParent !== null || element === document.activeElement);
}

export function FloatingLeadChat(props: FloatingLeadChatProps) {
  return props.convexReady ? (
    <ConnectedFloatingLeadChat {...props} />
  ) : (
    <FloatingLeadChatContent {...props} />
  );
}

function ConnectedFloatingLeadChat(props: FloatingLeadChatProps) {
  const createLead = useMutation(api.marketplace.createLead);

  return <FloatingLeadChatContent {...props} createLead={createLead} />;
}

function FloatingLeadChatContent({
  place,
  convexReady,
  attribution,
  isOpen,
  onOpenChange,
  createLead,
}: FloatingLeadChatProps & { createLead?: CreateLead }) {
  const titleId = useId();
  const panelRef = useRef<HTMLElement>(null);
  const requestInputRef = useRef<HTMLTextAreaElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  const closeRef = useRef<() => void>(() => undefined);
  const [step, setStep] = useState<ChatStep>("request");
  const [request, setRequest] = useState("");
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [error, setError] = useState<string | null>(null);

  const reset = useCallback(() => {
    setStep("request");
    setRequest("");
    setName("");
    setContact("");
    setError(null);
  }, []);

  const close = useCallback(() => {
    reset();
    onOpenChange(false);
  }, [onOpenChange, reset]);

  useEffect(() => {
    closeRef.current = close;
  }, [close]);

  useEffect(() => {
    if (!isOpen) return;

    previouslyFocusedRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusFrame = window.requestAnimationFrame(() => {
      requestInputRef.current?.focus();
    });
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab") return;

      const focusable = focusableWithin(panelRef.current);
      if (focusable.length === 0) {
        event.preventDefault();
        panelRef.current?.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === panelRef.current)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.removeEventListener("keydown", onKeyDown, true);
      document.body.style.overflow = previousOverflow;
      previouslyFocusedRef.current?.focus();
    };
  }, [isOpen]);

  function nextFromRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!request.trim()) {
      setError("Tell us what you need help with.");
      return;
    }
    setError(null);
    setStep("name");
  }

  function nextFromName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim()) {
      setError("Please add your name.");
      return;
    }
    setError(null);
    setStep("contact");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!contact.trim()) {
      setError("Please add a way for the merchant to reach you.");
      return;
    }

    setError(null);
    setStep("saving");
    if (!convexReady || !place._id) {
      setStep("sent");
      return;
    }
    if (!createLead) {
      setError("Chat is not ready yet. Please try again.");
      setStep("contact");
      return;
    }

    try {
      await createLead({
        placeId: place._id as never,
        customerName: name.trim(),
        customerContact: contact.trim(),
        contactChannel: "form",
        problem: request.trim(),
        ...(attribution ? { attribution } : {}),
      });
      setStep("sent");
    } catch {
      setError("Could not send your request. Please try again.");
      setStep("contact");
    }
  }

  if (!isOpen) {
    return (
      <Button
        type="button"
        size="icon-lg"
        aria-label={`Chat with ${place.name}`}
        className="fixed bottom-5 right-5 z-40 size-14 rounded-full bg-black text-white shadow-xl hover:bg-black/80"
        onClick={() => onOpenChange(true)}
      >
        <MessageCircle className="size-6" />
      </Button>
    );
  }

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex bg-black/45 sm:items-end sm:justify-end sm:bg-transparent sm:p-5"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <section
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="flex h-[100dvh] w-full flex-col bg-background shadow-2xl outline-none sm:h-[min(78dvh,720px)] sm:w-[420px] sm:rounded-2xl sm:border sm:border-border"
      >
        <header className="flex items-center justify-between border-b border-border px-5 py-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
              Message {place.name}
            </p>
            <h2 id={titleId} className="mt-1 text-lg font-semibold">
              How can we help?
            </h2>
          </div>
          <Button type="button" variant="ghost" size="icon" aria-label="Close chat" onClick={close}>
            <X />
          </Button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-6">
          <ChatBubble>
            Hi — send a short request and {place.name} will get back to you.
          </ChatBubble>

          {step === "request" ? (
            <form onSubmit={nextFromRequest} className="mt-5 space-y-3">
              <Label htmlFor="chat-request">What do you need?</Label>
              <Textarea
                ref={requestInputRef}
                id="chat-request"
                value={request}
                rows={5}
                placeholder="For example: AC cleaning for two units this weekend"
                aria-invalid={Boolean(error)}
                onChange={(event) => {
                  setRequest(event.target.value);
                  setError(null);
                }}
              />
              <ChatSubmit label="Continue" />
            </form>
          ) : null}

          {step === "name" ? (
            <>
              <CustomerBubble>{request}</CustomerBubble>
              <ChatBubble>Thanks. What name should we use?</ChatBubble>
              <form onSubmit={nextFromName} className="mt-5 space-y-3">
                <Label htmlFor="chat-name">Your name</Label>
                <Input
                  autoFocus
                  id="chat-name"
                  value={name}
                  placeholder="Your name"
                  aria-invalid={Boolean(error)}
                  onChange={(event) => {
                    setName(event.target.value);
                    setError(null);
                  }}
                />
                <ChatSubmit label="Continue" />
              </form>
            </>
          ) : null}

          {step === "contact" || step === "saving" ? (
            <>
              <CustomerBubble>{request}</CustomerBubble>
              <CustomerBubble>{name}</CustomerBubble>
              <ChatBubble>What is the best way for the merchant to reply?</ChatBubble>
              <form onSubmit={submit} className="mt-5 space-y-3">
                <Label htmlFor="chat-contact">Phone, LINE ID, or email</Label>
                <Input
                  autoFocus
                  id="chat-contact"
                  value={contact}
                  placeholder="Your contact details"
                  aria-invalid={Boolean(error)}
                  disabled={step === "saving"}
                  onChange={(event) => {
                    setContact(event.target.value);
                    setError(null);
                  }}
                />
                <ChatSubmit label={step === "saving" ? "Sending..." : "Send request"} disabled={step === "saving"} />
              </form>
            </>
          ) : null}

          {step === "sent" ? (
            <div className="mt-5 rounded-xl border border-border bg-muted/40 p-4">
              <div className="flex items-center gap-2 text-emerald-700">
                <CheckCircle2 className="size-5" />
                <p className="font-semibold">Request sent</p>
              </div>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">
                {convexReady
                  ? `${place.name} has your details and will reply using the contact you provided.`
                  : "Demo preview: with Convex running, this request would be sent to the merchant."}
              </p>
              <Button type="button" variant="outline" className="mt-4" onClick={close}>
                Close chat
              </Button>
            </div>
          ) : null}

          {error ? <p className="mt-3 text-sm text-destructive">{error}</p> : null}
        </div>
      </section>
    </div>,
    document.body
  );
}

function ChatBubble({ children }: { children: ReactNode }) {
  return (
    <p className="max-w-[85%] rounded-2xl rounded-tl-sm bg-muted px-4 py-3 text-sm leading-6 text-foreground">
      {children}
    </p>
  );
}

function CustomerBubble({ children }: { children: string }) {
  return (
    <p className="ml-auto mt-3 max-w-[85%] rounded-2xl rounded-tr-sm bg-black px-4 py-3 text-sm leading-6 text-white">
      {children}
    </p>
  );
}

function ChatSubmit({ label, disabled = false }: { label: string; disabled?: boolean }) {
  return (
    <Button
      type="submit"
      disabled={disabled}
      className="w-full bg-yellow-400 font-semibold text-black hover:bg-yellow-300"
    >
      {label}
      <Send />
    </Button>
  );
}
