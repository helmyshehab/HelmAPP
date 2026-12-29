import { type NextRequest } from "next/server";
import { updateSession } from "./lib/supabase/middleware";

export async function middleware(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  matcher: [
    "/account-deletion/request",
    "/build",
    "/build/:path*",
    "/login",
    "/login/:path*",
    "/quotes",
    "/quotes/:path*",
    "/trips",
    "/trips/:path*",
  ],
};
