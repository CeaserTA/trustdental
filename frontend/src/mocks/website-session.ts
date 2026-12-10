import { HttpResponse } from "msw";
import type { PermissionAction } from "@/lib/permissions";
import { can } from "@/lib/permissions";
import { loadMockDb, saveMockDb, type MockDatabase, type MockUserRecord } from "@/mocks/db";

export function mockError(status: number, message: string) {
  return HttpResponse.json({ message }, { status });
}

export function withWebsiteSession(
  enabled: boolean, permission: PermissionAction,
  handle: (db: MockDatabase, user: MockUserRecord) => Response,
) {
  if (!enabled) return mockError(404, "This feature is unavailable.");
  const db = loadMockDb();
  const user = db.users.find(item => item.id === db.currentUserId && item.is_active);
  if (!user) return mockError(401, "Your session has expired. Please sign in again.");
  if (!can(user.role, permission)) return mockError(403, "You do not have permission to perform this action.");
  return handle(db, user);
}

export async function readMockJson(request: Request): Promise<unknown> {
  return request.json().catch(() => null);
}

export function saveWebsiteMock(db: MockDatabase, response: Response) {
  try {
    saveMockDb(db, true);
    return response;
  } catch {
    return mockError(507, "Browser storage is full or unavailable. Your changes were not saved.");
  }
}
