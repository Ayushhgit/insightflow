import { useSearchParams } from "react-router-dom";
import { Building2, CreditCard, FolderCog, UserRound, Users } from "lucide-react";
import { PageHeader } from "@/components/common/PageHeader";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useWorkspace } from "@/hooks/useWorkspace";
import { ProjectTab } from "./ProjectTab";
import { AccountTab, BillingTab, OrganizationTab, TeamTab } from "./OrgTabs";

const TABS = ["project", "team", "organization", "account", "billing"] as const;
type Tab = (typeof TABS)[number];

export default function SettingsPage() {
  const [params, setParams] = useSearchParams();
  const { project, organizations, orgId } = useWorkspace();
  const tab: Tab = (TABS as readonly string[]).includes(params.get("tab") ?? "") ? (params.get("tab") as Tab) : "project";
  const orgName = organizations.find((o) => o.id === orgId)?.name;

  return (
    <div>
      <PageHeader
        title="Settings"
        description={
          tab === "project" ? (project ? `Project: ${project.name}` : "No project selected") : tab === "account" ? "Your personal account" : `Organization: ${orgName ?? "—"}`
        }
      />
      <Tabs
        value={tab}
        onValueChange={(v) =>
          setParams((p) => {
            const n = new URLSearchParams(p);
            n.set("tab", v);
            return n;
          })
        }
      >
        <TabsList>
          <TabsTrigger value="project">
            <FolderCog /> Project
          </TabsTrigger>
          <TabsTrigger value="team">
            <Users /> Team
          </TabsTrigger>
          <TabsTrigger value="organization">
            <Building2 /> Organization
          </TabsTrigger>
          <TabsTrigger value="account">
            <UserRound /> Account
          </TabsTrigger>
          <TabsTrigger value="billing">
            <CreditCard /> Billing
          </TabsTrigger>
        </TabsList>
        <TabsContent value="project">
          <ProjectTab />
        </TabsContent>
        <TabsContent value="team">
          <TeamTab />
        </TabsContent>
        <TabsContent value="organization">
          <OrganizationTab />
        </TabsContent>
        <TabsContent value="account">
          <AccountTab />
        </TabsContent>
        <TabsContent value="billing">
          <BillingTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}
