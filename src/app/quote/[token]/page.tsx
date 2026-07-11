import { QuotePage } from "@/components/marketplace/quote-page";

export default async function Page({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <QuotePage token={token} />;
}
