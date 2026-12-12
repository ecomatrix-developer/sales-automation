import "server-only";
import { db } from "../db";
import { getSettings, render } from "../core";
import { mergeVars, serviceFor } from "../merge";
import type { Enrollment, Lead } from "../types";

export interface SequenceView {
  channel: "email" | "linkedin";
  title: string;
  steps: { label: string; when: string; subject: string; body: string; sent: boolean }[];
}

/** Every message planned for this person, filled in with their details. */
export async function sequencesFor(lead: Lead, enrollments: Enrollment[]): Promise<SequenceView[]> {
  const settings = await getSettings();
  const campaigns = await db().list("campaigns");
  return enrollments.flatMap((e): SequenceView[] => {
    if (e.channel === "email") {
      const c = campaigns.find((x) => x.id === e.campaign_id);
      if (!c) return [];
      const vars = mergeVars(lead, c, settings);
      const subject = render(c.subjects[0] ?? "", vars);
      return [{
        channel: "email",
        title: `Email sequence: ${c.name}`,
        steps: c.steps.map((s, i) => ({ label: `Email ${i + 1}`, when: i === 0 ? "First" : `Day ${s.day}`, subject: i === 0 ? subject : `Re: ${subject}`, body: render(s.body, vars), sent: i < e.step })),
      }];
    }
    const vars = mergeVars(lead, serviceFor(lead, campaigns), settings);
    const { note, messages } = settings.linkedin_sequence;
    return [{
      channel: "linkedin",
      title: "LinkedIn sequence",
      steps: [
        { label: "Connection request", when: "First", subject: "", body: (lead.custom?.linkedin_note ? lead.custom.linkedin_note === "yes" : settings.linkedin_send_note) ? render(note, vars) : "(sent without a note)", sent: e.step > 0 },
        ...messages.map((m, i) => ({ label: `Message ${i + 1}`, when: i === 0 ? "After they accept" : `Day ${m.day} after accepting`, subject: "", body: render(m.body, vars), sent: e.step > i + 1 })),
      ],
    }];
  });
}
