import { TechJobPage } from "@/components/marketplace/tech-job-page";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <TechJobPage jobId={id} />;
}
