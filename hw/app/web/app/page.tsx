import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { readSessionToken, SESSION_COOKIE } from "../lib/auth";
import { homeFor } from "../lib/access";

export default async function Home() {
  const user = readSessionToken((await cookies()).get(SESSION_COOKIE)?.value);
  redirect(user ? homeFor(user.role) : "/login");
}
