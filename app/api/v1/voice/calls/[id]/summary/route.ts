import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";
import { resolveAuthDual } from "@/lib/api/auth-dual";
import { ok, fail } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { createAdminClient } from "@/lib/supabase/admin";
import { summarizeCall } from "@/lib/cadence/call-summary";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const requestId = randomUUID();
  const auth = await resolveAuthDual(req, {
    requestId,
    resource: "cadences",
    role: "admin",
    scope: "mcp:write",
  });
  if (!auth.ok) return auth.response;
  const org = auth.organizationId;
  const { id: callId } = await params;
  const admin = createAdminClient();

  const { data: call, error: fetchErr } = await admin
    .from("voice_calls")
    .select("transcription, duration_seconds")
    .eq("id", callId)
    .eq("organization_id", org)
    .single();

  if (fetchErr || !call)
    return fail("not_found", "Ligacao nao encontrada", 404, { requestId, headers });

  if (!call.transcription)
    return fail("validation", "Ligacao sem transcricao", 400, { requestId, headers });

  const summary = await summarizeCall(admin, org, callId, call.transcription, call.duration_seconds ?? 0);

  await audit({
    action: "voz.resumo_gerado",
    organizationId: org,
    actorUserId: auth.actor.type === "user" ? auth.actor.id : null,
    actorApiTokenId: auth.apiTokenId ?? null,
    resourceType: "voice_call",
    resourceId: callId,
    metadata: { sentiment: summary.sentiment },
    requestId,
  });

  return ok(summary, { requestId, headers });
}
