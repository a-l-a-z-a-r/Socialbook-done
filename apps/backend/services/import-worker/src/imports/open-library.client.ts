import { Injectable } from '@nestjs/common';

export type FoundBook = {
  key: string;
  title: string;
  authors: string[];
  firstPublishYear?: number;
  coverUrl?: string;
};

/** A 4xx answer: the query itself is bad, so retrying cannot help. */
export class PermanentImportError extends Error {}

/**
 * Searches Open Library. Network errors and 5xx answers throw a plain Error:
 * the queue retries the message once and then dead-letters it.
 */
@Injectable()
export class OpenLibraryClient {
  private readonly base = (process.env.OPEN_LIBRARY_URL || 'https://openlibrary.org').replace(/\/+$/, '');

  async search(query: string, limit = 20, fetchImpl: typeof fetch = fetch): Promise<FoundBook[]> {
    const url = new URL(this.base + '/search.json');
    url.searchParams.set('q', query);
    url.searchParams.set('limit', String(limit));
    url.searchParams.set('fields', 'key,title,author_name,first_publish_year,cover_i');
    const response = await fetchImpl(url, {
      headers: { 'user-agent': 'SocialBook-import-worker/1.0' },
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status >= 400 && response.status < 500) {
      throw new PermanentImportError(`Open Library refused the query (${response.status})`);
    }
    if (!response.ok) throw new Error(`Open Library returned ${response.status}`);
    const body = (await response.json()) as { docs?: Record<string, unknown>[] };
    return (body.docs ?? [])
      .filter((doc) => typeof doc.key === 'string' && typeof doc.title === 'string')
      .map((doc) => ({
        key: doc.key as string,
        title: (doc.title as string).slice(0, 300),
        authors: Array.isArray(doc.author_name) ? (doc.author_name as string[]).slice(0, 5) : [],
        firstPublishYear: typeof doc.first_publish_year === 'number' ? doc.first_publish_year : undefined,
        coverUrl: typeof doc.cover_i === 'number' ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-M.jpg` : undefined,
      }));
  }
}
