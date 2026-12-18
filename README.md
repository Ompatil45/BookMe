# BookMe

BookMe is a multi-tenant scheduling app that gives each business a dashboard for publishing availability and a shareable booking page for guests. It replaces the back-and-forth of asking when someone is free, confirming a time, and updating a schedule by hand. A business sets its hours once, publishes bookable time slots, and shares a link. Guests pick an open time and reserve it without creating an account.

## How booking works

1. **Set up a business.** The first admin signs up with a business name and chooses a unique slug. For example, a business with the slug `oak-studio` shares `/book/oak-studio`.
2. **Publish availability.** An admin sets weekly working hours, an IANA timezone, and a slot duration. The Express server generates slots in PostgreSQL for up to 14 days at a time. Repeating generation skips existing start times and preserves booked slots.
3. **Take bookings.** Guests see future, unbooked slots for that business and reserve one with their name and email. Once booked, the slot drops off the public list. If two guests try to claim the same slot, the database lets one booking succeed and the other request receives a `409 Conflict`.
4. **Bring in teammates.** Admins create, copy, and revoke invitation links from the dashboard. A teammate sets a password using the link and joins the issuing business as an admin or staff member. Staff can view working hours and published times and share the booking link. Admins can also edit availability, generate slots, and manage invitations.

## How I implemented multi-tenancy

I use a shared PostgreSQL database and schema, with one `Tenant` row per business. Users, availability rules, slots, bookings, and invitations carry a `tenantId`. The tenant stores the business name, unique public slug, timezone, and slot duration. Each login belongs to one business. Signup creates the business, its first admin, and the initial refresh-token record in one transaction.

**The server resolves the tenant for each request.** On dashboard requests, Express validates the access token and loads the user's current business and role from the database. It uses that tenant ID to scope reads and writes, including operations that take a resource ID. The API enforces admin permissions independently of which controls React displays. On public requests, the server resolves the tenant from the booking URL's slug and looks up the requested slot by both tenant ID and slot ID.

**PostgreSQL enforces the slot and booking relationships.** A unique constraint on `(tenantId, startsAt)` lets different businesses publish the same start time while preventing duplicate starts within one business. A composite foreign key on `(tenantId, slotId)` ensures that a booking references a slot in the same business. A unique constraint on the booking's `slotId` prevents double bookings even when requests arrive concurrently.

**Invitations carry membership and role on the server.** The database stores a hash of the invitation token along with its expiry, tenant, email, and role. Accepting an invitation consumes it and creates the account in one transaction. The client keeps short-lived access tokens in memory and restores sessions through a rotating HTTP-only refresh cookie. Refresh tokens are stored as hashes in PostgreSQL.

## Tech stack

| Layer | Technologies |
| --- | --- |
| Frontend | React, TypeScript, Vite, React Router, Axios |
| API | Node.js, Express, TypeScript, Zod |
| Authentication | JWT access tokens, bcrypt password hashing, rotating refresh cookies |
| Data | PostgreSQL on Neon, Prisma |

The npm workspace contains the React app in `client/` and the Express API in `server/`. The Prisma schema, migrations, and demo seed are in `server/prisma/`.

## Run locally

You’ll need Node.js 20 or newer, npm, and a PostgreSQL database.

1. Install dependencies from the repository root.

   ```bash
   npm install
   ```

2. Copy `server/.env.example` to `server/.env` and configure it.

   ```dotenv
   DATABASE_URL="postgresql://USER:PASSWORD@HOST/DATABASE?sslmode=require"
   PORT=5000
   CLIENT_ORIGIN="http://localhost:5173"
   JWT_ACCESS_SECRET="replace-with-a-long-random-secret"
   JWT_REFRESH_SECRET="replace-with-a-different-long-random-secret"
   ```

   With the Neon CLI, you can also run `neon env pull` from the repository root to configure the database connection. Values in root `.env.local` take precedence over `server/.env`.

3. Apply migrations and start the app.

   ```bash
   npm run prisma:migrate -w server
   npm run dev
   ```

4. Open [the app](http://localhost:5173), create a business at `/signup`, and publish availability from `/dashboard`. The API listens on port `5000` by default. To populate the demo booking page at `/book/demo-studio`, run `npm run prisma:seed -w server` against a disposable development database.

## API overview

| Access | Endpoints | Purpose |
| --- | --- | --- |
| Public | `GET /api/health` | Check API connectivity to PostgreSQL |
| Public | `GET /api/public/:slug/slots`, `POST /api/public/:slug/bookings` | List a business’s open slots and make a reservation |
| Public | `POST /api/auth/signup`, `POST /api/auth/login`, `POST /api/auth/invitations/accept` | Register a business, sign in, or join a team |
| Session | `POST /api/auth/refresh`, `POST /api/auth/logout` | Restore or end a session |
| Admin or staff | `GET /api/me`, `GET /api/availability` | Read the current business, role, and availability |
| Admin | `PUT /api/availability`, `POST /api/slots/generate` | Save working hours and publish slots |
| Admin | `GET /api/team/invitations`, `POST /api/team/invitations`, `DELETE /api/team/invitations/:id` | List, create, and revoke invitations |

The `/book` route redirects to the demo business. The public `GET /api/slots` and `POST /api/bookings` aliases also resolve to that business.

## Build

Run the production builds from the repository root.

```bash
npm run build -w client
npm run build -w server
```
