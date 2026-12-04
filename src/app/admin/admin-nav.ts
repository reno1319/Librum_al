import { roleHasPermission } from "@/lib/staff-permissions";
import type { Permission, StaffRole } from "@/lib/types";

export type AdminNavItem = {
  href: string;
  label: string;
  permission: Permission;
};

// ADMIN-1A.5: the single source of truth for admin-shell navigation.
// Permission-driven, not role-name-driven -- each entry names the exact
// permission its own destination route enforces (mirrors
// src/app/admin/reports/page.tsx's requireStaff("reports.view"),
// src/app/admin/refunds/page.tsx's requireStaff("refunds.view"), and
// src/app/admin/layout.tsx's requireStaff("admin.access")), never a
// hardcoded role check like `if (role === "moderator")`. Adding a new
// admin surface later means adding one entry here with its real
// permission -- visibility then follows automatically from the existing
// role->permission matrix (src/lib/staff-permissions.ts), nothing else
// to update.
//
// ADMIN-1B PART C: Staff added, gated by staff.view (the same
// permission src/app/admin/(protected)/staff/page.tsx itself requires)
// -- a staff.view holder without staff.manage still gets the link, and
// the page renders in its own read-only mode for them, exactly like
// this codebase's every other permission-driven surface.
//
// ADMIN-1C PART C: Audit log added, gated by audit.view -- the same
// permission src/app/admin/(protected)/audit/page.tsx itself requires.
// Only owner/admin currently hold audit.view, so this is the first entry
// in this list moderator/support never see, same visibility rule as
// every other entry: driven entirely by the matrix, not a special case.
//
// ADMIN-1D PART C: Finance added, gated by finance.view -- the same
// permission src/app/admin/(protected)/finance/page.tsx itself requires.
// Owner/admin only, same as audit.view.
//
// BLOG-1C: Blog added, gated by blog.view -- the same permission
// /admin/blog itself requires. This is the first entry `editor` ever
// sees: owner/admin/editor all hold blog.view (migration 047/
// staff-permissions.ts), moderator/support do not, so this link
// appears for exactly the three roles that can actually use it, same
// visibility rule as every other entry here.
//
// F5: Librum's choice added, gated by catalog.feature -- the same
// permission /admin/librum-choice and its actions require (owner and
// admin only).
// HOME-PICKS-1: renamed "Featured picks" (Librum's choice and the three
// home page cover slots share the page); the path stays.
//
// ADMIN-1 (A2 look): the menu is now grouped -- Daily, Catalog, Money,
// Team -- and "Dashboard" is renamed "Today". Each item keeps the exact
// permission above; ADMIN_NAV_ITEMS stays the flat list, read off the
// groups in menu order.
//
// ADMIN-2-TAKEDOWN: Books (the catalogue list and each book's page with
// its Unpublish panel) added first in Catalog, as on the mockup, gated by
// reports.view -- the same permission /admin/books and /admin/books/[id]
// require (owner, admin, moderator). The panel's own actions need
// reports.resolve.
//
// PEOPLE-1: People (every account, searchable, and each person's page)
// added first in Team, gated by people.view -- the same permission
// /admin/people and /admin/people/[id] require (owner and admin only).
//
// BD13: Reader reviews (the queue of reviews waiting for approval) added
// in Daily, gated by reports.resolve -- the same permission
// /admin/reader-reviews and its actions require (owner, admin,
// moderator: Q3a).
//
// LR1 patch 2: Libraria (the category buttons) added after Featured
// picks, gated by catalog.feature -- the same permission /admin/libraria
// and its action require.
export type AdminNavGroup = {
  label: string;
  items: readonly AdminNavItem[];
};

export const ADMIN_NAV_GROUPS: readonly AdminNavGroup[] = [
  {
    label: "Daily",
    items: [
      { href: "/admin", label: "Today", permission: "admin.access" },
      { href: "/admin/reader-reviews", label: "Reader reviews", permission: "reports.resolve" },
      { href: "/admin/reports", label: "Book reports", permission: "reports.view" },
      { href: "/admin/feedback", label: "Feedback", permission: "reports.view" },
      { href: "/admin/refunds", label: "Refund requests", permission: "refunds.view" },
    ],
  },
  {
    label: "Catalog",
    items: [
      { href: "/admin/books", label: "Books", permission: "reports.view" },
      // PUB build 1 (pictures pp1 a): the Librum account's books.
      { href: "/admin/librum", label: "Librum's books", permission: "books.review" },
      { href: "/admin/librum-choice", label: "Featured picks", permission: "catalog.feature" },
      { href: "/admin/libraria", label: "Libraria", permission: "catalog.feature" },
      { href: "/admin/blog", label: "Blog", permission: "blog.view" },
    ],
  },
  {
    label: "Money",
    items: [{ href: "/admin/finance", label: "Finance", permission: "finance.view" }],
  },
  {
    label: "Team",
    items: [
      { href: "/admin/people", label: "People", permission: "people.view" },
      { href: "/admin/staff", label: "Staff", permission: "staff.view" },
      { href: "/admin/audit", label: "Audit log", permission: "audit.view" },
    ],
  },
];

export const ADMIN_NAV_ITEMS: readonly AdminNavItem[] = ADMIN_NAV_GROUPS.flatMap((group) => group.items);

// Pure visibility resolver -- every /admin/* role's nav is derived from
// this one function, driven entirely by roleHasPermission() (the same
// canonical TypeScript permission layer staff_has_permission() in SQL is
// kept in sync with), never by role identity directly.
export function resolveVisibleAdminNavItems(role: StaffRole): AdminNavItem[] {
  return ADMIN_NAV_ITEMS.filter((item) => roleHasPermission(role, item.permission));
}

// The same filter, kept in groups; a group left with no item for this
// role is dropped, so no eyebrow ever sits over an empty list.
export function resolveVisibleAdminNavGroups(role: StaffRole): AdminNavGroup[] {
  return ADMIN_NAV_GROUPS.map((group) => ({
    label: group.label,
    items: group.items.filter((item) => roleHasPermission(role, item.permission)),
  })).filter((group) => group.items.length > 0);
}

// Which menu item is the current page. Today matches /admin only; every
// other item also matches its own sub-pages (/admin/reports/<id> marks
// Book reports), so a detail page still shows where it belongs.
export function isAdminNavItemCurrent(pathname: string, href: string): boolean {
  if (href === "/admin") return pathname === "/admin";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function findCurrentAdminNavItem(
  pathname: string,
  groups: readonly AdminNavGroup[],
): AdminNavItem | null {
  for (const group of groups) {
    for (const item of group.items) {
      if (isAdminNavItemCurrent(pathname, item.href)) return item;
    }
  }
  return null;
}
