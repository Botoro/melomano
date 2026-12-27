import { getAccessToken } from "@/lib/session";
import { json } from "@/lib/http";

// Lo usa el Web Playback SDK en el navegador del propio usuario.
export async function GET() {
  const accessToken = await getAccessToken();
  if (!accessToken) return json({ error: "No autenticado" }, 401);
  return json({ accessToken });
}
