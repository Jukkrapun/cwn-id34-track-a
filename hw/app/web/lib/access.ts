// G12 · role-based access for every page and API.

export type Role = "submitter" | "reviewer" | "admin";

export interface SessionUser {
  id: number;
  username: string;
  role: Role;
  unit: string | null;
}

export type Permission = "submit" | "results" | "override" | "report" | "telemetry";

const MATRIX: Record<Role, readonly Permission[]> = {
  submitter: ["submit", "results"],
  reviewer: ["results", "override", "report"],
  admin: ["telemetry"],
};

export function can(user: SessionUser | null | undefined, permission: Permission): boolean {
  if (!user) return false;
  return MATRIX[user.role]?.includes(permission) ?? false;
}

/** Units whose items the user may see on /results · null = every unit · [] = none. */
export function visibleUnits(user: SessionUser | null | undefined): string[] | null {
  if (!can(user, "results")) return [];
  if (user!.role === "reviewer") return null;
  return user!.unit ? [user!.unit] : [];
}

export function canSeeItem(user: SessionUser | null | undefined, itemUnit: string): boolean {
  const units = visibleUnits(user);
  return units === null || units.includes(itemUnit);
}

/** API guard · 401 when not logged in, 403 when the role lacks the permission, null when allowed. */
export function apiDenied(user: SessionUser | null | undefined, permission: Permission): 401 | 403 | null {
  if (!user) return 401;
  return can(user, permission) ? null : 403;
}

const PAGE_PERMISSION: Record<string, Permission> = {
  "/submit": "submit",
  "/results": "results",
  "/report": "report",
  "/telemetry": "telemetry",
};

export function pagePermission(pathname: string): Permission | null {
  const base = "/" + (pathname.split("/")[1] ?? "");
  return PAGE_PERMISSION[base] ?? null;
}

/** Page guard · true when the user may open the page; otherwise the page redirects to /login. */
export function canOpenPage(user: SessionUser | null | undefined, pathname: string): boolean {
  const permission = pagePermission(pathname);
  if (permission === null) return true;
  return can(user, permission);
}

/** Landing page after login. */
export function homeFor(role: Role): string {
  if (role === "submitter") return "/submit";
  if (role === "reviewer") return "/results";
  return "/telemetry";
}
