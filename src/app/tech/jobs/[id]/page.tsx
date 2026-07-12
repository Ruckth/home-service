import { connection } from "next/server";
import { TechJobPage } from "@/components/marketplace/tech-job-page";
import {
  DemoSurfaceGuard,
  demoOpsMetadata,
} from "@/components/marketplace/demo-surface";

export const metadata = {
  title: "Technician job",
  ...demoOpsMetadata,
};

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await connection();
  const { id } = await params;
  return (
    <DemoSurfaceGuard>
      <TechJobPage jobId={id} />
    </DemoSurfaceGuard>
  );
}
