import { connection } from "next/server";
import { AdminDashboard } from "@/components/marketplace/admin-dashboard";
import {
  DemoSurfaceGuard,
  demoOpsMetadata,
} from "@/components/marketplace/demo-surface";

export const metadata = {
  title: "Operations console",
  ...demoOpsMetadata,
};

export default async function Page() {
  await connection();
  return (
    <DemoSurfaceGuard>
      <AdminDashboard />
    </DemoSurfaceGuard>
  );
}
