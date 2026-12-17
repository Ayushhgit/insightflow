"use strict";
/** DOM helpers: stable selectors, privacy checks, URL redaction, page geometry. */
Object.defineProperty(exports, "__esModule", { value: true });
exports.ALWAYS_MASK = exports.ALWAYS_BLOCK = void 0;
exports.redactUrl = redactUrl;
exports.selectorFor = selectorFor;
exports.matchesAny = matchesAny;
exports.isSensitiveField = isSensitiveField;
exports.labelFor = labelFor;
exports.clickTarget = clickTarget;
exports.isInteractive = isInteractive;
exports.docSize = docSize;
exports.scrollPct = scrollPct;
exports.formId = formId;
const SENSITIVE_PARAM = /pass|pwd|token|secret|auth|session|key|email|card|cc|cvv|ssn|phone/i;
const SENSITIVE_AUTOCOMPLETE = /cc-|password|one-time-code/i;
exports.ALWAYS_BLOCK = "[data-if-block], .if-block";
exports.ALWAYS_MASK = "[data-if-mask], .if-mask";
function redactUrl(href) {
    try {
        const u = new URL(href);
        let changed = false;
        u.searchParams.forEach((_v, k) => {
            if (SENSITIVE_PARAM.test(k) && !k.startsWith("utm_")) {
                u.searchParams.set(k, "[redacted]");
                changed = true;
            }
        });
        return changed ? u.toString() : href;
    }
    catch (_a) {
        return href;
    }
}
function cssEscape(s) {
    const CSSObj = globalThis.CSS;
    return (CSSObj === null || CSSObj === void 0 ? void 0 : CSSObj.escape) ? CSSObj.escape(s) : s.replace(/[^a-zA-Z0-9_-]/g, "\\$&");
}
/**
 * Short, reasonably stable CSS selector: prefers id / data-testid / data-if-id, then a
 * tag+class path with :nth-of-type, at most 5 levels. Dynamic-looking classes are skipped.
 */
function selectorFor(el) {
    const parts = [];
    let node = el;
    for (let depth = 0; node && node.nodeType === 1 && depth < 5; depth++) {
        const tag = node.tagName.toLowerCase();
        if (tag === "html" || tag === "body")
            break;
        const stable = node.getAttribute("data-if-id") || node.getAttribute("data-testid");
        if (stable) {
            parts.unshift(`[${node.hasAttribute("data-if-id") ? "data-if-id" : "data-testid"}="${stable.replace(/"/g, '\\"')}"]`);
            break;
        }
        if (node.id && !/\d{3,}/.test(node.id)) {
            parts.unshift(`#${cssEscape(node.id)}`);
            break;
        }
        let part = tag;
        const classes = Array.from(node.classList)
            .filter((c) => c.length < 30 && !/\d{3,}|^(css|sc|jsx|tw)-|active|hover|focus|open/.test(c))
            .slice(0, 2);
        if (classes.length)
            part += "." + classes.map(cssEscape).join(".");
        const parent = node.parentElement;
        if (parent) {
            const same = Array.from(parent.children).filter((c) => c.tagName === node.tagName);
            if (same.length > 1)
                part += `:nth-of-type(${same.indexOf(node) + 1})`;
        }
        parts.unshift(part);
        node = parent;
    }
    return parts.join(" > ") || el.tagName.toLowerCase();
}
function matchesAny(el, selectors) {
    if (!el || !selectors.length)
        return false;
    for (const s of selectors) {
        try {
            if (el.closest(s))
                return true;
        }
        catch (_a) {
            /* invalid selector from config */
        }
    }
    return false;
}
function isSensitiveField(el) {
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement))
        return false;
    const type = (el.getAttribute("type") || "").toLowerCase();
    const ac = el.getAttribute("autocomplete") || "";
    const name = `${el.name} ${el.id}`.toLowerCase();
    return type === "password" || SENSITIVE_AUTOCOMPLETE.test(ac) || /card|cvv|cvc|iban|ssn|password/.test(name);
}
/** Visible label for click reports. Never reads input values. */
function labelFor(el, maskAll, maskSelectors) {
    var _a, _b;
    if (maskAll || matchesAny(el, [exports.ALWAYS_MASK, ...maskSelectors]))
        return "";
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
        if (el instanceof HTMLInputElement && (el.type === "submit" || el.type === "button"))
            return (el.value || "").slice(0, 60);
        return el.getAttribute("aria-label") || el.getAttribute("placeholder") || "";
    }
    const text = (_b = (_a = el.innerText) !== null && _a !== void 0 ? _a : el.textContent) !== null && _b !== void 0 ? _b : "";
    const t = text.replace(/\s+/g, " ").trim();
    // Avoid leaking emails / long digit runs that may appear in text.
    return t.replace(/[^\s@]+@[^\s@]+/g, "[email]").replace(/\d{6,}/g, "[number]").slice(0, 60) || el.getAttribute("aria-label") || "";
}
/** The element a click is meant for: nearest interactive ancestor, else the target. */
function clickTarget(el) {
    return el.closest("a,button,input,select,textarea,label,summary,[role=button],[role=link],[onclick],[data-if-id]") || el;
}
function isInteractive(el) {
    return !!el.closest("a[href],button,input,select,textarea,label,summary,[role=button],[role=link],[role=tab],[onclick],[contenteditable=true],video,audio");
}
function docSize() {
    var _a, _b;
    const d = document.documentElement;
    const b = document.body;
    return {
        w: Math.max(d.scrollWidth, (_a = b === null || b === void 0 ? void 0 : b.scrollWidth) !== null && _a !== void 0 ? _a : 0, d.clientWidth),
        h: Math.max(d.scrollHeight, (_b = b === null || b === void 0 ? void 0 : b.scrollHeight) !== null && _b !== void 0 ? _b : 0, d.clientHeight),
    };
}
function scrollPct() {
    const { h } = docSize();
    const seen = (window.scrollY || document.documentElement.scrollTop || 0) + window.innerHeight;
    return h <= 0 ? 100 : Math.max(0, Math.min(100, Math.round((seen / h) * 100)));
}
function formId(form) {
    return form.getAttribute("data-if-id") || form.id || form.getAttribute("name") || selectorFor(form);
}
