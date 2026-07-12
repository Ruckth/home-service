import type { Metadata } from "next";
import { BookAgainPage } from "@/components/marketplace/book-again-page";

export const metadata: Metadata = {
  title: "Book again",
  robots: { index: false, follow: false },
};

export default async function Page({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <BookAgainPage token={token} />;
}
