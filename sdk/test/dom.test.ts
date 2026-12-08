import { describe, expect, it } from "vitest";
import { isSensitiveField, labelFor, redactUrl, selectorFor } from "../src/dom";

describe("redactUrl", () => {
  it("redacts sensitive query params but keeps UTM and ordinary params", () => {
    const out = redactUrl("https://shop.example/reset?token=abc123&email=a%40b.com&utm_source=mail&page=2");
    expect(out).toContain("token=%5Bredacted%5D");
    expect(out).toContain("email=%5Bredacted%5D");
    expect(out).toContain("utm_source=mail");
    expect(out).toContain("page=2");
    expect(out).not.toContain("abc123");
  });
  it("returns unchanged URLs untouched", () => {
    expect(redactUrl("https://shop.example/a?b=1")).toBe("https://shop.example/a?b=1");
  });
});

describe("privacy helpers", () => {
  it("flags passwords and payment fields as sensitive", () => {
    document.body.innerHTML = `<input id="p" type="password"><input id="c" autocomplete="cc-number"><input id="cvc" name="cvc"><input id="n" name="name">`;
    expect(isSensitiveField(document.getElementById("p")!)).toBe(true);
    expect(isSensitiveField(document.getElementById("c")!)).toBe(true);
    expect(isSensitiveField(document.getElementById("cvc")!)).toBe(true);
    expect(isSensitiveField(document.getElementById("n")!)).toBe(false);
  });
  it("never reads input values for click labels and scrubs emails / long numbers from text", () => {
    document.body.innerHTML = `<input id="i" value="secret-value" placeholder="Your name"><button id="b">Mail jo@example.com about 4242424242</button><div id="m" data-if-mask>Hidden</div>`;
    expect(labelFor(document.getElementById("i")!, false, [])).toBe("Your name");
    const b = labelFor(document.getElementById("b")!, false, []);
    expect(b).toContain("[email]");
    expect(b).toContain("[number]");
    expect(b).not.toContain("jo@example.com");
    expect(labelFor(document.getElementById("m")!, false, [])).toBe("");
    expect(labelFor(document.getElementById("b")!, true, [])).toBe("");
  });
  it("prefers stable selectors", () => {
    document.body.innerHTML = `<div><button id="buy">Buy</button><a data-testid="promo">x</a></div>`;
    expect(selectorFor(document.getElementById("buy")!)).toBe("#buy");
    expect(selectorFor(document.querySelector("a")!)).toBe('[data-testid="promo"]');
  });
});
