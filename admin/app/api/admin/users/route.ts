import { NextResponse, type NextRequest } from "next/server";
import { isErrorResponse, requireSuperAdmin } from "../_lib";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(request: NextRequest) {
  const context = await requireSuperAdmin(request);
  if (isErrorResponse(context)) return context;

  const users = [];
  for (let page = 1; ; page += 1) {
    const { data, error } = await context.client.auth.admin.listUsers({ page, perPage: 100 });
    if (error) return NextResponse.json({ error: "La liste des comptes n’a pas pu être chargée." }, { status: 503 });
    users.push(...data.users);
    if (data.users.length < 100) break;
  }

  const ids = users.map((user) => user.id);
  if (!ids.length) return NextResponse.json({ users: [] }, { headers: { "Cache-Control": "no-store" } });
  const [{ data: profiles, error: profilesError }, { data: assignments, error: assignmentsError }] = await Promise.all([
    context.client.from("profiles").select("id, first_name, last_name, is_active").in("id", ids),
    context.client.from("user_roles").select("user_id, roles(display_name, name)").in("user_id", ids),
  ]);
  if (profilesError || assignmentsError) {
    return NextResponse.json({ error: "Les profils et rôles n’ont pas pu être chargés." }, { status: 503 });
  }

  const profileById = new Map((profiles ?? []).map((profile) => [profile.id, profile]));
  const rolesByUser = new Map<string, string[]>();
  for (const assignment of assignments ?? []) {
    const role = assignment.roles as unknown as { display_name?: string; name?: string } | { display_name?: string; name?: string }[] | null;
    const label = Array.isArray(role) ? role[0]?.display_name ?? role[0]?.name : role?.display_name ?? role?.name;
    if (!label) continue;
    rolesByUser.set(assignment.user_id, [...(rolesByUser.get(assignment.user_id) ?? []), label]);
  }

  return NextResponse.json({
    users: users.map((user) => {
      const profile = profileById.get(user.id);
      return {
        id: user.id,
        email: user.email ?? "",
        firstName: profile?.first_name ?? user.user_metadata?.first_name ?? "",
        lastName: profile?.last_name ?? user.user_metadata?.last_name ?? "",
        active: profile?.is_active === true,
        roles: rolesByUser.get(user.id) ?? [],
        confirmedAt: user.email_confirmed_at,
        lastSignInAt: user.last_sign_in_at,
        createdAt: user.created_at,
      };
    }),
  }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  const context = await requireSuperAdmin(request);
  if (isErrorResponse(context)) return context;

  let payload: Record<string, unknown>;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Les informations du compte sont invalides." }, { status: 400 });
  }
  const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
  const firstName = typeof payload.firstName === "string" ? payload.firstName.trim() : "";
  const lastName = typeof payload.lastName === "string" ? payload.lastName.trim() : "";
  const roleName = typeof payload.role === "string" ? payload.role : "";
  const allowedRoles = ["admin", "property_manager", "architectural_manager", "estimate_manager", "content_editor"];
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 255 || firstName.length > 100 || lastName.length > 100 || !allowedRoles.includes(roleName)) {
    return NextResponse.json({ error: "Vérifiez l’adresse e-mail, le nom et le rôle." }, { status: 400 });
  }

  const { data: invited, error: inviteError } = await context.client.auth.admin.inviteUserByEmail(email, {
    data: { first_name: firstName, last_name: lastName },
  });
  if (inviteError || !invited.user) {
    return NextResponse.json({ error: inviteError?.message ?? "L’invitation n’a pas pu être envoyée." }, { status: 400 });
  }

  const { data: role, error: roleError } = await context.client.from("roles").select("id").eq("name", roleName).single();
  if (roleError || !role) {
    await context.client.auth.admin.deleteUser(invited.user.id);
    return NextResponse.json({ error: "Le rôle sélectionné n’existe pas." }, { status: 503 });
  }
  const { error: assignmentError } = await context.client.from("user_roles").insert({
    user_id: invited.user.id,
    role_id: role.id,
    assigned_by: context.user.id,
  });
  if (assignmentError) {
    await context.client.auth.admin.deleteUser(invited.user.id);
    return NextResponse.json({ error: "Le rôle n’a pas pu être attribué à ce compte." }, { status: 503 });
  }
  const { error: profileError } = await context.client.from("profiles").update({
    first_name: firstName || null,
    last_name: lastName || null,
    is_active: true,
  }).eq("id", invited.user.id);
  if (profileError) {
    await context.client.auth.admin.deleteUser(invited.user.id);
    return NextResponse.json({ error: "Le profil du compte n’a pas pu être activé." }, { status: 503 });
  }

  return NextResponse.json({ ok: true, message: "Invitation envoyée par e-mail." }, { status: 201 });
}
