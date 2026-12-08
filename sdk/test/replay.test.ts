import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EventType, Player, record, type ReplayEvent, type Recorder } from "../src/replay";

const tick = () => new Promise((r) => setTimeout(r, 0));

/** Body HTML normalised for comparison: no scripts, whitespace-collapsed. */
function bodyHtml(doc: Document): string {
  const clone = doc.body.cloneNode(true) as HTMLElement;
  clone.querySelectorAll("script,noscript").forEach((n) => n.remove());
  return clone.innerHTML.replace(/\s+/g, " ").trim();
}

async function replayToEnd(events: ReplayEvent[]): Promise<{ player: Player; doc: Document }> {
  const host = document.createElement("div");
  document.documentElement.appendChild(host); // outside <body> so it isn't recorded/compared
  const player = new Player(events, { root: host, cursor: false });
  await player.ready;
  player.seek(player.duration);
  return { player, doc: player.iframe.contentDocument! };
}

describe("replay recorder + player round trip", () => {
  let events: ReplayEvent[];
  let rec: Recorder | null;

  beforeEach(() => {
    events = [];
    document.head.innerHTML = "<style>.a{color:red}</style>";
    document.body.innerHTML = `
      <main id="app"><h1 class="title">Hello <b>world</b></h1>
        <ul id="list"><li>one</li><li>two</li></ul>
        <p id="p">text</p><a id="link" href="/pricing" onclick="alert(1)">Pricing</a>
        <script>window.x = 1</script>
        <svg id="icon" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"></circle></svg>
      </main>`;
    rec = record({ emit: (e) => events.push(e) });
  });

  afterEach(() => {
    rec?.stop();
    rec = null;
    document.querySelectorAll(".if-player").forEach((n) => n.parentElement?.remove());
  });

  it("starts with Meta + Snapshot and never records scripts or event handlers", () => {
    expect(events[0].type).toBe(EventType.Meta);
    expect(events[1].type).toBe(EventType.Snapshot);
    const json = JSON.stringify(events);
    expect(json).not.toContain("window.x");
    expect(json).not.toContain("alert(1)");
    expect(json).toContain("http://localhost:3000/pricing"); // relative URL made absolute
  });

  it("reproduces additions, removals, moves, text and attribute changes exactly", async () => {
    const list = document.getElementById("list")!;
    const li = document.createElement("li");
    li.textContent = "three";
    list.appendChild(li);
    const first = document.createElement("li");
    first.innerHTML = "<em>zero</em>";
    list.insertBefore(first, list.firstChild);
    list.children[2].remove(); // "two"
    document.getElementById("p")!.firstChild!.textContent = "changed text";
    document.querySelector("h1")!.setAttribute("data-state", "open");
    document.querySelector("h1")!.classList.add("big");
    document.getElementById("link")!.removeAttribute("id");
    await tick();
    // Second batch: move an element and build nested content in one go.
    const p = document.getElementById("p")!;
    list.appendChild(p);
    const box = document.createElement("section");
    box.innerHTML = "<div><span>a</span><span>b</span></div>";
    document.getElementById("app")!.insertBefore(box, list);
    box.querySelector("span")!.textContent = "A";
    await tick();
    // Third batch: insert between new siblings and clear a subtree.
    const mid = document.createElement("i");
    mid.textContent = "mid";
    box.firstElementChild!.insertBefore(mid, box.firstElementChild!.lastChild);
    document.querySelector("h1 b")!.replaceChildren();
    await tick();

    expect(events.filter((e) => e.type === EventType.Mutation).length).toBeGreaterThanOrEqual(3);
    const { doc } = await replayToEnd(events);
    expect(bodyHtml(doc)).toBe(bodyHtml(document).replace(/ onclick="alert\(1\)"/, "").replace('href="/pricing"', 'href="http://localhost:3000/pricing"'));
  });

  it("captures stylesheet text including CSSOM insertRule", async () => {
    const sheet = (document.head.querySelector("style") as HTMLStyleElement).sheet!;
    sheet.insertRule(".b{color:blue}", sheet.cssRules.length);
    await tick();
    await tick();
    expect(events.some((e) => e.type === EventType.Style)).toBe(true);
    const { doc } = await replayToEnd(events);
    const css = doc.head.querySelector("style")!.textContent!;
    expect(css).toContain(".a");
    expect(css).toContain(".b");
  });

  it("keeps SVG elements in the SVG namespace", async () => {
    const { doc } = await replayToEnd(events);
    expect(doc.querySelector("circle")!.namespaceURI).toBe("http://www.w3.org/2000/svg");
  });
});

describe("replay privacy", () => {
  let events: ReplayEvent[];
  let rec: Recorder | null = null;
  afterEach(() => {
    rec?.stop();
    rec = null;
  });

  function setup(html: string, opts: Partial<Parameters<typeof record>[0]> = {}) {
    events = [];
    document.body.innerHTML = html;
    rec = record({ emit: (e) => events.push(e), ...opts });
  }

  it("masks typed input values by default", async () => {
    setup(`<form><input id="name" value="prefilled-secret"><textarea id="t"></textarea></form>`);
    const name = document.getElementById("name") as HTMLInputElement;
    name.value = "Asha Verma";
    name.dispatchEvent(new Event("input", { bubbles: true }));
    const t = document.getElementById("t") as HTMLTextAreaElement;
    t.value = "my private note";
    t.dispatchEvent(new Event("input", { bubbles: true }));
    const json = JSON.stringify(events);
    expect(json).not.toContain("Asha");
    expect(json).not.toContain("prefilled-secret");
    expect(json).not.toContain("private note");
    const inputs = events.filter((e) => e.type === EventType.Input);
    expect(inputs.map((e) => (e.data as { v: string }).v)).toEqual(["**********", "***************"]);
  });

  it("always masks passwords and payment fields, even with maskAllInputs=false", async () => {
    setup(
      `<input id="n"><input id="pw" type="password"><input id="cc" autocomplete="cc-number"><input id="em" type="email">`,
      { maskAllInputs: false },
    );
    const type = (id: string, v: string) => {
      const el = document.getElementById(id) as HTMLInputElement;
      el.value = v;
      el.dispatchEvent(new Event("input", { bubbles: true }));
    };
    type("n", "visible name");
    type("pw", "hunter2-secret");
    type("cc", "4242424242424242");
    type("em", "a@b.example");
    const json = JSON.stringify(events);
    expect(json).toContain("visible name");
    expect(json).not.toContain("hunter2");
    expect(json).not.toContain("4242");
    expect(json).not.toContain("a@b.example");
  });

  it("replaces blocked elements with placeholders and masks selected text", async () => {
    setup(`<div id="ok">public</div><div data-if-block id="blk"><span>account 12345</span></div><p data-if-mask>Jane Doe</p>`, {
      blockSelector: "[data-if-block]",
      maskTextSelector: "[data-if-mask]",
    });
    document.querySelector("#blk span")!.textContent = "account 99999";
    await tick();
    const json = JSON.stringify(events);
    expect(json).toContain("public");
    expect(json).not.toContain("12345");
    expect(json).not.toContain("99999");
    expect(json).not.toContain("Jane");
    expect(json).toContain("**** ***");
  });

  it("records radio group changes and replays checked state", async () => {
    setup(`<input type="radio" name="plan" id="a" checked><input type="radio" name="plan" id="b">`);
    const b = document.getElementById("b") as HTMLInputElement;
    b.checked = true;
    b.dispatchEvent(new Event("change", { bubbles: true }));
    const { doc } = await replayToEnd(events);
    expect((doc.getElementById("b") as HTMLInputElement).checked).toBe(true);
    expect((doc.getElementById("a") as HTMLInputElement).checked).toBe(false);
  });
});

describe("player timeline", () => {
  it("seeks backwards by rebuilding from the snapshot", async () => {
    const events: ReplayEvent[] = [];
    document.body.innerHTML = `<p id="c">0</p>`;
    const rec = record({ emit: (e) => events.push(e) });
    for (let i = 1; i <= 3; i++) {
      await new Promise((r) => setTimeout(r, 20));
      document.getElementById("c")!.textContent = String(i);
      await tick();
    }
    rec.stop();
    const host = document.createElement("div");
    document.documentElement.appendChild(host);
    const player = new Player(events, { root: host, cursor: false });
    await player.ready;
    const text = () => player.iframe.contentDocument!.getElementById("c")!.textContent;
    player.seek(player.duration);
    expect(text()).toBe("3");
    player.seek(0);
    expect(text()).toBe("0");
    const second = events.filter((e) => e.type === EventType.Mutation)[1];
    player.seek(second.timestamp - player.start);
    expect(text()).toBe("2");
    player.destroy();
    host.remove();
  });
});
