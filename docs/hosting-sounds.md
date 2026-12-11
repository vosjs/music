# Hosting the sounds

The engine's sound files are served from Cloudflare R2 at `https://sounds.vos.so`.

## The bucket

- Bucket `vos-music-sounds`, standard storage, default location, in the vosso Cloudflare account.
- Public only through the custom domain `sounds.vos.so` (zone `vos.so`, minimum TLS 1.2). The bucket's
  `r2.dev` address is disabled. A custom domain does not list a bucket: a request for `/` or for a prefix
  is a 404.
- No Worker binds the bucket and it is in no `wrangler.toml`.

## Keys

```
sounds/<set version>/<path>
```

`<set version>` is the `version` in `packages/music/sounds/files.json` (a hash over every file's path and
SHA-256), and `<path>` is a path from that list, for example `sounds/eef0fd9e0bce/piano/C4.wav`. Beside the
sounds, under the same prefix, are the records that travel with them: `LICENSES.md` and `racks/CREDITS.md`
(the source and licence of every file, and the credits CC BY sounds need) and the five manifests
(`sounds.json`, `racks.json`, `instruments.json`, `drum-kits.json`, `files.json`).

A prefix is immutable. A key is written once and never replaced: a changed file is a new set version, which
is a new prefix, and the old prefix stays for every render that names it.

Every object carries `Cache-Control: public, max-age=31536000, immutable` and its content type (`audio/wav`,
`audio/flac`, `application/json`, `text/markdown; charset=utf-8`).

## Upload a set version

```bash
pnpm --filter @vosjs/music exec tsx scripts/host-sounds.ts upload \
  --bucket vos-music-sounds \
  --sounds /path/to/sounds \
  --wrangler-cwd /path/to/a/project/with/wrangler \
  --log /tmp/sounds-upload.jsonl \
  --jobs 6
```

- Run `scripts/hash-sounds.ts` first, so `files.json` describes the set being uploaded.
- The script uploads only the paths `files.json` lists, plus the records and manifests above. It hashes
  each local file and refuses one that does not match the list.
- The log holds one line per key that landed; a rerun with the same log resumes. A failed put is read
  back before it is retried, so a key that already holds the right bytes is never written again, and one
  that holds anything else is reported and left alone.
- It uses `wrangler r2 object put --remote` with wrangler's own login (or `CLOUDFLARE_API_TOKEN` if set).
  When the OAuth login is about to expire it drains, waits and lets one call refresh it, because several
  wranglers refreshing at once can race. To know when, it reads the `expiration_time` line of wrangler's
  config and nothing else.
- `--limit n` uploads only the first n keys still to do, for a trial.

After a new prefix is verified, update the lock if its rule does not already cover it (the rule below
covers everything under `sounds/`, so a new set version is covered as it lands).

## Verify

Never request a key at `sounds.vos.so` before it is uploaded: the edge caches a 404 for minutes.

```bash
pnpm --filter @vosjs/music exec tsx scripts/host-sounds.ts verify \
  --base https://sounds.vos.so --sounds /path/to/sounds --log /tmp/sounds-verify.jsonl --jobs 6
```

It GETs every key in full (never HEAD: a HEAD misreports the cache), hashes the body and compares it with
`files.json` (the records and manifests with the local files), and reports the count that matched and any
that did not. A rerun with the same log checks only what has not matched yet.

By hand:

```bash
U=https://sounds.vos.so/sounds/eef0fd9e0bce/piano/C4.wav
curl -s -o /dev/null -D - "$U" | grep -i cf-cache-status            # run twice: HIT the second time
curl -s -o /dev/null -D - "$U?x=$RANDOM" | grep -i cf-cache-status  # still HIT: the query string is ignored
curl -s -o /dev/null -D - "$U" | grep -iE 'access-control|cross-origin'
curl -s -o /dev/null -w '%{http_code}\n' https://sounds.vos.so/                     # 404: no listing
curl -s -o /dev/null -w '%{http_code}\n' https://sounds.vos.so/sounds/eef0fd9e0bce/  # 404
wrangler r2 bucket dev-url get vos-music-sounds                                     # disabled
```

## Zone rules

Each rule matches `sounds.vos.so` and nothing else. They are zone rules on `vos.so`, which also serves the
live product: add each one as a new rule (the Rulesets API's add-a-rule call, or the dashboard), never by
replacing a phase's whole ruleset, and never edit, reorder or remove a rule already there. Wrangler's OAuth
login is zone read-only and cannot add them; it takes a token with the matching zone permission, or the
dashboard.

### 1. Cache: the main defence

Cloudflare's default cache covers only some file extensions (`.flac` is one, `.wav` and `.json` are not),
so without this rule most requests reach the bucket. Caching > Cache Rules, phase
`http_request_cache_settings`:

- When: `(http.host eq "sounds.vos.so")`
- Cache eligibility: Eligible for cache
- Edge TTL: use the cache-control header if present (every object says a year)
- Browser TTL: respect origin
- Cache key, query string: Ignore query string (so `file.wav?x=random` is the same cached object and
  cannot be used to force reads from the bucket)

```json
{
  "description": "sounds.vos.so: cache everything, ignore the query string",
  "expression": "(http.host eq \"sounds.vos.so\")",
  "action": "set_cache_settings",
  "action_parameters": {
    "cache": true,
    "edge_ttl": { "mode": "respect_origin" },
    "browser_ttl": { "mode": "respect_origin" },
    "cache_key": { "custom_key": { "query_string": { "exclude": { "all": true } } } }
  }
}
```

If the zone's plan does not offer Ignore query string in a Cache Rule, keep the rule without the
`cache_key` part and strip the query string before the cache instead, with a URL rewrite (Rules >
Transform Rules > Rewrite URL, phase `http_request_transform`, available on every plan):

```json
{
  "description": "sounds.vos.so: drop the query string",
  "expression": "(http.host eq \"sounds.vos.so\" and http.request.uri.query ne \"\")",
  "action": "rewrite",
  "action_parameters": { "uri": { "query": { "value": "" } } }
}
```

Smart Tiered Cache (Caching > Tiered Cache) makes one upper tier fetch from the bucket for all the edge's
data centres. It is a zone-wide setting and the zone owner's call.

### 2. Rate limit

Security > WAF > Rate limiting rules, phase `http_ratelimit`. A render fetches about 50 files and a full
mirror about 2,300, so the ceiling sits above a mirror in one go:

- When: `(http.host eq "sounds.vos.so")`
- Same characteristics: IP (with data centre)
- Requests: 2,500 per 1 minute (Pro; Business and above may use 6,000 per 10 minutes)
- Action: Block, for 1 minute

```json
{
  "description": "sounds.vos.so: per-IP request ceiling",
  "expression": "(http.host eq \"sounds.vos.so\")",
  "action": "block",
  "ratelimit": {
    "characteristics": ["ip.src", "cf.colo.id"],
    "period": 60,
    "requests_per_period": 2500,
    "mitigation_timeout": 60
  }
}
```

The Free plan has one rate limiting rule, a 10 second period, and no Host field in a rate limiting
expression, so there this rule cannot be scoped to the host: leave it out rather than displace the zone's
rule.

### 3. CORS

The bucket has a CORS policy (any origin, `GET` and `HEAD`, the `Range` header, a day's preflight), set
with `wrangler r2 bucket cors set vos-music-sounds --file cors.json`:

```json
{
  "rules": [
    {
      "allowed": { "origins": ["*"], "methods": ["GET", "HEAD"], "headers": ["Range"] },
      "exposeHeaders": ["Content-Length", "Content-Type", "ETag"],
      "maxAgeSeconds": 86400
    }
  ]
}
```

With it, R2 answers every GET with a static `Access-Control-Allow-Origin: *` (never the request's origin,
and also when the request carries no `Origin`), and it answers preflights. A response cached before the
policy was set would still lack the header, and the edge cache ignores `Vary: Origin`, so the zone also
sets the header on every response from the host, after the cache, with `Cross-Origin-Resource-Policy` for
pages that require it. Rules > Transform Rules > Modify Response Header, phase
`http_response_headers_transform`:

```json
{
  "description": "sounds.vos.so CORS: static ACAO for cross-origin reads",
  "expression": "(http.host eq \"sounds.vos.so\")",
  "action": "rewrite",
  "action_parameters": {
    "headers": {
      "Access-Control-Allow-Origin": { "operation": "set", "value": "*" },
      "Cross-Origin-Resource-Policy": { "operation": "set", "value": "cross-origin" }
    }
  }
}
```

## The lock

After a set is uploaded and verified, a bucket lock rule keeps every object under `sounds/` from being
overwritten or deleted, by anyone, through any API, including lifecycle rules. It does not stop new keys,
so a new set version can still be uploaded beside the old ones.

```bash
wrangler r2 bucket lock add vos-music-sounds sounds-immutable "sounds/" --retention-indefinite
wrangler r2 bucket lock list vos-music-sounds
```

A lock rule is a bucket setting, not a legal hold: an account member with R2 write can lift it
(`wrangler r2 bucket lock remove vos-music-sounds --id sounds-immutable`, or the bucket's Settings, Bucket
lock rules), after which objects can be changed again. While any lock rule is set the bucket cannot be
emptied.
