import { getDb } from "@/lib/db";
import { getProfileId } from "@/lib/session";
import { json } from "@/lib/http";

export async function GET() {
  const profileId = await getProfileId();
  if (!profileId) return json({ error: "No autenticado" }, 401);

  const { data, error } = await getDb()
    .from("profiles")
    .select("display_name")
    .eq("id", profileId)
    .single();
  if (error) return json({ error: error.message }, 500);

  return json({ displayName: data.display_name });
}
