import { Router, type IRouter } from "express";
import { AskSupportBody, AskSupportResponse } from "@workspace/api-zod";
import { generateSupportReply, type SupportMessage, FreeAiUnavailableError } from "../lib/support-ai";
import { requireAuthenticatedUser } from "../lib/supabase-auth";

const router: IRouter = Router();
const requestWindows = new Map<string, { startedAt: number; count: number }>();
const SUPPORT_REQUESTS_PER_MINUTE = 20;

function consumeSupportRequest(userId: string): boolean {
  const now = Date.now();
  if (requestWindows.size > 2_000) {
    for (const [id, window] of requestWindows) {
      if (now - window.startedAt >= 60_000) requestWindows.delete(id);
    }
  }
  const current = requestWindows.get(userId);
  if (!current || now - current.startedAt >= 60_000) {
    requestWindows.set(userId, { startedAt: now, count: 1 });
    return true;
  }
  if (current.count >= SUPPORT_REQUESTS_PER_MINUTE) return false;
  current.count += 1;
  return true;
}

router.post("/support/chat", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;

  const input = AskSupportBody.safeParse(req.body);
  if (!input.success || input.data.messages.at(-1)?.role !== "user") {
    res.status(400).json({ error: "Send a message to the support assistant to continue." });
    return;
  }
  if (!consumeSupportRequest(authUser.id)) {
    res.status(429).json({ error: "Please wait a moment before sending another support message." });
    return;
  }

  try {
    const reply = await generateSupportReply(input.data.messages as SupportMessage[]);
    const output = AskSupportResponse.safeParse({ reply });
    if (!output.success) {
      res.status(502).json({ error: "The support assistant returned an invalid reply." });
      return;
    }
    res.json(output.data);
  } catch (error) {
    const status = error instanceof FreeAiUnavailableError ? error.status : undefined;
    req.log.warn({ provider: "groq", status }, "Free AI support request failed");
    res.status(503).json({
      error: "AI support is temporarily unavailable. Use the WhatsApp support button for extra help.",
    });
  }
});

export default router;
