import { getAccessToken } from "@/lib/session";
import { json } from "@/lib/http";

// Lo usa el Web Playback SDK en el navegador del propio usuario.
export async function GET() {
  const accessToken = await getAccessToken();
  const response = accessToken
    ? json({ accessToken })
    : json({ error: "No autenticado" }, 401);
  response.headers.set("Cache-Control", "private, no-store, max-age=0");
  return response;
}
