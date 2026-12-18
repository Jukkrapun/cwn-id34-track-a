import { apiDenied, type Permission, type SessionUser } from "./access";
import { userFromCookieHeader } from "./auth";

export function authorize(req: Request, permission: Permission): SessionUser | Response {
  const user = userFromCookieHeader(req.headers.get("cookie"));
  const status = apiDenied(user, permission);
  if (status) return Response.json({ error: status === 401 ? "กรุณาเข้าสู่ระบบ" : "ไม่มีสิทธิ์" }, { status });
  return user!;
}

export function testAccess(req: Request) {
  return process.env.ENABLE_TEST_API === "1" && !!process.env.TEST_KEY &&
    req.headers.get("x-test-key") === process.env.TEST_KEY;
}

export async function fields(req: Request): Promise<Record<string, unknown>> {
  try {
    if (req.headers.get("content-type")?.includes("application/json")) {
      const data = await req.json();
      return data && typeof data === "object" ? data : {};
    }
    return Object.fromEntries(await req.formData());
  } catch {
    return {};
  }
}
