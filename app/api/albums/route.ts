import { createAlbumsResponse, CachePresets } from '@/lib/api-response-utils';
import { loadStaticAlbums } from '@/lib/static-albums';

export const dynamic = 'force-dynamic';

// On your own machine: watch data/feeds.json, and build the album file again when a feed is added.
// Not on Vercel: it loads AlbumsService, and with it sharp, which does not start there.
if (!process.env.VERCEL) {
  import('@/lib/auto-feed-processor')
    .then(({ startAutoFeedProcessor }) => startAutoFeedProcessor())
    .catch((error) => console.warn('Auto feed processor did not start (non-critical):', error));
}

// The albums of the last build, the same list as /static-albums.json. Never import AlbumsService at the top of a
// route: until 2026-12-19 this one did, and each request ended in "sharp._isUsingX64V2 is not a function" (500).
export async function GET() {
  const albums = loadStaticAlbums();
  if (albums.length === 0) {
    return createAlbumsResponse([], { source: 'static', static: true, cacheControl: 'no-store' });
  }
  return createAlbumsResponse(albums, {
    source: 'static',
    static: true,
    cacheControl: CachePresets.STATIC,
    headers: { 'CDN-Cache-Control': 'max-age=7200' },
  });
}
