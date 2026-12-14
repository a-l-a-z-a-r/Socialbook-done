import { Injectable } from '@nestjs/common';

/** Asks the social service who follows a reader (internal API, shared key). */
@Injectable()
export class FollowersClient {
  async followersOf(username: string, fetchImpl: typeof fetch = fetch): Promise<string[]> {
    const base = process.env.SOCIAL_SERVICE_URL;
    const key = process.env.INTERNAL_API_KEY;
    if (!base || !key) return [];
    const url = new URL(`/api/internal/followers/${encodeURIComponent(username)}`, base);
    const response = await fetchImpl(url, {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(5000),
    });
    // Throwing makes the queue retry: a timeline missing a review is worse than a late one.
    if (!response.ok) throw new Error(`Social service returned ${response.status}`);
    const body = (await response.json()) as { followers?: unknown[] };
    return (body.followers ?? []).filter((name): name is string => typeof name === 'string' && name.length > 0);
  }
}
