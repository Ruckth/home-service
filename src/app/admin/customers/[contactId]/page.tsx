import { connection } from "next/server";

import { CustomerPassportPage } from "@/components/marketplace/customer-passport-page";
import {
  DemoSurfaceGuard,
  demoOpsMetadata,
} from "@/components/marketplace/demo-surface";

export const metadata = {
  title: "Customer Passport",
  ...demoOpsMetadata,
};

export default async function Page({
  params,
}: {
  params: Promise<{ contactId: string }>;
}) {
  await connection();
  const { contactId } = await params;
  return (
    <DemoSurfaceGuard>
      <CustomerPassportPage contactId={contactId} />
    </DemoSurfaceGuard>
  );
}
