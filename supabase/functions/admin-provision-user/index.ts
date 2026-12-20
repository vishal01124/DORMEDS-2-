import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: cors });

  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const authHeader = req.headers.get("Authorization") || "";

  const callerClient = createClient(url, anon, { global: { headers: { Authorization: authHeader } } });
  const { data: { user: caller }, error: callerError } = await callerClient.auth.getUser();
  if (callerError || !caller) return Response.json({ error: "Authentication required" }, { status: 401, headers: cors });

  const adminClient = createClient(url, serviceKey);
  const { data: owner, error: ownerError } = await adminClient
    .from("app_admins").select("role").eq("user_id", caller.id).eq("role", "owner").maybeSingle();
  if (ownerError || !owner) return Response.json({ error: "Super Admin permission required" }, { status: 403, headers: cors });

  try {
    const body = await req.json();
    const role = String(body.role || "");
    // Email staff approval is atomic and rechecks ownership in the database.
    if (body.email) {
      const email = String(body.email).trim().toLowerCase();
      const { data, error } = role === "service_centre"
        ? await callerClient.rpc("dormeds_approve_email_centre", {p_email:email, p_centre_id:body.centre_id})
        : await callerClient.rpc("dormeds_approve_email_staff", {p_email:email, p_role:role, p_admin_role:body.admin_role || null});
      if (error) return Response.json({ error: error.message }, { status: 400, headers: cors });
      return Response.json({ success: true, user_id: data, role }, { headers: cors });
    }
    const phone = String(body.phone || "").replace(/\D/g, "");
    const name = String(body.full_name || "").trim();
    const centreId = body.centre_id ? String(body.centre_id) : null;
    const allowed = ["pharmacy", "delivery", "admin", "service_centre"];
    if (!allowed.includes(role) || !name || !/^[6-9]\d{9}$/.test(phone)) {
      return Response.json({ error: "Provide a valid role, full name and 10-digit Indian mobile number" }, { status: 400, headers: cors });
    }
    if (role === "admin" && !["support", "counsellor"].includes(body.admin_role || "support")) {
      return Response.json({ error: "Admin role must be support or counsellor" }, { status: 400, headers: cors });
    }
    if (role === "service_centre" && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(centreId || "")) {
      return Response.json({ error: "A valid service centre ID is required" }, { status: 400, headers: cors });
    }
    if (role === "service_centre") {
      const { data: centre, error: centreLookupError } = await adminClient
        .from("service_centres").select("id,category,auth_user_id").eq("id", centreId).maybeSingle();
      if (centreLookupError || !centre || !["physio", "lab"].includes(centre.category) || centre.auth_user_id) {
        return Response.json({ error: centre?.auth_user_id ? "This centre already has an assigned login" : "Physiotherapy centre or diagnostic lab not found" }, { status: 404, headers: cors });
      }
    }
    const e164 = "+91" + phone;
    const tempPassword = crypto.randomUUID() + crypto.randomUUID();
    const { data: created, error: createError } = await adminClient.auth.admin.createUser({
      phone: e164,
      phone_confirm: true,
      password: tempPassword,
      user_metadata: { full_name: name, provisioned_role: role },
    });
    if (createError || !created.user) throw createError || new Error("Unable to create auth user");

    const { error: profileError } = await adminClient.from("user_profiles").upsert({
      user_id: created.user.id,
      full_name: name,
      phone: e164,
      role,
      admin_role: role === "admin" ? (body.admin_role || "support") : null,
      centre_id: role === "service_centre" ? centreId : null,
      status: "active",
    });
    if (profileError) {
      await adminClient.auth.admin.deleteUser(created.user.id);
      throw profileError;
    }
    if (role === "service_centre") {
      const { data: linkedCentre, error: centreError } = await adminClient.from("service_centres")
        .update({ auth_user_id: created.user.id }).eq("id", centreId).is("auth_user_id", null).select("id").maybeSingle();
      if (centreError || !linkedCentre) {
        await adminClient.auth.admin.deleteUser(created.user.id);
        throw centreError || new Error("Unable to link service centre account");
      }
    }
    return Response.json({ success: true, user_id: created.user.id, role }, { headers: cors });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Provisioning failed" }, { status: 400, headers: cors });
  }
});
