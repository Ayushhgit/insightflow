// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Any = any;

/** What `import x from` would give. */
export const main = (m: Any): Any => m?.default ?? m;
