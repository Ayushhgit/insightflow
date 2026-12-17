import { useState } from "react";
import { ExternalLink } from "lucide-react";
import { CodeBlock } from "@/components/common/CopyButton";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FRAMEWORKS, type Framework, type InstallInput } from "./frameworks";

function Steps({ framework, input }: { framework: Framework; input: InstallInput }) {
  return (
    <ol className="space-y-6">
      {framework.steps(input).map((s, i) => (
        <li key={s.title} className="grid grid-cols-[24px_minmax(0,1fr)] gap-x-3">
          <span
            className="flex size-6 items-center justify-center rounded-full bg-secondary text-[12.5px] font-semibold tabular-nums text-muted-foreground"
            aria-hidden
          >
            {i + 1}
          </span>
          <div className="min-w-0 space-y-2.5">
            <div>
              <h4 className="pt-0.5 text-[14px] font-medium leading-snug">{s.title}</h4>
              {s.text && <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{s.text}</p>}
            </div>
            {s.code?.map((c) => (
              <CodeBlock key={c.label} label={c.label} code={c.code} />
            ))}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** "Add the SDK": pick what the app is built with, follow the steps. */
export function AppInstall({ name, ...input }: InstallInput & { name: string }) {
  const [framework, setFramework] = useState<Framework["id"]>("react-native");
  return (
    <Card>
      <CardHeader className="flex-col items-start gap-1">
        <CardTitle className="text-[17px]">Add InsightFlow to {name}</CardTitle>
        <CardDescription className="text-[14px]">What is your app built with?</CardDescription>
      </CardHeader>
      <CardContent>
        <Tabs value={framework} onValueChange={(v) => setFramework(v as Framework["id"])}>
          <TabsList className="h-auto flex-wrap" aria-label="Framework">
            {FRAMEWORKS.map((f) => (
              <TabsTrigger key={f.id} value={f.id} title={f.name}>
                {f.label}
              </TabsTrigger>
            ))}
          </TabsList>
          {FRAMEWORKS.map((f) => (
            <TabsContent key={f.id} value={f.id} className="mt-5">
              <Steps framework={f} input={input} />
              <p className="mt-6 border-t pt-4 text-[13px] leading-relaxed text-muted-foreground">
                What people type is hidden by default.{f.id !== "other" && <> To hide anything else, {f.mask}.</>}{" "}
                <a href={f.guide} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                  Full guide <ExternalLink className="size-3.5" aria-label="opens in a new tab" />
                </a>
              </p>
            </TabsContent>
          ))}
        </Tabs>
      </CardContent>
    </Card>
  );
}
