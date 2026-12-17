/** DOM helpers: stable selectors, privacy checks, URL redaction, page geometry. */
export declare const ALWAYS_BLOCK = "[data-if-block], .if-block";
export declare const ALWAYS_MASK = "[data-if-mask], .if-mask";
export declare function redactUrl(href: string): string;
/**
 * Short, reasonably stable CSS selector: prefers id / data-testid / data-if-id, then a
 * tag+class path with :nth-of-type, at most 5 levels. Dynamic-looking classes are skipped.
 */
export declare function selectorFor(el: Element): string;
export declare function matchesAny(el: Element | null, selectors: string[]): boolean;
export declare function isSensitiveField(el: Element): boolean;
/** Visible label for click reports. Never reads input values. */
export declare function labelFor(el: Element, maskAll: boolean, maskSelectors: string[]): string;
/** The element a click is meant for: nearest interactive ancestor, else the target. */
export declare function clickTarget(el: Element): Element;
export declare function isInteractive(el: Element): boolean;
export declare function docSize(): {
    w: number;
    h: number;
};
export declare function scrollPct(): number;
export declare function formId(form: HTMLFormElement): string;
