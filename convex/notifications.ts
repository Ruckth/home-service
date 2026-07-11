"use node";

import { Resend } from "resend";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import type { Id } from "./_generated/dataModel";

function escapeHtml(value: string) {
  return value.replace(/[&<>\"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character];
  });
}

export const processDueNotifications = internalAction({
  args: {},
  handler: async (ctx): Promise<{ processed: number; sent: number; skipped: number; failed: number }> => {
    const due: Array<{ _id: Id<"notifications"> }> = await ctx.runQuery(
      internal.notificationQueue.listDue,
      {}
    );
    let sent = 0;
    let skipped = 0;
    let failed = 0;

    for (const notification of due) {
      const claim = await ctx.runMutation(internal.notificationQueue.claim, {
        notificationId: notification._id,
      });
      if (claim.kind === "unavailable") continue;
      if (claim.kind === "skipped") {
        skipped++;
        continue;
      }
      if (claim.kind === "simulated") {
        sent++;
        continue;
      }
      if (claim.kind === "failed") {
        failed++;
        continue;
      }

      const apiKey = process.env.RESEND_API_KEY;
      const from = process.env.RESEND_FROM_EMAIL;
      if (!apiKey || !from) {
        await ctx.runMutation(internal.notificationQueue.finish, {
          notificationId: notification._id,
          status: "failed",
          detail: "RESEND_API_KEY or RESEND_FROM_EMAIL is not configured",
        });
        failed++;
        continue;
      }

      let result: { data: { id: string } | null; error: { message: string; name: string } | null };
      try {
        result = await new Resend(apiKey).emails.send({
          from,
          to: [claim.to],
          subject: claim.subject,
          text: claim.message,
          html: `<p>${escapeHtml(claim.message).replace(/\n/g, "<br />")}</p>`,
        }, {
          idempotencyKey: claim.idempotencyKey,
        });
      } catch (error) {
        await ctx.runMutation(internal.notificationQueue.finish, {
          notificationId: notification._id,
          status: "failed",
          detail: error instanceof Error ? `network failure: ${error.message}` : "network failure",
        });
        failed++;
        continue;
      }

      if (result.error) {
        await ctx.runMutation(internal.notificationQueue.finish, {
          notificationId: notification._id,
          status: "failed",
          detail: `Resend ${result.error.name}: ${result.error.message}`,
        });
        failed++;
        continue;
      }

      await ctx.runMutation(internal.notificationQueue.finish, {
        notificationId: notification._id,
        status: "sent",
        detail: `Resend email sent: ${result.data?.id ?? "accepted"}`,
      });
      sent++;
    }

    return { processed: due.length, sent, skipped, failed };
  },
});
