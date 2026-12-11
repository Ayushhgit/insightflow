/**
 * The prompt a site owner pastes into their coding agent (Claude Code, Cursor, Codex…) so the agent installs the
 * tracker in their codebase. Everything the agent needs is in the text: no account access, no secrets.
 */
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
