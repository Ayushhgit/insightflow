import { useMemo } from "react";
import { Bot } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { CopyButton } from "@/components/common/CopyButton";
import { agentPrompt, trackerOrigin } from "./agentPrompt";

/** "Let your AI agent set it up": opens a ready-made prompt to paste into a coding agent. */
export function AgentSetup({ domain, publicKey, snippet }: { domain: string; publicKey: string; snippet?: string }) {
  const prompt = useMemo(
    () => agentPrompt({ domain, publicKey, origin: trackerOrigin(snippet, window.location.origin) }),
    [domain, publicKey, snippet],
  );

  return (
    <Card>
      <CardHeader className="flex-col items-start gap-3 sm:flex-row sm:items-center">
        <div className="flex-1">
          <CardTitle className="text-[17px]">Let your coding agent set it up</CardTitle>
          <CardDescription className="text-[14px]">
            Using Claude Code, Cursor, Codex or another AI agent? Paste one prompt into it in your site’s code, and it adds InsightFlow in the
            right place for your framework.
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
                Copy it, paste it into your agent while it’s open in your website’s project, and let it run. Then deploy your site and come back
                here to check visits arrive.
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
          The prompt contains only this site’s public key, so it’s safe to paste anywhere. Prefer doing it yourself? Use the snippet below.
        </p>
      </CardContent>
    </Card>
  );
}
