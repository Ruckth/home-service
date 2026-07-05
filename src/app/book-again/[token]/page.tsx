import { BookAgainPage } from "@/components/marketplace/book-again-page";

export default async function Page({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <BookAgainPage token={token} />;
}
