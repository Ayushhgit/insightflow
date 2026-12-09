/**
 * AI analyst proxy. The dashboard runs the agent loop: it sends the conversation here, this route adds the fixed
 * system prompt and tool list and calls Claude with the server's key, and the dashboard executes any tool calls
 * locally against the project's data. Without ANTHROPIC_API_KEY the dashboard uses its rules engine instead.
 */
import Anthropic from "@anthropic-ai/sdk";
import { AI_MODEL, AI_SYSTEM, AI_TOOLS } from "../../shared/ai";
import { currentUser, requireProject } from "../auth";
import { HttpError, json, readJson, reqStr } from "../http";
import { projectStub } from "../projects-cache";
import type { Router } from "../router";

const AI_CALLS_PER_DAY = 300;

function apiKey(env: Env): string | null {
  const k = (env as unknown as Record<string, unknown>).ANTHROPIC_API_KEY;
  return typeof k === "string" && k.length > 10 ? k : null;
}

export function aiRoutes(r: Router) {
  r.get("/api/ai/status", async ({ req, env }) => {
    await currentUser(req, env);
    const on = !!apiKey(env);
    return json({ llm: on, model: on ? AI_MODEL : null });
  });

  r.post("/api/ai/messages", async ({ req, env }) => {
    const user = await currentUser(req, env);
    const body = await readJson(req, 2 * 1024 * 1024);
    const project = await requireProject(env, user.id, reqStr(body, "project_id", 1, 64));
    const key = apiKey(env);
    if (!key) throw new HttpError(404, "AI model not configured");
    const messages = body.messages;
    if (!Array.isArray(messages) || messages.length < 1 || messages.length > 40) throw new HttpError(422, "messages: 1 to 40 messages required");
    for (const m of messages) {
      if (!m || typeof m !== "object" || !["user", "assistant"].includes((m as { role?: string }).role ?? "")) {
        throw new HttpError(422, "messages: each message needs role user or assistant");
      }
    }
    if (!(await projectStub(env, project.id).aiCall(AI_CALLS_PER_DAY))) {
      throw new HttpError(429, "Daily AI question limit reached for this project");
    }

    const client = new Anthropic({ apiKey: key });
    try {
      const response = await client.beta.messages.create({
        model: AI_MODEL,
        max_tokens: 16000,
        system: AI_SYSTEM,
        tools: AI_TOOLS as Anthropic.Beta.BetaTool[],
        messages: messages as Anthropic.Beta.BetaMessageParam[],
        output_config: { effort: "medium" },
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
      });
      return json({
        id: response.id,
        model: response.model,
        content: response.content,
        stop_reason: response.stop_reason,
        stop_details: response.stop_details ?? null,
      });
    } catch (e) {
      if (e instanceof Anthropic.RateLimitError) throw new HttpError(429, "The AI provider is rate limiting requests; try again shortly");
      if (e instanceof Anthropic.AuthenticationError) throw new HttpError(502, "The AI provider rejected the server's API key");
      if (e instanceof Anthropic.BadRequestError) throw new HttpError(502, `AI request rejected: ${e.message}`);
      if (e instanceof Anthropic.APIError) throw new HttpError(502, `AI provider error (${e.status ?? "network"})`);
      throw e;
    }
  });
}
