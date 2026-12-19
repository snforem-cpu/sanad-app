# SANAD — شبكة سند

**شبكة سودانية ذكية للتعاون المجتمعي وتبادل المهارات والخدمات.**

SANAD is an independent, Arabic-first community collaboration network. Its first release focuses on people, skills, requests, offers, and explainable two-way matching. Payments and marketplace transactions are intentionally out of scope for the initial release.

## Product principles

- Arabic-first, right-to-left, responsive experience.
- Matching is a core feature from day one: requests are matched to offers, and offers are matched to requests.
- Transparent match reasons; users remain in control of contacting one another.
- No dependency on SOBYA or any cryptocurrency.
- Demo mode works without credentials; Supabase can be configured for persistent accounts and data.

## Stack

- Next.js App Router + TypeScript
- Tailwind CSS
- Supabase Auth and PostgreSQL (optional until environment variables are configured)
- GitHub Actions build verification

## Run locally

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000. Without Supabase credentials the app runs in local demo mode; browser data is stored locally and is not shared between devices.

## Supabase setup

1. Create a Supabase project.
2. Run `supabase/schema.sql` in the SQL Editor.
3. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` in your deployment environment.
4. Enable email authentication in Supabase. Configure production redirect URLs before inviting users.

Never put a service-role key in a `NEXT_PUBLIC_` variable or commit secrets.

## Deploy

Deploy the project to Vercel or another platform that supports Next.js. Add the two public Supabase environment variables to enable shared authentication and database connectivity. GitHub Actions checks type/build integrity on pushes and pull requests.

## Current scope

The initial interface includes a landing page, browseable community requests/offers, category and text filters, a create-post flow, profile setup, and bidirectional matching. Authentication, persistent multi-user data, private messaging, moderation workflows, and production deployment credentials require a configured Supabase project and further integration before public launch.
