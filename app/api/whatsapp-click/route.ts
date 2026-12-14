import { createClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";

export const runtime = "nodejs";

const windowMs = 15 * 60 * 1000;
const maxRequestsPerWindow = 12;
const requestCounts = new Map<string, { count: number; expiresAt: number }>();
const subjectTypes = ["property", "plan", "service", "general"] as const;

function tooManyRequests(ip: string) {
  const now = Date.now();
  for (const [key, entry] of requestCounts) {
    if (entry.expiresAt <= now) requestCounts.delete(key);
  }
  const entry = requestCounts.get(ip);
  if (!entry || entry.expiresAt <= now) {
    requestCounts.set(ip, { count: 1, expiresAt: now + windowMs });
    return false;
  }
  entry.count += 1;
  return entry.count > maxRequestsPerWindow;
}

export async function POST(request: NextRequest) {
  const bodySize = Number(request.headers.get("content-length") ?? 0);
  if (bodySize > 8000) {
    return NextResponse.json({ error: "La demande est trop volumineuse." }, { status: 413 });
  }

  const ip =
    request.headers.get("cf-connecting-ip") ??
    request.headers.get("x-real-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown";
  if (tooManyRequests(ip)) {
    return NextResponse.json({ error: "Trop de demandes. Réessayez dans quelques minutes." }, { status: 429 });
  }

  let payload: Record<string, unknown>;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "La demande envoyée est invalide." }, { status: 400 });
  }

  const subjectType = String(payload.subjectType ?? "general");
  const subjectTitle = typeof payload.subjectTitle === "string" ? payload.subjectTitle.trim() : "";
  const message = typeof payload.message === "string" ? payload.message.trim() : "";
  if (
    !subjectTypes.includes(subjectType as (typeof subjectTypes)[number]) ||
    !subjectTitle ||
    subjectTitle.length > 160 ||
    message.length > 2000
  ) {
    return NextResponse.json({ error: "Vérifiez les informations de la demande." }, { status: 400 });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    return NextResponse.json({ error: "Le suivi des demandes n’est pas configuré." }, { status: 503 });
  }

  const client = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(8000) }) },
  });
  const type = subjectType === "property" ? "property" : subjectType === "plan" ? "plan" : "general";
  const inquiryMessage = [
    "Demande initiée depuis le bouton WhatsApp du site.",
    message ? `Message préparé : ${message}` : "Aucun message prérempli.",
    "Les coordonnées du visiteur ne sont pas communiquées au site.",
  ].join("\n");
  const { error } = await client.from("inquiries").insert({
    inquiry_type: type,
    full_name: "Visiteur via WhatsApp",
    subject: `WhatsApp · ${subjectTitle}`.slice(0, 200),
    message: inquiryMessage,
    source: "whatsapp_cta",
  });

  if (error) {
    return NextResponse.json({ error: "La demande n’a pas pu être enregistrée." }, { status: 503 });
  }
  return NextResponse.json({ ok: true }, { status: 201 });
}
