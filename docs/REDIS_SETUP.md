# Redis Configuration & Fallback Guide

Sync Healthcare Backend uses Redis (`src/app/lib/redis.ts`) for:

- **OTP Verification Codes** (registration, doctor applications, password reset)
- **bKash Access & Refresh Tokens** (`bkash:idToken`, `bkash:refreshToken` with TTL)
- **Short-Lived Session / Token Helpers**

## Environment Variables

```env
REDIS_USER=default
REDIS_PASSWORD=your_redis_password
REDIS_HOST=your-redis-host.db.redis.io
REDIS_PORT=10435
```

## Automatic In-Memory TTL Fallback

To prevent DNS failures (`ENOTFOUND`, `EAI_AGAIN`) or Redis Cloud outages from crashing the API server:

1. `redisClient` attempts up to **2 fast retries** (`connectTimeout: 5000ms`).
2. If Redis is missing, unreachable, or returns DNS errors, it switches automatically to an **in-memory TTL-aware store** (`Map<string, { value, expiresAt }>`).
3. All `get`, `set` (with `EX`/`PX` expiration), `del`, and `ttl` calls continue to work without blocking server startup or flooding logs.

> **Production Note:** On serverless platforms like Vercel, in-memory storage is ephemeral per function instance. For persistent cross-instance OTP and bKash token caching, configure an active Redis Cloud or Upstash Redis instance.
