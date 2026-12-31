// Only a verified DORMEDS owner may create an email/password staff admin.
// Deploy as create-staff-admin; never put the service key in the website.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};
const reply = (status, body) => Response.json(body, { status, headers: cors });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply(405, { code: "method_not_allowed" });

  const token = req.headers.get("Authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (!token) return reply(401, { code: "authentication_required" });
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return reply(503, { code: "function_not_configured" });

  try {
    const caller = createClient(url, anon, {
      global: { headers: { Authorization: "Bearer " + token } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: identity, error: identityError } = await caller.auth.getUser(token);
    if (identityError || !identity?.user) return reply(401, { code: "authentication_required" });
    const { data: owner, error: ownerError } = await caller.rpc("dormeds_is_owner");
    if (ownerError || owner !== true) return reply(403, { code: "owner_required" });

    let body;
    try { body = await req.json(); } catch { return reply(400, { code: "invalid_fields" }); }
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const name = typeof body?.full_name === "string" ? body.full_name.trim() : "";
    const password = typeof body?.password === "string" ? body.password : "";
    const permission = body?.admin_role;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 ||
        !name || name.length > 120 || /[\u0000-\u001f\u007f]/.test(name) ||
        password.length < 12 || new TextEncoder().encode(password).length > 72 ||
        !["support", "counsellor"].includes(permission) || body?.identity_verified !== true) {
      return reply(400, { code: "invalid_fields" });
    }

    // Only after the owner check, use the server-side Auth administration API.
    // createUser refuses duplicate emails; never update any existing account.
    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email, password, email_confirm: true, user_metadata: { full_name: name },
    });
    if (createError || !created?.user?.id) {
      const duplicate = ["email_exists", "user_already_exists", "identity_already_exists"].includes(createError?.code) ||
        /already (registered|exists|been registered)/i.test(createError?.message || "");
      return reply(duplicate ? 409 : 400, { code: duplicate ? "email_exists" : "create_failed" });
    }
    const id = created.user.id;
    // Existing database RPC rechecks owner permission and only promotes the new, confirmed account.
    // Never assign roles from user_metadata or accept an arbitrary role from the request.
    let approved = false;
    try {
      const result = await caller.rpc("dormeds_approve_email_staff", {
        p_email: email, p_role: "admin", p_admin_role: permission,
      });
      approved = !result.error && result.data === id;
    } catch { /* verify outcome below */ }
    if (!approved) {
      // A response may be lost after the transaction commits. Do not delete a promoted account.
      const { data: profile, error: lookupError } = await admin.from("user_profiles")
        .select("role,admin_role,status").eq("user_id", id).maybeSingle();
      if (lookupError) return reply(503, { code: "creation_status_unknown" });
      if (profile?.role === "admin" && profile.admin_role === permission && profile.status === "active") {
        approved = true;
      } else if (!profile || profile.role === "customer") {
        // Only a freshly created account may be rolled back, never a duplicate or existing account.
        const { error: deleteError } = await admin.auth.admin.deleteUser(id);
        return reply(deleteError ? 503 : 400, { code: deleteError ? "creation_status_unknown" : "approval_failed" });
      } else {
        return reply(503, { code: "creation_status_unknown" });
      }
    }
    return reply(200, { success: approved, user_id: id, email, admin_role: permission });
  } catch {
    // Never return raw exceptions, request bodies, passwords or tokens.
    return reply(503, { code: "creation_status_unknown" });
  }
});
