import { createRouteHandler } from "uploadthing/next";

import { isUploadThingConfigured } from "@/lib/env.server";
import { uploadRouter } from "./core";

const handlers = createRouteHandler({
  router: uploadRouter,
});

function unavailable() {
  return Response.json(
    { error: "Image uploads are not configured." },
    { status: 503 }
  );
}

export const GET = isUploadThingConfigured ? handlers.GET : unavailable;
export const POST = isUploadThingConfigured ? handlers.POST : unavailable;
