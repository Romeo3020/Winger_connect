import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * Runs public/sw.js in a sandbox with a fake Cache Storage and fetch, so the
 * offline behaviour is tested by running it, not by reading its source.
 */
type Listener = (event: FakeEvent) => void;
type FakeEvent = {
  request?: Request;
  respondWith?: (response: Promise<Response>) => void;
  waitUntil?: (promise: Promise<unknown>) => void;
};

function loadWorker(fetchImpl: (request: Request | string) => Promise<Response>) {
  const stores = new Map<string, Map<string, Response>>();
  const keyOf = (request: Request | string) => new URL(typeof request === "string" ? request : request.url, "https://winger.test").pathname;
  const openStore = (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name)!;
    return {
      match: async (request: Request | string) => store.get(keyOf(request))?.clone(),
      put: async (request: Request | string, response: Response) => void store.set(keyOf(request), response),
      addAll: async (urls: string[]) => {
        for (const url of urls) {
          const response = await fetchImpl(new Request(new URL(url, "https://winger.test")));
          if (!response.ok) throw new Error(`precache failed for ${url}`);
          store.set(keyOf(url), response);
        }
      },
    };
  };
  const caches = {
    open: async (name: string) => openStore(name),
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
    match: async (request: Request | string) => {
      for (const store of stores.values()) {
        const hit = store.get(keyOf(request));
        if (hit) return hit.clone();
      }
      return undefined;
    },
  };
  const listeners = new Map<string, Listener>();
  const self = {
    location: new URL("https://winger.test/"),
    addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
    skipWaiting: async () => undefined,
    clients: { claim: async () => undefined },
  };
  const source = readFileSync(path.resolve(__dirname, "../../public/sw.js"), "utf8");
  vm.runInNewContext(source, {
    self,
    caches,
    fetch: (request: Request | string) => fetchImpl(typeof request === "string" ? new Request(request) : request),
    Response,
    Request,
    URL,
    Promise,
    Error,
    setTimeout,
    clearTimeout,
  });

  return {
    stores,
    async install() {
      let done: Promise<unknown> = Promise.resolve();
      listeners.get("install")!({ waitUntil: (promise) => (done = promise) });
      await done;
    },
    /** Returns the worker's response, or null when it leaves the request to the browser. */
    async request(url: string, init: RequestInit & { navigate?: boolean } = {}) {
      const request = new Request(new URL(url, "https://winger.test"), init);
      if (init.navigate) Object.defineProperty(request, "mode", { value: "navigate" });
      const answer: { response: Promise<Response> | null } = { response: null };
      listeners.get("fetch")!({ request, respondWith: (r) => (answer.response = r) });
      return answer.response ? await answer.response : null;
    },
  };
}

const offlineHtml = readFileSync(path.resolve(__dirname, "../../public/offline.html"), "utf8");
const online = async (request: Request | string) => {
  const url = new URL(typeof request === "string" ? request : request.url);
  if (url.pathname === "/offline.html") return new Response(offlineHtml, { headers: { "Content-Type": "text/html" } });
  if (url.pathname.startsWith("/icons/")) return new Response("png", { headers: { "Content-Type": "image/png" } });
  return new Response(`page ${url.pathname}`);
};

afterEach(() => vi.useRealTimers());

describe("service worker", () => {
  it("precaches the offline page and its icon at install", async () => {
    const worker = loadWorker(online);
    await worker.install();
    const shell = [...worker.stores.entries()].find(([name]) => name.endsWith("-shell"))![1];
    expect([...shell.keys()].sort()).toEqual(["/icons/icon-192.png", "/offline.html"]);
  });

  it("shows the styled offline page, with its icon, when the phone has no connection", async () => {
    let connected = true;
    const worker = loadWorker((request) => (connected ? online(request) : Promise.reject(new TypeError("offline"))));
    await worker.install();
    connected = false;

    const page = await worker.request("/marketplace", { navigate: true });
    const html = await page!.text();
    expect(html).toContain("You are offline");
    expect(html).toContain("<style>");

    const icon = await worker.request("/icons/icon-192.png");
    expect(icon!.ok).toBe(true);
  });

  it("falls back to the offline page when the network never answers", async () => {
    vi.useFakeTimers();
    let connected = true;
    const worker = loadWorker((request) => (connected ? online(request) : new Promise<Response>(() => undefined)));
    await worker.install();
    connected = false;

    const pending = worker.request("/orders", { navigate: true });
    await vi.advanceTimersByTimeAsync(10_000);
    const html = await (await pending)!.text();
    expect(html).toContain("You are offline");
  });

  it("serves live pages when online and never answers for the API or form posts", async () => {
    const worker = loadWorker(online);
    await worker.install();
    expect(await (await worker.request("/marketplace", { navigate: true }))!.text()).toBe("page /marketplace");
    expect(await worker.request("/api/v1/orders")).toBeNull();
    expect(await worker.request("/checkout", { method: "POST", body: "x" })).toBeNull();
  });
});
