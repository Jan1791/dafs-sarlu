import { NextResponse, type NextRequest } from "next/server";
import { isErrorResponse, requireSuperAdmin } from "../../_lib";

export const runtime = "nodejs";

export async function DELETE(request: NextRequest, context: { params: Promise<{ userId: string }> }) {
  const authorization = await requireSuperAdmin(request);
  if (isErrorResponse(authorization)) return authorization;
  const { userId } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(userId)) {
    return NextResponse.json({ error: "Identifiant de compte invalide." }, { status: 400 });
  }
  if (authorization.user.id === userId) {
    return NextResponse.json({ error: "Vous ne pouvez pas supprimer votre propre compte." }, { status: 400 });
  }

  const { data: assignments, error: roleError } = await authorization.client
    .from("user_roles")
    .select("roles(name)")
    .eq("user_id", userId);
  if (roleError) return NextResponse.json({ error: "Le rôle du compte n’a pas pu être vérifié." }, { status: 503 });
  const isSuperAdmin = (assignments ?? []).some((assignment) => {
    const role = assignment.roles as unknown as { name?: string } | { name?: string }[] | null;
    return Array.isArray(role) ? role.some((item) => item.name === "super_admin") : role?.name === "super_admin";
  });
  if (isSuperAdmin) {
    return NextResponse.json({ error: "Un compte super administrateur ne peut pas être supprimé depuis cet écran." }, { status: 403 });
  }

  const { error } = await authorization.client.auth.admin.deleteUser(userId);
  if (error) return NextResponse.json({ error: "Le compte n’a pas pu être supprimé." }, { status: 503 });
  return NextResponse.json({ ok: true });
}
