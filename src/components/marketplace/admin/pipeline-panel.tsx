"use client";

import { useMemo, useState, type FormEvent } from "react";
import { Banknote, CalendarCheck, CheckCircle2, QrCode, X } from "lucide-react";
import { useMutation } from "convex/react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Modal } from "@/components/ui/modal";
import { Separator } from "@/components/ui/separator";
import { api } from "../../../../convex/_generated/api";
import { formatCurrency } from "@/lib/booking";
import { createPromptPayPayload } from "@/lib/promptpay";
import { qrToSvg } from "@/lib/qr";
import {
  ActionBlock,
  ActionFeedback,
  SectionTitle,
  StagePanel,
} from "./dashboard-primitives";
import { PAYMENT_METHOD_LABELS, quoteNextAction } from "./dashboard-data";
import type { DashboardBooking, DashboardData, OpsActions, PaymentMethod } from "./types";

export function PipelinePanel({
  dashboard,
  convexReady,
  ops,
}: {
  dashboard: DashboardData;
  convexReady: boolean;
  ops: OpsActions;
}) {
  const acceptBooking = useMutation(api.marketplace.acceptBookingRequest);
  const assignJob = useMutation(api.marketplace.assignJob);
  const collectPayment = useMutation(api.marketplace.collectPayment);
  const [techName, setTechName] = useState("Somchai");
  const [payingBooking, setPayingBooking] = useState<DashboardBooking | null>(
    null
  );
  const paidBookingIds = useMemo(
    () =>
      new Set(
        dashboard.payments
          .filter((payment) => payment.status === "paid")
          .map((payment) => payment.bookingId)
      ),
    [dashboard.payments]
  );

  const nextBooking = dashboard.bookings.find(
    (booking) => booking.status === "requested"
  );
  const assignable = dashboard.bookings.find((booking) =>
    ["confirmed", "requested"].includes(booking.status)
  );
  const payable = dashboard.bookings.find(
    (booking) => booking.status === "completed" && !paidBookingIds.has(booking._id)
  );

  async function onAssign(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!convexReady || !assignable) return;
    await ops.runAction(
      assignable._id,
      "assign",
      () =>
        assignJob({
          bookingId: assignable._id as never,
          technicianName: techName,
        }),
      `${techName} → ${assignable.customerName}`
    );
  }

  return (
    <Card className="p-5">
      <SectionTitle icon={<CalendarCheck />} title="Dispatch actions" />
      <div className="mt-4 space-y-4">
        <ActionBlock
          title="Accept request"
          description={
            nextBooking
              ? `${nextBooking.customerName} · ${nextBooking.scheduledDate} ${nextBooking.arrivalWindowLabel}`
              : "No requested bookings waiting."
          }
          disabled={
            !convexReady ||
            !nextBooking ||
            (nextBooking ? ops.rowStates[nextBooking._id] === "saving" : false)
          }
          feedback={
            nextBooking ? (
              <ActionFeedback state={ops.rowStates[nextBooking._id]} />
            ) : null
          }
          onClick={() =>
            nextBooking
              ? ops.runAction(
                  nextBooking._id,
                  "accept",
                  () =>
                    acceptBooking({ bookingId: nextBooking._id as never }),
                  nextBooking.customerName
                )
              : undefined
          }
        />

        <form onSubmit={onAssign} className="rounded-lg border border-border p-3">
          <Label htmlFor="technicianName">Assign technician</Label>
          <div className="mt-2 flex gap-2">
            <Input
              id="technicianName"
              value={techName}
              onChange={(event) => setTechName(event.target.value)}
            />
            <Button
              type="submit"
              disabled={
                !convexReady ||
                !assignable ||
                (assignable ? ops.rowStates[assignable._id] === "saving" : false)
              }
            >
              Assign
            </Button>
          </div>
          <p className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
            {assignable
              ? `${assignable.customerName} · ${assignable.status}`
              : "No confirmed booking to assign."}
            {assignable ? (
              <ActionFeedback state={ops.rowStates[assignable._id]} />
            ) : null}
          </p>
        </form>

        <ActionBlock
          title="Collect payment"
          description={
            payable
              ? `${payable.customerName} · ${formatCurrency(payable.priceTotal, payable.currency)}`
              : "Complete a job before collecting payment."
          }
          disabled={
            !convexReady ||
            !payable ||
            (payable ? ops.rowStates[payable._id] === "saving" : false)
          }
          feedback={
            payable ? <ActionFeedback state={ops.rowStates[payable._id]} /> : null
          }
          onClick={() => (payable ? setPayingBooking(payable) : undefined)}
        />

        <Separator />
        <StagePanel
          compact
          icon={<CheckCircle2 />}
          title="Quotes"
          empty="No quotes yet."
          nextAction="Send a quote from any qualified lead."
          rows={dashboard.quotes.map((quote) => ({
            id: quote._id,
            title: quote.title,
            meta: `${formatCurrency(quote.total, quote.currency)} · ${quoteNextAction(quote)}`,
            status: quote.status,
            priority:
              quote.status === "sent" ||
              quote.status === "viewed" ||
              quote.status === "accepted"
                ? "high"
                : "normal",
            action: quote.token ? (
              <CopyQuoteLink token={quote.token} />
            ) : undefined,
          }))}
        />
      </div>
      {payingBooking ? (
        <PaymentCollector
          booking={payingBooking}
          promptPayId={
            dashboard.places.find(
              (place) => place._id === payingBooking.placeId
            )?.phone ?? dashboard.places[0]?.phone
          }
          convexReady={convexReady}
          ops={ops}
          collectPayment={collectPayment}
          onClose={() => setPayingBooking(null)}
        />
      ) : null}
    </Card>
  );
}

// Payment collection modal: choose method, edit amount, flag a tax invoice, and
// show a scannable PromptPay QR (generated on the client) when relevant.
function PaymentCollector({
  booking,
  promptPayId,
  convexReady,
  ops,
  collectPayment,
  onClose,
}: {
  booking: DashboardBooking;
  promptPayId?: string;
  convexReady: boolean;
  ops: OpsActions;
  collectPayment: (args: {
    bookingId: never;
    method: PaymentMethod;
    amount?: number;
    taxInvoiceRequested?: boolean;
  }) => Promise<unknown>;
  onClose: () => void;
}) {
  const [method, setMethod] = useState<PaymentMethod>("promptpay");
  const [amount, setAmount] = useState(booking.priceTotal);
  const [taxInvoice, setTaxInvoice] = useState(false);

  const saving = ops.rowStates[booking._id] === "saving";
  const canCollect = convexReady && amount > 0 && !saving;
  const showQr = method === "promptpay" && !!promptPayId && amount > 0;

  const promptPayPayload = useMemo(
    () =>
      showQr && promptPayId
        ? createPromptPayPayload(promptPayId, amount)
        : null,
    [amount, promptPayId, showQr]
  );

  async function collect() {
    if (!canCollect) return;
    await ops.runAction(
      booking._id,
      "payment",
      () =>
        collectPayment({
          bookingId: booking._id as never,
          method,
          amount,
          taxInvoiceRequested: taxInvoice,
        }),
      `${booking.customerName} · ${PAYMENT_METHOD_LABELS[method]} · ${formatCurrency(amount, booking.currency)}`
    );
    onClose();
  }

  return (
    <Modal
      onClose={onClose}
      titleId="payment-collector-title"
      className="max-h-[90vh] w-full max-w-md overflow-auto rounded-xl bg-card p-5 text-card-foreground ring-1 ring-foreground/10"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="payment-collector-title" className="text-lg font-semibold">
            Collect payment
          </h2>
          <p className="text-sm text-muted-foreground">
            {booking.customerName} · {booking.itemTitle || "Service"}
          </p>
        </div>
        <Button size="icon" variant="ghost" onClick={onClose} aria-label="Close">
          <X />
        </Button>
      </div>

        <div className="mt-4 space-y-2">
          <Label>Method</Label>
          <div className="grid grid-cols-3 gap-2">
            {(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).map(
              (option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={method === option}
                  onClick={() => setMethod(option)}
                  className={`rounded-lg border px-3 py-2 text-sm ${
                    method === option
                      ? "border-foreground bg-foreground text-background"
                      : "border-border hover:bg-muted"
                  }`}
                >
                  {PAYMENT_METHOD_LABELS[option]}
                </button>
              )
            )}
          </div>
        </div>

        <div className="mt-4 space-y-2">
          <Label htmlFor="payment-amount">Amount ({booking.currency})</Label>
          <Input
            id="payment-amount"
            type="number"
            inputMode="numeric"
            min={0}
            value={amount}
            onChange={(event) => setAmount(Number(event.target.value) || 0)}
          />
        </div>

        <label className="mt-4 flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 rounded border-border"
            checked={taxInvoice}
            onChange={(event) => setTaxInvoice(event.target.checked)}
          />
          Customer requests a tax invoice
        </label>

        {method === "promptpay" ? (
          <div className="mt-4 rounded-lg border border-border p-4 text-center">
            <div className="flex items-center justify-center gap-2 text-sm font-medium">
              <QrCode className="size-4" />
              PromptPay QR
            </div>
            {promptPayPayload ? (
              <>
                <div className="mt-3 flex justify-center">
                  <PromptPayQr payload={promptPayPayload} />
                </div>
                <p className="mt-2 text-xs text-muted-foreground">
                  Scan to pay {formatCurrency(amount, booking.currency)} · ID{" "}
                  {promptPayId}
                </p>
              </>
            ) : (
              <p className="mt-2 text-xs text-muted-foreground">
                Add a PromptPay ID (merchant phone) and amount to show a QR.
              </p>
            )}
          </div>
        ) : null}

        <div className="mt-5 flex items-center justify-end gap-2">
          <ActionFeedback state={ops.rowStates[booking._id]} />
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={collect} disabled={!canCollect}>
            <Banknote />
            Collect {formatCurrency(amount, booking.currency)}
          </Button>
        </div>
        {!convexReady ? (
          <p className="mt-3 text-xs text-muted-foreground">
            Convex is not configured, so this payment cannot be recorded.
          </p>
        ) : null}
    </Modal>
  );
}

// Renders a PromptPay EMVCo payload as a scannable QR using the dependency-free
// encoder in lib/qr. Error-correction level M matches typical PromptPay QRs.
function PromptPayQr({ payload }: { payload: string }) {
  const { size, path } = useMemo(() => qrToSvg(payload, "M"), [payload]);
  const quiet = 4;
  const dimension = size + quiet * 2;
  return (
    <svg
      viewBox={`${-quiet} ${-quiet} ${dimension} ${dimension}`}
      className="h-44 w-44"
      role="img"
      aria-label="PromptPay payment QR code"
      shapeRendering="crispEdges"
    >
      <rect
        x={-quiet}
        y={-quiet}
        width={dimension}
        height={dimension}
        fill="#ffffff"
      />
      <path d={path} fill="#000000" />
    </svg>
  );
}

function CopyQuoteLink({ token }: { token: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      size="sm"
      variant="outline"
      onClick={async () => {
        const url =
          typeof window !== "undefined"
            ? `${window.location.origin}/quote/${token}`
            : `/quote/${token}`;
        try {
          await navigator.clipboard.writeText(url);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          setCopied(false);
        }
      }}
    >
      {copied ? "Link copied" : "Copy quote link"}
    </Button>
  );
}
