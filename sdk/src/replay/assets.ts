/**
 * Files that exist only inside an app: file:// in Electron, https://localhost in Capacitor, tauri:// and the like. The
 * dashboard cannot load them, and their addresses can contain the user's name. So small images and stylesheets travel
 * inside the recording, and their addresses never do.
 */
const MAX_IMAGE = 100 * 1024;
const MAX_CSS = 500 * 1024;
const MAX_TOTAL = 2 * 1024 * 1024;

export class LocalAssets {
  private done = new Map<string, string>();
  private waiting = new Map<string, ((v: string) => void)[]>();
  private total = 0;

  /** True for an absolute address nobody outside this device can open. */
  isLocal(url: string): boolean {
    if (/^(data|blob|about|mailto|tel|javascript):/i.test(url) || url.startsWith("#")) return false;
    return !/^https?:\/\//i.test(url) || /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|[^/]*\.localhost)(:\d+)?(\/|$)/i.test(url);
  }

  /** The image as a data: address, or undefined while it loads; `later` then gets it. Empty when it cannot be had. */
  image(url: string, later: (dataUrl: string) => void): string | undefined {
    return this.load(url, later, async () => {
      const blob = await (await fetch(url)).blob();
      if (!blob.type.startsWith("image/") || blob.size > MAX_IMAGE) return "";
      return new Promise<string>((resolve) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result));
        r.onerror = () => resolve("");
        r.readAsDataURL(blob);
      });
    });
  }

  /** Text of a stylesheet the page may not read through its own document. */
  css(url: string, later: (css: string) => void): string | undefined {
    return this.load(url, later, async () => {
      const text = await (await fetch(url)).text();
      return text.length > MAX_CSS ? "" : text;
    });
  }

  private load(url: string, later: (v: string) => void, get: () => Promise<string>): string | undefined {
    const known = this.done.get(url);
    if (known !== undefined) return known;
    const queue = this.waiting.get(url);
    if (queue) {
      queue.push(later);
      return undefined;
    }
    this.waiting.set(url, [later]);
    const finish = (v: string) => {
      const fits = this.total + v.length <= MAX_TOTAL;
      if (fits) this.total += v.length;
      const value = fits ? v : "";
      this.done.set(url, value);
      const callbacks = this.waiting.get(url) ?? [];
      this.waiting.delete(url);
      if (value) callbacks.forEach((f) => f(value));
    };
    get().then(finish, () => finish(""));
    return undefined;
  }
}
