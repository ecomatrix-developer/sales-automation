import type { SetupState } from "./services/readiness";

/**
 * One description of how the tool is used. The hands-on guide, the Guide page and the
 * help assistant all read it, so they cannot drift apart.
 *
 * A target names the thing on screen to light up:
 *   "button:Add lead"   a button, by its text
 *   "field:Company"     a form field, by its label
 *   "section:Pipeline"  a panel, by its heading
 *   "css:textarea"      anything else
 *   "board"             an element marked data-tour="board"
 */
export interface GuideStep {
  title: string;
  /** Where the step happens. "/campaigns/*" means whichever campaign is open. */
  path: string;
  target?: string;
  body: string;
  /** Test data the person can drop into the form with one press: [target, value]. */
  fill?: [string, string][];
  /** Shown as an example only, because it has to be the person's own real detail. */
  example?: string;
  /** Pressing the lit-up button moves the guide on by itself. */
  click?: boolean;
  /** Ticks the step off on the Guide page once the data shows it is done. */
  done?: keyof SetupState;
}

export interface Track {
  title: string;
  summary: string;
  steps: GuideStep[];
}

const DIALOG = "css:[role=dialog][aria-modal=true]";
const BLOCK_INPUT = "css:input[placeholder^='One or many']";
const SUBJECT = "css:input[placeholder='Subject 1']";
const EMAIL_1 = "css:textarea[aria-label='Email 1']";
const NOTE = "css:textarea[aria-label='Connection note']";
const TEST_MESSAGE = "css:input[placeholder='Message from the prospect']";

const TEST_EMAIL_BODY = `Hi {{first_name}},

I came across {{company}} and wanted to reach out.

We help teams like yours with {{service}}. Would a short call next week be useful?

{{sender_signature}}`;

export const TRACKS = {
  setup: {
    title: "1. Accounts and your details",
    summary: "Your mailbox, your LinkedIn and the details every email needs.",
    steps: [
      { title: "Open Add mailbox", path: "/accounts?channel=email", target: "button:Add mailbox", click: true,
        body: "This is where email is sent from. Press the lit-up button. If your mailbox already shows on this page, just press Next." },
      { title: "Connect the mailbox", path: "/accounts?channel=email", target: DIALOG, done: "mailbox",
        body: "Press Sign in with Google or Microsoft, or fill in your name and address with a Google app password (not your normal password; the window shows how to get one) and press Connect mailbox. Already have it in Instantly? Close this window and press Sync accounts. Then press Next." },
      { title: "Connect LinkedIn", path: "/accounts?channel=linkedin", target: "button:Connect LinkedIn", done: "linkedin",
        body: "Press it and sign in on the secure page. You come back here with your profile listed, and the guide carries on." },
      { title: "Write your signature", path: "/settings", target: "field:Email signature",
        body: "This goes at the bottom of every email. Type your name, role and company.", example: "Jordan Lee\nBusiness Development, Ecomatrix Engineering" },
      { title: "Add your postal address", path: "/settings", target: "field:Postal address", done: "identity",
        body: "The law requires a real postal address in every cold email, so type your company's actual one.", example: "Unit 4, 120 King Street, Winnipeg, MB, Canada" },
      { title: "Add your booking link", path: "/settings", target: "field:Booking link",
        body: "Your calendar page, used in follow-up emails.", example: "https://calendly.com/your-name/30min" },
      { title: "Choose where alerts go", path: "/settings", target: "field:Alert and approval email",
        body: "When someone replies, an alert is sent to this address. Use your own." },
      { title: "Save your details", path: "/settings", target: "button:Save settings", click: true, body: "Press Save settings." },
      { title: "Block someone", path: "/suppression", target: BLOCK_INPUT,
        body: "Clients and competitors go here so they are never contacted. Fill in the test value and press Add. You can remove it afterwards.",
        fill: [[BLOCK_INPUT, "test-blocked@example.com"]] },
    ],
  },
  leadgen: {
    title: "2. Finding leads (preview)",
    summary: "A walk through the lead generator. Searching needs API keys that are not connected yet, so this part is look-only.",
    steps: [
      { title: "Your ideal customer", path: "/icp", target: "section:Who qualifies",
        body: "Countries, company size, roles to skip and scoring rules. The lead generator scores every result against this." },
      { title: "Say who you want in plain words", path: "/lead-generator?new=1", target: "css:#ask",
        body: "A sentence here can fill the whole form in. Searching stays off until the API keys are added, so this is a preview.",
        fill: [["css:#ask", "Mechanical consultants in Ontario who do energy modelling"]] },
      { title: "Pick the services", path: "/lead-generator?new=1", target: "section:1. Which services", body: "Choose what you are selling. This decides which companies and job titles are searched." },
      { title: "Pick where to search", path: "/lead-generator?new=1", target: "section:2. Where should we look", body: "LinkedIn, Google Maps, web pages or your own links. Sources marked as needing a key unlock once it is added." },
      { title: "Narrow it down", path: "/lead-generator?new=1", target: "section:3. Narrow it down", body: "Countries, cities, keywords and job titles." },
      { title: "Set the size and budget", path: "/lead-generator?new=1", target: "section:4. How much", body: "How many results, whether to find and check emails, and a spending limit. Start search runs it once the keys are connected." },
      { title: "Where results land", path: "/generated", target: "page", body: "People you save from a search appear here. Until then you add leads yourself, which is the next part." },
    ],
  },
  leads: {
    title: "3. Add your first lead",
    summary: "Create a test person you can safely contact.",
    steps: [
      { title: "Open Add lead", path: "/leads?channel=email", target: "button:Add lead", click: true, body: "Press Add lead. Upload CSV does the same for a whole list." },
      { title: "Fill in the person", path: "/leads?channel=email", target: DIALOG, done: "lead",
        body: "Fill in the test data, then type an email address you can read (your own second address is ideal) and, to try LinkedIn too, a colleague's profile link. Press Add lead at the bottom, then Next.",
        fill: [["field:First name", "Test"], ["field:Last name", "Person"], ["field:Job title", "Design Manager"], ["field:Company", "Test Company"], ["field:City", "Toronto"], ["field:Country", "Canada"]],
        example: "Email: yourname+test@yourcompany.com\nLinkedIn: https://www.linkedin.com/in/colleague-name" },
      { title: "Your lead is in the list", path: "/leads?channel=email", target: "css:table", body: "Click a name to see the full record. The tick box on the left selects people for actions." },
    ],
  },
  campaign: {
    title: "4. Create an email campaign",
    summary: "Make it here and it is created in Instantly for you.",
    steps: [
      { title: "Start a new campaign", path: "/campaigns", target: "button:New campaign", click: true, body: "Press New campaign." },
      { title: "Name it", path: "/campaigns", target: DIALOG,
        body: "Fill in the test data or type your own, then press Next.",
        fill: [["field:Campaign name", "My test campaign"], ["field:Who it targets", "Mechanical consultants in Ontario"], ["field:Service offered", "energy modelling"]] },
      { title: "Create it", path: "/campaigns", target: "button:Create campaign", click: true, body: "Press Create campaign. The editor opens." },
      { title: "Write the subject", path: "/campaigns/*", target: SUBJECT,
        body: "Words in {{ }} are replaced with each person's details.",
        fill: [[SUBJECT, "{{first_name}}, a quick question about {{company}}"]] },
      { title: "Write the first email", path: "/campaigns/*", target: EMAIL_1,
        body: "Keep it short, with no links in email 1. The preview shows what your lead will read.",
        fill: [[EMAIL_1, TEST_EMAIL_BODY]] },
      { title: "Add a follow-up (optional)", path: "/campaigns/*", target: "button:Step", body: "Press Step to add an email that goes a few days later if there is no reply." },
      { title: "Choose the sending mailbox", path: "/campaigns/*", target: "field:Sending mailboxes", body: "Tick the mailbox this campaign sends from. If none is listed, finish part 1 first." },
      { title: "Save it", path: "/campaigns/*", target: "button:Save changes", click: true, body: "Press Save changes." },
      { title: "Create it in Instantly", path: "/campaigns/*", target: "button:Approve and sync", done: "campaign",
        body: "Press Approve and sync and confirm. This creates the campaign in Instantly. Nothing is sent yet. If something is missing, the yellow box says what." },
    ],
  },
  email: {
    title: "5. Send the email",
    summary: "Queue your lead, switch sending on and move the card.",
    steps: [
      { title: "Select your lead", path: "/leads?channel=email", target: "css:table", body: "Tick the box next to your test person. A Send to automation button appears above the list. Then press Next." },
      { title: "Send to automation", path: "/leads?channel=email", target: "button:Send to automation", click: true, body: "Press it." },
      { title: "Choose the campaign", path: "/leads?channel=email", target: DIALOG, done: "queued",
        body: "Pick your campaign and press Send to automation. The person goes to the board and nothing is contacted yet. Then press Next." },
      { title: "Set when emails may go", path: "/automation?channel=email", target: "button:Schedule and limits",
        body: "Open it to choose days, hours, time zone and the daily limit. For a test, include today and the current hour. Save, then press Next." },
      { title: "Switch sending on", path: "/automation?channel=email", target: "sending-controls", done: "sending",
        body: "Press Turn sending on. This panel also lists anything still missing, with a link to fix it." },
      { title: "Move the card", path: "/automation?channel=email", target: "board", done: "started",
        body: "Drag your card from Ready for automation to Automation started, check the summary and press Start. That is the moment outreach begins. To undo before anything is sent, drag it back." },
    ],
  },
  linkedin: {
    title: "6. LinkedIn outreach",
    summary: "Write the messages, then send a connection request.",
    steps: [
      { title: "Write the invitation note", path: "/linkedin-sequence", target: NOTE,
        body: "Sent with your connection request, up to 300 characters.",
        fill: [[NOTE, "Hi {{first_name}}, I work with teams like {{company}} on {{service}}. Happy to connect."]] },
      { title: "Approve the messages", path: "/linkedin-sequence", target: "button:Save and approve", done: "sequence",
        body: "Check the follow-up messages in the other tabs, then press Save and approve. Nothing goes on LinkedIn without this." },
      { title: "Select your lead", path: "/leads?channel=linkedin", target: "css:table", body: "Tick a person who has a LinkedIn link and is not already your connection. Then press Next." },
      { title: "Send to automation", path: "/leads?channel=linkedin", target: "button:Send to automation", click: true, body: "Press it." },
      { title: "Confirm", path: "/leads?channel=linkedin", target: DIALOG, body: "Press Send to automation, then Next." },
      { title: "Move the card", path: "/automation?channel=linkedin", target: "board",
        body: "With sending on, drag the card to Automation started and confirm. The request goes within a few minutes inside your hours. The card then moves by itself: Request sent, Request accepted, Message sent, Follow-up sent." },
    ],
  },
  agent: {
    title: "7. Teach the AI reply agent",
    summary: "Edit its instructions, give it facts and try it on test messages.",
    steps: [
      { title: "Its instructions", path: "/reply-agent", target: "section:Master prompt",
        body: "This is how the AI writes replies: its tone and its rules. Edit any line, then press Publish new version. Older versions are kept, so you can always go back." },
      { title: "Give it facts", path: "/reply-agent", target: "section:Knowledge documents",
        body: "Upload a service sheet or paste text, then press Add. The AI only states facts it finds here, so add real ones.", example: "We deliver energy models in IES-VE for projects in Canada and the US." },
      { title: "Try it with a test message", path: "/reply-agent", target: "section:Test the agent",
        body: "Fill in the test message and press Test, or press one of the ready-made questions. You see the reply it would write. Nothing is sent to anyone.",
        fill: [[TEST_MESSAGE, "Sounds interesting. What would a small pilot project look like?"]] },
    ],
  },
  replies: {
    title: "8. Replies and results",
    summary: "Approve what the AI drafted and watch the numbers.",
    steps: [
      { title: "Approve replies", path: "/inbox?channel=email", target: "page", done: "reply",
        body: "When your lead replies, their sequence stops and a draft appears here. Edit it or ask for a rewrite, then press Send reply. To try it, reply to your own test email, then press Check now on the board." },
      { title: "See how it is going", path: "/dashboard", target: "page", body: "Leads, contacted, replies, meetings and drafts waiting for you. Switch between Email and LinkedIn at the top." },
      { title: "Add your team", path: "/settings", target: "section:Team and roles", body: "Invite teammates and choose their role. That is the whole tool. You can reopen any part from Guide." },
    ],
  },
} satisfies Record<string, Track> as Record<"setup" | "leadgen" | "leads" | "campaign" | "email" | "linkedin" | "agent" | "replies", Track>;

export type TrackId = keyof typeof TRACKS;
export const TRACK_IDS = Object.keys(TRACKS) as TrackId[];
