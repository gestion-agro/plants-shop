// Création de comptes par un prof (clé service_role côté serveur uniquement)
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const pwd = () => { const c = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"; const a = crypto.getRandomValues(new Uint32Array(12)); return Array.from(a, (x) => c[x % c.length]).join(""); };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const url = Deno.env.get("SUPABASE_URL")!;
  const caller = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
  const { data: u } = await caller.auth.getUser();
  if (!u?.user) return json({ error: "Non connecté" }, 401);
  const { data: me } = await caller.from("profiles").select("role,actif").eq("id", u.user.id).single();
  if (!me || !me.actif || me.role !== "prof") return json({ error: "Réservé aux professeurs" }, 403);

  const { users } = await req.json();
  if (!Array.isArray(users) || users.length === 0 || users.length > 200) return json({ error: "Liste invalide (1 à 200)" }, 400);
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const out = [];
  for (const x of users) {
    const email = String(x.email ?? "").trim().toLowerCase();
    const role = x.role === "prof" ? "prof" : "eleve";
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { out.push({ email, error: "e-mail invalide" }); continue; }
    const password = pwd();
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error || !data.user) { out.push({ email, error: error?.message ?? "échec" }); continue; }
    const { error: e2 } = await admin.from("profiles").insert({ id: data.user.id, prenom: x.prenom ?? "", nom: x.nom ?? "", role });
    out.push(e2 ? { email, error: e2.message } : { email, prenom: x.prenom, nom: x.nom, role, password });
  }
  return json({ results: out });
});
