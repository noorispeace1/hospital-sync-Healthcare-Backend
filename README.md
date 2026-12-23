# Sync Healthcare System — Backend API

Express 5 + Prisma 7 + PostgreSQL (`pgvector`) + Redis + bKash + OpenRouter RAG backend powering **Sync Healthcare**.

## Tech Stack

- **Runtime & Framework:** Node.js, TypeScript, Express 5
- **Database & ORM:** PostgreSQL (Neon), Prisma 7 (`@prisma/adapter-pg`), `pg.Pool` with keepalive
- **Auth & Security:** JWT HttpOnly cookies (`accessToken`, `refreshToken`), bcrypt, Google OAuth 2.0 (Authorization Code redirect + ID Token verification), role-based access control (`SUPER_ADMIN`, `ADMIN`, `DOCTOR`, `PATIENT`)
- **Caching:** Redis (`redis` v6) with automatic TTL-based in-memory fallback (`docs/REDIS_SETUP.md`)
- **Payments & Media:** bKash Tokenized Checkout, Cloudinary, Nodemailer (EJS templates), PDFKit invoices & prescriptions
- **AI Triage:** LangChain + OpenRouter chat & embedding models

## Getting Started

```bash
npm install
cp .env.example .env   # fill in your credentials
npx prisma generate
npm run dev
```

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Run development server with `tsx watch` |
| `npm run build` | Generate Prisma Client and bundle ESM output via `tsup` |
| `npm start` | Start bundled production server (`dist/server.js`) |
| `npm run prisma:generate` | Regenerate Prisma Client into `src/generated/prisma` |
| `npm run lint:check` | Run Biome lint checks |
| `npm run format:fix` | Format source files with Biome |

## Key API Modules (`/api/v1`)

- `/auth` — Register, OTP verify, login, logout, refresh token, Google OAuth redirect/callback, password reset
- `/user` — Profile updates, avatar upload, password change, account deletion
- `/doctor` — Doctor application, OTP verification, admin approval/status/delete, JWT-protected discovery endpoints
- `/schedule` — Doctor slot creation, publishing, admin oversight, JWT-protected today's slots
- `/appointment` — Booking, bKash payment callback, cancellation & refunds, consultation status updates
- `/payment` — Patient & admin payment transaction history
- `/prescription` — Digital PDF prescriptions & email delivery
- `/analytics` — Patient, doctor, and admin KPI aggregations
- `/chat` — RAG-powered AI Care Assistant

## Vercel Deployment

- `vercel.json` builds with `npm run build` (`prisma generate && tsup`) and routes all requests through `api/index.ts` (bundling `dist/**`).
- Set `FRONTEND_URL`, `BACKEND_URL`, `BKASH_CALLBACK_URL`, and `GOOGLE_CALLBACK_URL` (via frontend `/api/v1/auth/google/callback` proxy) in Vercel Environment Variables.
