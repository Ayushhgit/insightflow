import { useMemo } from "react";
import { Bot } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { CopyButton } from "@/components/common/CopyButton";
import type { Project } from "@/api/types";
import { agentPrompt, appAgentPrompt, trackerOrigin } from "./agentPrompt";

/** "Let your AI agent set it up": opens a ready-made prompt to paste into a coding agent. */
export function AgentSetup({ project }: { project: Project }) {
  const isApp = project.kind === "app";
  const prompt = useMemo(() => {
    const common = { publicKey: project.public_key, origin: trackerOrigin(project.snippet, window.location.origin) };
    return isApp ? appAgentPrompt({ ...common, name: project.name, appId: project.domain }) : agentPrompt({ ...common, domain: project.domain });
  }, [project, isApp]);

  return (
    <Card className="@container">
      <CardHeader className="flex-col items-start gap-3 @lg:flex-row @lg:items-center">
        <div className="flex-1">
          <CardTitle className="text-[17px]">Let your coding agent set it up</CardTitle>
          <CardDescription className="text-[14px]">
            Using Claude Code, Cursor, Codex or another AI agent? Paste one prompt into it in your {isApp ? "app" : "site"}’s code, and it{" "}
            {isApp ? "picks the SDK that fits your framework and sets it up." : "adds InsightFlow in the right place for your framework."}
          </CardDescription>
        </div>
        <Dialog>
          <DialogTrigger asChild>
            <Button>
              <Bot /> Get the prompt
            </Button>
          </DialogTrigger>
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle className="text-[17px]">Prompt for your coding agent</DialogTitle>
              <DialogDescription className="text-[14px]">
                Copy it, paste it into your agent while it’s open in your {isApp ? "app" : "website"}’s project, and let it run. Then{" "}
                {isApp ? "open the app and come back here to check sessions arrive." : "deploy your site and come back here to check visits arrive."}
              </DialogDescription>
            </DialogHeader>
            <pre
              className="max-h-[46vh] overflow-y-auto whitespace-pre-wrap break-words rounded-lg border bg-muted/40 p-3 font-mono text-[12px] leading-relaxed"
              tabIndex={0}
              aria-label="Prompt text"
            >
              {prompt}
            </pre>
            <DialogFooter>
              <CopyButton text={prompt} label="Copy prompt" variant="default" size="default" />
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </CardHeader>
      <CardContent className="pt-0">
        <p className="text-[13px] text-muted-foreground">
          The prompt contains only this {isApp ? "app" : "site"}’s public key, so it’s safe to paste anywhere. Prefer doing it yourself?{" "}
          {isApp ? "Follow the steps below." : "Use the snippet below."}
        </p>
      </CardContent>
    </Card>
  );
}
