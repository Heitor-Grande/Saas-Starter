import { SectionHeader } from "@/components/ui/SectionHeader";

export default function DashboardPage() {
  return (
    <div className="audit-page">
      <SectionHeader
        eyebrow="Dashboard"
        title="Visão Geral"
        description="Visão geral das informações da organização."
      />
    </div>
  );
}
