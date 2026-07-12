import type { Metadata } from "next";
import { ReviewPage } from "@/components/marketplace/review-page";

export const metadata: Metadata = {
  title: "Review",
  robots: { index: false, follow: false },
};

export default async function Page({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <ReviewPage token={token} />;
}
