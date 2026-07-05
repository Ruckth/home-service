import { PlacePage } from "@/components/marketplace/place-page";

export default async function Page({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  return <PlacePage slug={slug} />;
}
