# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

NMNU (New Music Nudge Unit) — a Value4Value music platform built with Next.js 15 (App Router), deployed at https://nmnu.vercel.app/. Built from the [RSS-music-site-template](https://github.com/ChadFarrow/RSS-music-site-template). Features RSS feed parsing with audio streaming, Bitcoin Lightning payments, Nostr integration, and Podcasting 2.0 support. Currently showcases multiple artists (Longy, Nathan Abbott, Fable, Frankie Peroni, and others) with 46 albums across 48 feeds.

## Commands

```bash
npm run dev              # Dev server (localhost:3000)
npm run dev:lightning     # Dev with Lightning features enabled
npm run dev:basic         # Dev without Lightning features
npm run build             # Production build (runs prebuild RSS parsing first)
npm run lint              # ESLint (next/core-web-vitals)
npm run test-feeds        # Test RSS feed parsing
npx tsx scripts/check-boost-payments.ts   # Who a boost pays, its records, where its note goes (no network)
node scripts/e2e-boost-payments.mjs       # The same in a browser with a fake wallet (macOS); build first, see its header
npm run deploy            # Version bump + deploy script
```

### Environment Setup

```bash
cp env.lightning.template .env.local   # Lightning-enabled dev
cp env.basic.template .env.local       # Music-only dev
```

Key env vars: `NEXT_PUBLIC_SITE_NAME`, `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_ENABLE_LIGHTNING` (controls all Lightning/Nostr/Boost features), `SITE_NOSTR_NSEC` (site Nostr identity, server-only — `/api/nostr/publish` signs with it) and `NEXT_PUBLIC_SITE_NOSTR_NPUB` (its public npub). Never give a private key a `NEXT_PUBLIC_` prefix: Next inlines those into the browser bundle.

## Architecture

### Data Flow

1. RSS feeds are listed in `data/feeds.json` (URLs or processed feed objects with metadata)
2. At build time, `scripts/build-rss-data.ts` runs as a prebuild step — it parses all feeds via `lib/rss-parser.ts`, writes static data to `public/static-albums.json` and `public/data/albums-with-colors.json`, then calls `FeedParser.parseAllFeeds()` to generate `data/parsed-feeds.json`
3. At runtime, `lib/data-service.ts` (singleton `DataService`) serves album/feed data with a 15-minute cache, reading from static files on server and fetching from API on client
4. The client fetches albums via `lib/album-fetch-utils.ts` which cascades through: `/static-albums.json` → `/api/albums` (the same list)

### Feed System

- `lib/feed-manager.ts` — single feed manager: CRUD, caching, auto-discovery of album feeds from publisher feeds
- `lib/rss-parser.ts` — RSS XML parsing, extracts tracks, artwork, `podcast:value` tags, publisher info
- `lib/feed-parser.ts` — batch parsing: `parseAllFeeds()` generates `data/parsed-feeds.json` (needed by `/api/publishers`)
- `lib/auto-feed-processor.ts` — automated feed processing pipeline
- `lib/static-albums.ts` — `loadStaticAlbums()` and `convertRSSAlbumToAlbum()` helpers used by API routes (avoids importing AlbumsService which pulls in sharp and crashes Vercel serverless functions)
- Feed types: `album` (individual album RSS) and `publisher` (aggregates multiple albums)

### Feature Flag System

All Lightning/Nostr/Boost features are gated behind `NEXT_PUBLIC_ENABLE_LIGHTNING=true` via `lib/feature-flags.ts`. Use `isLightningEnabled()` to conditionally render Lightning components. When disabled, Lightning code is tree-shaken from the bundle.

### Context Providers (app/layout.tsx)

The app wraps children in this provider hierarchy:
```
LightningProvider → AudioProvider → BitcoinConnectProvider
```
- `contexts/AudioContext.tsx` — global audio playback state, playlist management
- `contexts/LightningContext.tsx` — Lightning enabled/disabled state
- `contexts/BitcoinConnectContext.tsx` — Bitcoin Connect wallet integration

### Routing

- `/` — main page with album grid, filtering (Albums/EPs/Singles/Publishers), sidebar, audio player
- `/album/[id]` — album detail page (dynamic route, uses slug from `lib/url-utils.ts`)
- `/publisher/[name]` — publisher page
- `/podcast` — podcast view
- `/boosts` — Nostr boost feed (requires site Nostr keys)
- `/about`, `/offline`, `/feed-validator` — utility pages

### API Routes (`app/api/`)

- `albums` — the album list of the last build (`loadStaticAlbums()`); no parameter changes the answer
- `feeds`, `parsed-feeds`, `process-feeds` — feed management
- `publisher`, `publishers` — publisher data
- `proxy-image`, `proxy-video`, `optimized-images` — media proxying to avoid CORS
- `cache` — cache management
- `health` — health check

### Lightning/Payment Stack

- `lib/nwc-service.ts` — NWC (Nostr Wallet Connect, NIP-47) protocol
- `lib/webln-service.ts` — WebLN browser extension support
- `lib/lnurl-service.ts` — LNURL protocol support
- `lib/payment-recipient-utils.ts` — the one list of payees, for every path. A song pays its own value block, else the album's; an album pays its own, else its first song's. Read `value`, not the stored `paymentRecipients`: old caches of that list have no `customKey`/`customValue`. Never merge two rows: two users of one shared node (Fountain, Alby) have the same address
- `lib/value-block.ts` — the payees of a `podcast:value` are its direct children. A full show can hold the payees of each song in it (`podcast:valueTimeSplit`); `getElementsByTagName` took those too. No feed of this site has that today
- `lib/boost-records.ts` — the one builder of the keysend records. Each payee's `customKey`/`customValue` goes in that payee's own keysend, or a shared node (Wavlake, Fountain, Alby) cannot tell whose sats they are. `value_msat` is this payment, `value_msat_total` the whole boost. NWC takes hex, WebLN takes text (`toWebLNRecords`)
- `lib/lnurl-invoice.ts` — reads the amount of an invoice. `LNURLService` refuses an invoice for any other amount than the one it asked for
- A payee whose payment fails stops no other payee, and the listener reads who it was (`tellProblems` in `components/BitcoinConnect.tsx`). So never skip a node in the code because it is offline: one node got nothing that way from September 2025 to December 2026, long after it was back.
- The player carries each song's payees in its queue (`paymentRecipients` of the `Track` in `contexts/AudioContext.tsx`). Each place that makes a queue must set it, or Now Playing sends nothing and says that the feed names nobody
- `lib/outbound-guard.ts` — where a boost note may go. Only the production deployment on Vercel (`VERCEL_ENV`) sends to public relays, from the browser and from `/api/nostr/publish`. Anywhere else a marked test note goes to the relay that a test runs on this machine (`NOSTR_TEST_RELAYS`), or nothing is sent. Nobody can take a note back. The build log says which of the two a deployment is (`Boost notes:`)
- `lib/boost-metadata-utils.ts` — constructs Podcasting 2.0 boost metadata
- `lib/boost-to-nostr-service.ts` / `lib/zap-receipt-service.ts` — posts boosts to Nostr relays

### Chrome Polyfill

The `@getalby/bitcoin-connect` library requires `chrome.runtime` APIs. A single polyfill file (`public/chrome-polyfill.js`) provides stub implementations, loaded via `next/script` with `beforeInteractive` strategy in `app/layout.tsx`.

### PWA

Configured via `next-pwa` in `next.config.js` but currently disabled (`disable: true`). Service worker registration component exists at `components/ServiceWorkerRegistration.tsx`. PWA manifest generated at `app/manifest.ts`.

## Key Types

- `lib/types/album.ts` — `Track`, `Album`, `PaymentRecipient`, `PublisherInfo`
- `lib/types/boost.ts` — boost/payment types
- `lib/rss-parser.ts` — `RSSAlbum`, `RSSValue`, `RSSValueRecipient`

### Vercel Constraints

API routes must not import `AlbumsService` (which imports `sharp` via `color-extraction-server.ts`). Sharp's native bindings crash Vercel serverless functions. Use `loadStaticAlbums()` from `lib/static-albums.ts` instead.

## Deployment

Deployed to Vercel at https://nmnu.vercel.app/. The build process automatically parses RSS feeds during `prebuild`. GitHub Actions workflow (`.github/workflows/auto-version-pwa.yml`) handles auto-versioning. Template repo: [ChadFarrow/RSS-music-site-template](https://github.com/ChadFarrow/RSS-music-site-template).
