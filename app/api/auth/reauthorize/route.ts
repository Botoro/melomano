import { clearSession } from "@/lib/session";
import { redirectTo } from "@/lib/http";

export async function GET() {
  await clearSession();
  return redirectTo("/api/auth/login?reauthorize=1");
}
