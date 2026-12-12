import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const PROTECTED = ["/guide", "/dashboard", "/lead-generator", "/icp", "/linkedin-sequence", "/leads", "/generated", "/automation", "/inbox", "/campaigns", "/reply-agent", "/accounts", "/settings", "/team", "/reports", "/tasks"];

export async function proxy(request: NextRequest) {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY;
  const demo = process.env.DEMO_MODE === "true" || (!url && process.env.NODE_ENV !== "production");
  const path = request.nextUrl.pathname;
  const isProtected = PROTECTED.some((p) => path === p || path.startsWith(`${p}/`));
  if (demo) return NextResponse.next();
  if (!url || !key) return isProtected ? NextResponse.redirect(new URL("/login", request.url)) : NextResponse.next();

  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });
  // Checks the signed session token without a round trip to Supabase on every click.
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims && isProtected) {
    const login = new URL("/login", request.url);
    login.searchParams.set("next", path + request.nextUrl.search);
    return NextResponse.redirect(login);
  }
  return response;
}

export const config = { matcher: ["/((?!_next/|brand/|favicon.ico|icon.png|api/).*)"] };
