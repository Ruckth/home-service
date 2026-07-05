import { ReviewPage } from "@/components/marketplace/review-page";

export default async function Page({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <ReviewPage token={token} />;
}
