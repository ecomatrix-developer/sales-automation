import "server-only";
import { db } from "../db";
import { getSettings, render } from "../core";
import { mergeVars, serviceFor } from "../merge";
import { dueAfter } from "../schedule";
import { sendTimes } from "./campaigns";
import type { Enrollment, Lead } from "../types";

export type StepStatus = "sent" | "scheduled" | "waiting" | "later" | "stopped";

export interface SequenceView {
  channel: "email" | "linkedin";
  title: string;
  steps: { label: string; when: string; subject: string; body: string; sent: boolean; status: StepStatus; /** When it went, or is expected to go */ date: string | null; expected: boolean }[];
}

/** Every message planned for this person, with its status and date, filled in with their details. */
export async function sequencesFor(lead: Lead, enrollments: Enrollment[]): Promise<SequenceView[]> {
  const settings = await getSettings();
  const [campaigns, messages, invites] = await Promise.all([
    db().list("campaigns"),
    db().list("messages", { lead_id: lead.id, direction: "outbound" }, { orderBy: "created_at" }),
    db().list("activity", { entity_id: lead.id, action: "linkedin.invite" }, { orderBy: "created_at" }),
  ]);
  return enrollments.flatMap((e): SequenceView[] => {
    const stopped = e.state === "stopped" || e.state === "completed";
    if (e.channel === "email") {
      const c = campaigns.find((x) => x.id === e.campaign_id);
      if (!c) return [];
      const vars = mergeVars(lead, c, settings);
      const subject = render(c.subjects[0] ?? "", vars);
      const sent = messages.filter((m) => m.channel === "email" && m.author === "sequence");
      const schedule = { ...settings, window_start: sendTimes(c, settings).from };
      let prev: Date | null = null;
      let prevDay = c.steps[0]?.day ?? 0;
      return [{
        channel: "email" as const,
        title: `Email sequence: ${c.name}`,
        steps: c.steps.map((s, i) => {
          const done = i < e.step;
          const real = sent[i]?.created_at ?? null;
          let date: string | null = real;
          const status: StepStatus = done ? "sent" : stopped ? "stopped" : prev ? "scheduled" : e.stage === "ready" ? "later" : "waiting";
          if (!done && prev) date = dueAfter(schedule, Math.max(1, s.day - prevDay), prev).toISOString();
          prev = date ? new Date(date) : prev;
          prevDay = s.day;
          return { label: `Email ${i + 1}`, when: i === 0 ? "First" : `Day ${s.day}`, subject: i === 0 ? subject : `Re: ${subject}`, body: render(s.body, vars), sent: done, status, date, expected: !done && Boolean(date) };
        }),
      }];
    }
    const vars = mergeVars(lead, serviceFor(lead, campaigns), settings);
    const { note, messages: seq } = settings.linkedin_sequence;
    const sentMsgs = messages.filter((m) => m.channel === "linkedin" && m.author === "sequence");
    const inviteAt = invites.at(-1)?.created_at ?? null;
    const accepted = e.connection_status === "accepted";
    const steps: SequenceView["steps"] = [
      { label: "Connection request", when: "First", subject: "", body: (lead.custom?.linkedin_note ? lead.custom.linkedin_note === "yes" : settings.linkedin_send_note) ? render(note, vars) : "(sent without a note)", sent: e.step > 0, status: e.step > 0 ? "sent" : stopped ? "stopped" : e.stage === "ready" ? "later" : "scheduled", date: inviteAt, expected: false },
    ];
    let prev: Date | null = null;
    let prevDay = 0;
    seq.forEach((m, i) => {
      const done = e.step > i + 1;
      const real = sentMsgs[i]?.created_at ?? null;
      let date: string | null = real;
      let status: StepStatus = done ? "sent" : stopped ? "stopped" : !accepted ? "waiting" : "scheduled";
      if (!done && !real) {
        if (i === 0 && accepted && e.next_action_at) date = e.next_action_at;
        else if (i > 0 && prev) date = dueAfter(settings, Math.max(1, m.day - prevDay), prev, m.time).toISOString();
      }
      if (!done && status === "waiting") date = null;
      prev = date ? new Date(date) : prev;
      prevDay = m.day;
      steps.push({ label: `Message ${i + 1}`, when: i === 0 ? `${settings.linkedin_first_message_hours}h after they accept` : `Day ${m.day} after accepting`, subject: "", body: render(m.body, vars), sent: done, status, date, expected: !done && Boolean(date) });
    });
    return [{ channel: "linkedin", title: "LinkedIn sequence", steps }];
  });
}
