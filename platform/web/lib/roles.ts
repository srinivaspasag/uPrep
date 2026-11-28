// Role model — mirrors the legacy CMDS access rule (Security.checkAccess):
// only staff profiles may enter the institute console; STUDENT / OFFLINE_USER
// are redirected to the learn app. Kept dependency-free so it can be imported
// from client components, server routes, and edge middleware alike.

export const STAFF_PROFILES = ["MANAGER", "TEACHER", "EDITOR", "SALESPERSON"] as const;

const STAFF_SET = new Set<string>(STAFF_PROFILES);

// True if the profile may access CMDS (institute/admin console).
export function isStaff(profile: string | null | undefined): boolean {
  return !!profile && STAFF_SET.has(profile.trim().toUpperCase());
}

// Content/resources management — legacy explicitly excludes SALESPERSON
// from content views (orgUserProfile != "SALESPERSON" checks in
// QrResources/QrPrograms templates); the other three staff profiles are
// not otherwise differentiated for content access in legacy.
const CONTENT_MANAGER_PROFILES = ["MANAGER", "TEACHER", "EDITOR"] as const;
const CONTENT_MANAGER_SET = new Set<string>(CONTENT_MANAGER_PROFILES);

export function canManageContent(profile: string | null | undefined): boolean {
  return !!profile && CONTENT_MANAGER_SET.has(profile.trim().toUpperCase());
}

// Super admin = MANAGER + isSuperAdmin flag (legacy Widgets._amISuperAdmin).
export function isSuperAdmin(profile: string | null | undefined, superFlag: boolean | undefined): boolean {
  return !!superFlag && (profile || "").trim().toUpperCase() === "MANAGER";
}

export const SESSION_COOKIE = "uprep_auth";

// Admin-only CMDS actions (MANAGER). Teachers/editors manage content, tests,
// questions and analytics, but must not change who has access: adding /
// editing / removing people, the academic structure (programs, centers,
// sections), enrolments, or institute settings. Found 2026-11-29: these
// routes only checked "is staff", so a teacher could create an admin account
// or change their own role. Enforced centrally in middleware for every write
// (non-GET) under these paths; reads stay open to staff. Reset-password and
// Login-as are checked per target in their routes (teachers: students only).
const ADMIN_ONLY_WRITE_PREFIXES = [
  "/api/cmds/tools/people", // (…/people/password is per-target, see below)
  "/api/cmds/tools/academic",
  "/api/cmds/tools/sections",
  "/api/cmds/programs",
  "/api/cmds/enroll",
  "/api/cmds/tools/organization",
  "/api/cmds/tools/organizations",
  "/api/cmds/tools/org-grants",
  "/api/cmds/tools/seller",
  "/api/cmds/tools/commerce",
  "/api/cmds/tools/devices",
  "/api/cmds/tools/signup",
  "/api/cmds/tools/referrals",
  "/api/cmds/tools/course-links",
  "/api/cmds/performance/settings", // category cut-offs
];
const PER_TARGET_PATHS = ["/api/cmds/tools/people/password"];

export function isAdminProfile(profile: string | null | undefined): boolean {
  return (profile || "").trim().toUpperCase() === "MANAGER";
}

export function isAdminOnlyRequest(pathname: string, method: string): boolean {
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return false;
  if (PER_TARGET_PATHS.some((p) => pathname === p || pathname.startsWith(p + "/"))) return false;
  return ADMIN_ONLY_WRITE_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + "/"));
}

// Teachers may reset passwords / "Login as" only for students.
export function isStudentProfile(profile: string | null | undefined): boolean {
  const p = (profile || "STUDENT").trim().toUpperCase();
  return p === "STUDENT" || p === "OFFLINE_USER";
}
