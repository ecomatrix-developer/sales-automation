import { z } from "zod";
import { currentUser } from "@/lib/auth";
import { getSettings } from "@/lib/core";
import { env, isDemo } from "@/lib/env";
import { streamAnswer } from "@/lib/services/assistant";

export const maxDuration = 60;

const Body = z.object({
  path: z.string().max(200),
  messages: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().min(1).max(6000) })).min(1).max(24),
});

const text = (message: string, status = 200) => new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });

export async function POST(request: Request) {
  if (!(await currentUser())) return text("Please sign in again.", 401);
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success || parsed.data.messages.at(-1)!.role !== "user") return text("That message could not be read. Try a shorter one.", 400);
  if (!env.anthropicKey)
    return text(isDemo ? "Demo mode: add ANTHROPIC_API_KEY to chat with the assistant. The Guide page (/guide) walks through every step." : "The assistant is not connected. Set ANTHROPIC_API_KEY.", isDemo ? 200 : 503);

  // The API needs the first turn to be the person's.
  const history = parsed.data.messages.slice(parsed.data.messages.findIndex((m) => m.role === "user"));
  try {
    const stream = await streamAnswer(history, parsed.data.path, (await getSettings()).ai_model);
    const encoder = new TextEncoder();
    return new Response(
      new ReadableStream({
        async start(controller) {
          try {
            for await (const event of stream)
              if (event.type === "content_block_delta" && event.delta.type === "text_delta") controller.enqueue(encoder.encode(event.delta.text));
            if ((await stream.finalMessage()).stop_reason === "refusal") controller.enqueue(encoder.encode("I can't help with that one. Ask me about using the tool."));
          } catch (e) {
            console.error("assistant:", (e as Error).message);
            controller.enqueue(encoder.encode("\n\nThe assistant was interrupted. Please ask again."));
          }
          controller.close();
        },
        cancel() {
          stream.abort();
        },
      }),
      { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } },
    );
  } catch (e) {
    console.error("assistant:", (e as Error).message);
    return text("The assistant is unavailable right now. Please try again.", 502);
  }
}
