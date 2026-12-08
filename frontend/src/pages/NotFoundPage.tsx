import { Link } from "react-router-dom";
import { Compass } from "lucide-react";
import { EmptyState } from "@/components/common/StateViews";
import { Button } from "@/components/ui/button";
import { useWorkspace } from "@/hooks/useWorkspace";

export default function NotFoundPage() {
  const { href } = useWorkspace();
  return (
    <EmptyState
      icon={<Compass />}
      title="Page not found"
      description="This page doesn't exist in InsightFlow."
      action={
        <Button asChild size="sm">
          <Link to={href("/overview")}>Go to Overview</Link>
        </Button>
      }
    />
  );
}
