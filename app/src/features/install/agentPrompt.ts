/**
 * The prompt someone pastes into their coding agent (Claude Code, Cursor, Codex…) so the agent installs InsightFlow in
 * their codebase. Everything the agent needs is in the text: no account access, no secrets.
 */
import { FRAMEWORKS, type Framework, type InstallInput } from "./frameworks";

export interface AgentPromptInput {
  /** Site domain as entered in InsightFlow, e.g. "example.com". */
  domain: string;
  /** Public project key, e.g. "if_…". */
  publicKey: string;
  /** InsightFlow origin serving tracker.js and /i, e.g. "https://insightflow.example.workers.dev". */
  origin: string;
}

/** The InsightFlow origin from a project's script snippet, or the dashboard's own origin. */
export function trackerOrigin(snippet: string | undefined, fallback: string): string {
  const m = snippet?.match(/src="([^"]+)\/tracker\.js"/);
  return (m?.[1] ?? fallback).replace(/\/+$/, "");
}

export function agentPrompt({ domain, publicKey, origin }: AgentPromptInput): string {
  const tag = `<script async src="${origin}/tracker.js" data-project-id="${publicKey}"></script>`;
  return `Add InsightFlow analytics to this website (${domain}).

InsightFlow records page views, sessions, heatmaps and session replays. The whole install is one script tag that must be on every page:

${tag}

The key in it (${publicKey}) is public and safe to commit. Nothing else is needed: no npm package, no API key, no environment variables.

1. Read the project first and work out how it renders pages: the framework, its root layout or HTML template, and how pages share a <head>. Don't guess.

2. Add the tag once, so it ends up in the <head> of every page. Keep the src and the data-project-id attribute exactly as written; the tracker reads its key from that attribute. Use the framework's normal place:
   - Plain HTML or a static site generator (Hugo, Jekyll, Eleventy…): the shared base layout or head partial, or every .html file if there is none.
   - Vite, Create React App, Vue, Angular or another single-page app: index.html.
   - Next.js App Router: app/layout.tsx, with next/script: <Script src="${origin}/tracker.js" data-project-id="${publicKey}" strategy="afterInteractive" />
   - Next.js Pages Router: the same <Script> in pages/_app.tsx.
   - Remix or React Router: the <head> in app/root.tsx.
   - TanStack Start: the root route's <head> (src/routes/__root.tsx).
   - Astro: the <head> of the shared layout, written as <script is:inline async src="..." data-project-id="..."></script> so Astro leaves it alone.
   - SvelteKit: src/app.html.
   - Nuxt: app.head.script in nuxt.config, e.g. { src: "${origin}/tracker.js", async: true, "data-project-id": "${publicKey}" }.
   - Gatsby: setHeadComponents in gatsby-ssr.
   - WordPress theme: header.php just before wp_head(), or a wp_head action in functions.php.
   - Shopify theme: layout/theme.liquid.
   Client-side route changes are tracked automatically, so don't add page-view code.

3. Check for things that would block it:
   - Content Security Policy: if the site sets one (meta tag, server headers, middleware, hosting config such as vercel.json, netlify.toml or _headers), add ${origin} to script-src and connect-src.
   - Cookie consent: if the site already uses a consent banner or consent manager, add data-require-consent="true" to the tag and, where the visitor accepts analytics, call:
     (window.insightflowq = window.insightflowq || []).push(["setConsent", true]);
     (and the same with false where they decline). This queue works before the script has loaded. If TypeScript complains about window.insightflowq, add a small global declaration for it.
   - If the site has an admin or CMS area served by the same code, ask me whether to leave it out instead of deciding yourself.

4. Don't add custom event tracking on your own. When you're done, you may suggest two or three key actions worth tracking (sign-ups, purchases, contact form sends), with this call:
   (window.insightflowq = window.insightflowq || []).push(["track", "signup_completed", { plan: "pro" }]);

5. Verify: run the project's build, and its typecheck or lint if it has them. If you can run the site and open it in a browser, load a page and confirm that ${origin}/tracker.js loads and a POST to ${origin}/i answers 200 with "ok":1. Visits from your local machine are counted too, which is fine for this check. If you can't open a browser, confirm the tag is in the built or served HTML.

6. Don't deploy. Tell me which files you changed and what you checked. I'll deploy the site, then press "Start checking" on the InsightFlow install screen to confirm visits arrive.`;
}

const indent = (text: string, by: string) => text.replace(/^(?=.)/gm, by);

function section(f: Framework, p: InstallInput): string {
  const steps = f.steps(p).map((s, i) => {
    const head = `   ${i + 1}) ${s.title}.${s.text ? ` ${s.text}` : ""}`;
    const code = (s.code ?? []).map((c) => `      ${c.label}:\n${indent(c.code, "        ")}`);
    return [head, ...code].join("\n");
  });
  return [`   ## ${f.name} (${f.signs})`, `   Guide: ${f.guide}`, ...steps, `   Privacy: ${f.privacy}`].join("\n");
}

export interface AppAgentPromptInput extends InstallInput {
  /** The app's name in InsightFlow. */
  name: string;
}

/** The same for an app. One prompt for every framework: the agent finds out which one it is looking at. */
export function appAgentPrompt({ name, ...p }: AppAgentPromptInput): string {
  return `Add InsightFlow analytics to this app (${name}${p.appId ? `, ${p.appId}` : ""}).

InsightFlow shows who opens the app, from where, on which device and for how long, which screens they see, what they tap, what crashes, and recordings of sessions. There is an SDK for each way of building apps. All of them need the same two values:

   Project key: ${p.publicKey} (public, safe to commit)
   Server: ${p.origin}

No API key, account or environment variable is needed.

1. Read the project first and work out how the app is built. Don't guess. If this repository holds more than one app, ask me which one to set up.

2. Follow the one section below that fits, and read its guide if you can open links. Use the key and the server exactly as written.

${FRAMEWORKS.map((f) => section(f, p)).join("\n\n")}

   Native Android or iOS (Kotlin, Java, Swift, Objective-C, Kotlin Multiplatform): their SDKs are not out yet; follow "Anything else" for now.

3. Check what could go wrong:
   - Screen names: they must be names, not data. "Order" is right, "Order 8231" is wrong. If the SDK can't name the screens of this app on its own, report them by hand where they open.
   - Private content: what people type is hidden on its own. Look for screens that show other private things, such as balances, messages, health data or documents, and hide those parts as described in the section. Tell me which ones you hid.
   - Consent: if the app already asks people for permission to collect analytics, start the SDK with its requireConsent option and pass their answer to setConsent. If it doesn't ask, leave this out and tell me.
   - If the app blocks network addresses it doesn't know (a content security policy, an allow list, certificate pinning for all hosts), allow ${p.origin}.

4. Don't add custom events or user ids on your own. When you're done, suggest two or three actions worth tracking with track(name, properties), and if the app has accounts, where identify(userId) after sign-in and reset() after sign-out would go.

5. Verify: build the app, and run its typecheck, linter and tests if it has them. If you can run it on an emulator, a simulator or this computer, turn on the SDK's debug option, open a few screens, and confirm that uploads to ${p.origin}/i are answered with 200. Then remove the debug option again.

6. Don't release or publish anything. Tell me which files you changed and what you checked. I'll open the app and press "Start checking" on the InsightFlow install screen to confirm sessions arrive.`;
}
