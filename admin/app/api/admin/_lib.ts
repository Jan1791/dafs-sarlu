import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";

export type SuperAdminContext = {
  client: SupabaseClient;
  user: User;
};

export async function requireSuperAdmin(request: NextRequest): Promise<SuperAdminContext | NextResponse> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const secretKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !publishableKey || !secretKey) {
    return NextResponse.json({ error: "La gestion sécurisée des comptes n’est pas configurée sur le serveur." }, { status: 503 });
  }

  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim();
  if (!token) return NextResponse.json({ error: "Session requise." }, { status: 401 });

  const authClient = createClient(url, publishableKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: authData, error: authError } = await authClient.auth.getUser(token);
  if (authError || !authData.user) return NextResponse.json({ error: "Session expirée. Reconnectez-vous." }, { status: 401 });

  const client = createClient(url, secretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: profile, error: profileError } = await client
    .from("profiles")
    .select("is_active")
    .eq("id", authData.user.id)
    .maybeSingle();
  if (profileError || !profile?.is_active) {
    return NextResponse.json({ error: "Ce compte n’est pas actif pour l’administration." }, { status: 403 });
  }

  const { data: assignments, error: roleError } = await client
    .from("user_roles")
    .select("roles(name)")
    .eq("user_id", authData.user.id);
  if (roleError) return NextResponse.json({ error: "Les autorisations n’ont pas pu être vérifiées." }, { status: 503 });
  const isSuperAdmin = (assignments ?? []).some((assignment) => {
    const role = assignment.roles as unknown as { name?: string } | { name?: string }[] | null;
    return Array.isArray(role) ? role.some((item) => item.name === "super_admin") : role?.name === "super_admin";
  });
  if (!isSuperAdmin) return NextResponse.json({ error: "Seul un super administrateur peut gérer les comptes." }, { status: 403 });

  return { client, user: authData.user };
}

export function isErrorResponse(value: SuperAdminContext | NextResponse): value is NextResponse {
  return value instanceof NextResponse;
}
