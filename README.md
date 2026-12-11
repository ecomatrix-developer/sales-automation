# Ecomatrix Outreach

Internal outreach console for Ecomatrix Engineering: lead generation and scoring, email outreach through Instantly, LinkedIn outreach through Unipile, and AI-drafted replies that a person approves before anything is sent.

Built with Next.js (App Router), Supabase and Claude, for hosting on Vercel.

## Try it without any keys

```bash
cd ecomatrix-outreach
npm install
npm run dev
```

Open http://localhost:3001. With no Supabase URL set, the app runs in **demo mode**: sample data held in memory, no sign-in, and no outside service is called. Data resets when the server restarts.

To preview the owner's approval screen (what the alert email links to), open http://localhost:3001/approve/demo-approval.

## Pages

| Page | What it does |
| --- | --- |
| `/` | Public landing page |
| `/login`, `/forgot-password` | Sign-in. There is no public sign-up; members are invited from Settings |
| `/dashboard` | Pipeline, sending health, results by campaign |
| `/lead-generator` | Multi-source search, AI scoring, email finding; choose who goes to Email or LinkedIn |
| `/icp` | Ideal customer profile: countries, exclusions, scoring rules, per-service searches; source and rejection reports |
| `/generated`, `/leads` | Lead lists: upload CSV, export CSV/Excel, multi-select, send to automation |
| `/automation` | Kanban board; click a card for details and both conversations |
| `/inbox` | Approval queue: edit, rewrite with AI, send or reject |
| `/campaigns` | Six service email campaigns with templates, sequence and mailboxes |
| `/linkedin-sequence` | The one LinkedIn sequence: connection note and messages, with approval |
| `/reply-agent` | Master prompt with versions, knowledge documents, test chat |
| `/accounts` | Instantly mailboxes, LinkedIn accounts, integration status |
| `/suppression` | Do-not-contact list |
| `/settings` | Kill switch, sending rules, signature, alerts, team |

The LinkedIn board has its own columns: Request sent, Request accepted, Request declined, Message sent and Follow-up sent. Acceptances arrive by webhook or by the 10-minute sync (LinkedIn can take up to 8 hours). There is no "declined" event, so a daily job marks a request declined once it has left the pending list and the person is not a connection.

Lead, board, approval and account pages each have an **Email** and a **LinkedIn** view. Campaigns are email only.

## Lead generator

A search runs in stages, and nothing is contacted by it.

1. **Search** the chosen sources.
2. **Score** each result against the ideal customer profile. Excluded roles, competitors, other countries and do-not-contact entries are rejected before the AI sees them.
3. **Find decision makers** at companies that score well.
4. **Find emails**, trying Apollo, then LinkedIn profile lookup, then the company website. Only people who qualify are looked up.
5. **Verify** emails through Instantly. Catch-all addresses are marked risky and kept off email.
6. **You choose** who goes to Email, LinkedIn or both, or dismiss with a reason.

| Source | Needs |
| --- | --- |
| LinkedIn posts, companies, people; Google Maps; blogs, news, hiring and tenders | `APIFY_TOKEN` |
| Apollo companies and people | `APOLLO_API_KEY` (optional) |
| SuperSearch | `INSTANTLY_API_KEY` and Instantly Credits |
| Pasted links | Nothing for LinkedIn links; `ANTHROPIC_API_KEY` to read other pages |

Without `ANTHROPIC_API_KEY`, scoring falls back to simple keyword matching, and web results cannot be read.

Each search has an Apify spending limit. Apollo, Instantly and Claude usage is billed separately and is not covered by that limit.

**Test small first.** Run a search with 10 results per source and a $1 limit, and compare the results with the source pages. Provider output formats have only been tested against sample data.

## Going live

Run `npm run check` at any point. It tests every connection and says what is still missing (`npm run check -- --send` also emails you a test).

### Running on your own computer first

Do steps 1, 2 and 4 below, then `npm run dev` and sign in. The background jobs (replies, accepted requests, LinkedIn sending, lead searches) run inside the app while it is running, so nothing else needs to be started. **LinkedIn actions and email are real in this mode.** Links in approval emails only open on this computer.

In the app, open **Guide** for step-by-step tours of email and LinkedIn, and use the **Help** button to ask the assistant. The assistant uses `ANTHROPIC_API_KEY`; it explains the tool and cannot send or change anything.

Outreach starts only when a card is moved to **Automation started** on the Automation page. Sending days, hours and daily limits are set there too, under **Schedule and limits**, and sending stays off until **Turn sending on** is pressed.

### 1. Supabase

1. Create a project (registered to Ecomatrix).
2. In the SQL editor, run [supabase/migrations/0001_init.sql](supabase/migrations/0001_init.sql).
3. Under Authentication, turn **off** public sign-ups.

### 2. Environment variables

Copy `.env.example` to `.env.local` for local use, and add the same values in Vercel. Never commit real keys.

| Variable | Where it comes from |
| --- | --- |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Supabase project API settings |
| `APP_URL` | The deployed URL, no trailing slash. Used in emails and webhooks |
| `INSTANTLY_API_KEY` | Instantly API v2 key. Check your plan includes API access |
| `UNIPILE_API_KEY` | Unipile **v2**: a Service Key from dashboardv2.unipile.com. v1 tokens do not work |
| `ANTHROPIC_API_KEY` | Anthropic Console |
| `APIFY_TOKEN` | Apify Console, Settings, API & Integrations. Main lead source |
| `APOLLO_API_KEY` | Apollo settings. Optional |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | Your own mailbox with an app password (Google: `smtp.gmail.com`, `465`). Sends approval, alert and invite emails only, never outreach |
| `MAIL_FROM` | Optional sender name; empty sends as `SMTP_USER` |
| `WEBHOOK_SECRET`, `CRON_SECRET` | Any long random strings you make up |
| `DEMO_MODE` | Leave empty. `true` turns a deployment into an open demo with sample data |

### 3. Vercel

Import the repository, set **Root Directory** to `ecomatrix-outreach`, add the variables and deploy.

### 4. First admin

```bash
npm run create-admin -- anup@ecomatrix.io "Anup Rathi" "a-long-password"
```

### 5. Connect the channels

Everything is done on the **Accounts** and **Email campaigns** pages; the Instantly and Unipile dashboards are not needed day to day.

- **Mailboxes:** *Add mailbox* signs in with Google or Microsoft, or connects with a password (Gmail app password or any IMAP/SMTP). Start warmup, set the daily limit, pause or remove from the same card.
- **LinkedIn:** *Connect LinkedIn* opens Unipile's secure sign-in page and returns to the app. Reconnect or disconnect from the card.
- **Campaigns:** create, write, approve, sync, pause, delete and see results.
- **After deploying:** press *Register webhooks* (shown only on a public https address). LinkedIn then updates at once. Instantly webhooks need the Hypergrowth plan; on Growth the app reads replies, sends, bounces and unsubscribes every 10 minutes instead.

### 6. Scheduled jobs

Edit [supabase/cron.sql](supabase/cron.sql) with your app URL and `CRON_SECRET`, then run it in the Supabase SQL editor. It paces LinkedIn actions every 5 minutes, syncs Instantly every 10 minutes, moves unfinished lead searches forward every minute and runs the bounce check daily.

### 7. Before the first send

- **Settings:** add the postal address, check the signature, booking link and owner email.
- **Do not contact:** add existing clients, partners and competitors.
- **Ideal customer:** check the countries, exclusions and scoring rules.
- **Campaigns:** review the copy, pick sending mailboxes, approve, sync to Instantly.
- **LinkedIn messages:** review and approve. Nothing is sent on LinkedIn until then.
- **Master reply agent:** upload the knowledge documents and test a few replies.
- **Settings:** turn sending on. It starts **paused** on purpose.

Send a first test to addresses you own, on both channels, and reply from them to check the whole loop.

## Safety rules in the code

- The AI never sends. A reply leaves only after a person clicks send.
- Opening a link in an alert email changes nothing; sending needs a second click.
- Any reply, on either channel, stops that person's sequences on both.
- Do-not-contact is checked before queuing and again before sending.
- One switch stops all sending.

## Roles

| | Super admin | Manager | Developer |
| --- | --- | --- | --- |
| Leads visible | All | Own and unassigned | Masked |
| Bulk generate, export, delete, start automation | Yes | No | No |
| Send replies | Yes | Only if allowed in Settings | No |
| Settings and team | Yes | No | No |
| Integrations | Yes | No | Yes |

The exact rules are in `src/lib/auth.ts` and `src/lib/queries.ts`.

## Code layout

```
src/app/            pages and API routes (webhooks, cron, export)
src/components/     UI
src/lib/actions/    server actions (every change is role-checked here)
src/lib/services/   outreach, replies, campaigns
src/lib/leadgen/    ideal customer profile, sources, scoring, search engine
src/lib/integrations/  Instantly, Unipile, Claude, email
supabase/           database schema and scheduled jobs
```

`npm run typecheck` and `npm run build` should both pass before deploying.

## Good to know

- **Lead data from LinkedIn** is collected by Apify without using your LinkedIn account. Scraping is still against LinkedIn's terms, and the original build spec ruled it out, so this is a deliberate business choice.
- **Anti-spam law:** finding an email is not consent. Check your CASL basis (for example a published business address and a message relevant to the role) before emailing Canadians.
- **LinkedIn automation** carries a risk of account restriction under LinkedIn's terms. Settings offers a **manual** mode that only produces a daily task list.
- **Instantly time zones** come from a fixed list, and a campaign uses one schedule time zone, not each prospect's.
- **Not built yet** from the build spec: automatic daily job-post and tender watchers (searches are started by hand), matching against LinkedIn `Connections.csv`, market-size reports, and a screen for assigning leads to a particular manager.
