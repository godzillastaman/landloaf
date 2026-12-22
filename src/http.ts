const USER_AGENT = 'terrain-bake (+https://github.com/godzillastaman/terrain-bake)';

export interface HttpResponse {
  status: number;
  body: Buffer;
}

export interface Http {
  /** `range` is an inclusive byte range. */
  get(url: string, range?: readonly [start: number, end: number]): Promise<HttpResponse>;
  /** Total bytes downloaded so far. */
  readonly bytes: number;
}

export function createHttp(fetchImpl: typeof fetch = fetch): Http {
  let total = 0;
  return {
    get bytes() {
      return total;
    },
    async get(url, range) {
      const headers: Record<string, string> = { 'User-Agent': USER_AGENT };
      if (range) headers.Range = `bytes=${range[0]}-${range[1]}`;
      for (let attempt = 1; ; attempt++) {
        try {
          const res = await fetchImpl(url, { headers });
          // 4xx is an answer, not a glitch: do not retry.
          if (res.status < 500) {
            const body = Buffer.from(await res.arrayBuffer());
            total += body.length;
            return { status: res.status, body };
          }
          throw new Error(`${url} returned ${res.status}`);
        } catch (e) {
          if (attempt >= 3) throw e;
        }
      }
    },
  };
}

/** Run `work` on every item, at most `limit` at a time. */
export async function pool<T>(items: Iterable<T>, limit: number, work: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  const workers = Array.from({ length: Math.min(limit, queue.length) }, async () => {
    while (queue.length) await work(queue.pop() as T);
  });
  await Promise.all(workers);
}
