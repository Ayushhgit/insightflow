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
      title="There's no page at this address"
      description="The link may be old or mistyped. Pick a report from the menu, or start from the overview."
      action={
        <Button asChild>
          <Link to={href("/overview")}>Go to overview</Link>
        </Button>
      }
    />
  );
}
