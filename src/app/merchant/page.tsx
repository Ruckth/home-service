import { connection } from "next/server";
import { MerchantPage } from "@/components/marketplace/merchant-page";
import {
  DemoSurfaceGuard,
  demoOpsMetadata,
} from "@/components/marketplace/demo-surface";

export const metadata = {
  title: "Post a service",
  ...demoOpsMetadata,
};

export default async function Page() {
  await connection();
  return (
    <DemoSurfaceGuard>
      <MerchantPage />
    </DemoSurfaceGuard>
  );
}
