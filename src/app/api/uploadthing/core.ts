import { createUploadthing, type FileRouter } from "uploadthing/next";

const f = createUploadthing();

export const uploadRouter = {
  merchantImage: f({
    image: {
      maxFileCount: 8,
      maxFileSize: "8MB",
    },
  })
    .middleware(async () => {
      return { uploadedBy: "merchant" };
    })
    .onUploadComplete(async ({ file, metadata }) => {
      return {
        key: file.key,
        name: file.name,
        uploadedBy: metadata.uploadedBy,
        url: file.ufsUrl,
      };
    }),
} satisfies FileRouter;

export type OurFileRouter = typeof uploadRouter;
