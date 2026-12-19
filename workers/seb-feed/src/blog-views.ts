// Closed set of canonical paths. Fragments, aliases and query strings on the
// reading page must never start new counters.
const articles = new Set(['/blog/continue/', '/blog/continue/zeroth-order.html']);

export function blogPage(url: URL): string | null {
  const page = url.searchParams.get('page');
  return page && articles.has(page) ? page : null;
}

export function blogOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (origin === 'https://cbassuarez.com' || origin === 'https://www.cbassuarez.com') return true;
  // A local preview can only write to a local Worker.
  const loopback = (hostname: string) => hostname === 'localhost' || hostname === '127.0.0.1';
  try {
    return Boolean(origin && loopback(new URL(request.url).hostname) && loopback(new URL(origin).hostname));
  } catch {
    return false;
  }
}

// One SQLite-backed object per article. Keep the read and increment together,
// even when readers refresh at the same time.
export class BlogViews {
  private storage: DurableObjectStorage;

  constructor(state: DurableObjectState) {
    this.storage = state.storage;
  }

  async fetch(request: Request): Promise<Response> {
    if (request.method !== 'POST' && request.method !== 'GET') {
      return new Response(null, { status: 405 });
    }
    const value = await this.storage.transaction(async tx => {
      const stored = await tx.get<number>('views') ?? 0;
      if (request.method === 'GET') return stored;
      await tx.put('views', stored + 1);
      return stored + 1;
    });
    return Response.json({ value });
  }
}
