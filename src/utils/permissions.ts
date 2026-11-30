import type { UserProfile } from '../types/auth';
import type { ManagedUser, ProfileRole, SidebarMainTab } from '../types/settings';

export function resolveUserProfileRole(
  user: UserProfile | null,
  users: ManagedUser[],
  profiles: ProfileRole[]
): { isFullAdmin: boolean; permissions: Set<string> } {
  if (!user) {
    return { isFullAdmin: false, permissions: new Set() };
  }

  // Master administrator always has full access
  if (user.id === 'user-adm') {
    return { isFullAdmin: true, permissions: new Set() };
  }

  const cleanEmail = String(user.email || '').trim().toLowerCase();
  const matchedUser = users.find(
    (u) =>
      (u.id && u.id === user.id) ||
      (cleanEmail && String(u.email || '').trim().toLowerCase() === cleanEmail)
  );

  const effectiveProfileId = matchedUser?.profileId || user.profileId;

  let matchedProfile: ProfileRole | undefined;
  if (effectiveProfileId) {
    matchedProfile = profiles.find((p) => p.id === effectiveProfileId);
  }
  if (!matchedProfile && user.role) {
    const cleanRole = user.role.trim().toLowerCase();
    matchedProfile = profiles.find(
      (p) => p.name.trim().toLowerCase() === cleanRole
    );
  }

  if (matchedProfile) {
    if (matchedProfile.isSystem || matchedProfile.id === 'perfil-admin') {
      return { isFullAdmin: true, permissions: new Set() };
    }
    return {
      isFullAdmin: false,
      permissions: new Set(Array.isArray(matchedProfile.permissions) ? matchedProfile.permissions : []),
    };
  }

  // Fallback to permissions stored on the session user object
  if (user.isSystem || effectiveProfileId === 'perfil-admin') {
    return { isFullAdmin: true, permissions: new Set() };
  }

  if (Array.isArray(user.permissions)) {
    return { isFullAdmin: false, permissions: new Set(user.permissions) };
  }

  if (user.role === 'Administrador Geral') {
    return { isFullAdmin: true, permissions: new Set() };
  }

  return { isFullAdmin: false, permissions: new Set() };
}

export function canUserAccessTab(
  user: UserProfile | null,
  users: ManagedUser[],
  profiles: ProfileRole[],
  tabId: string
): boolean {
  if (!user) return false;
  if (tabId === 'inicio') return true;

  const { isFullAdmin, permissions } = resolveUserProfileRole(user, users, profiles);
  if (isFullAdmin) return true;
  return permissions.has(tabId);
}

export function getAuthorizedSidebarStructure(
  user: UserProfile | null,
  users: ManagedUser[],
  profiles: ProfileRole[],
  sidebarStructure: SidebarMainTab[]
): SidebarMainTab[] {
  if (!user) return [];

  const { isFullAdmin, permissions } = resolveUserProfileRole(user, users, profiles);
  if (isFullAdmin) return sidebarStructure;

  return sidebarStructure
    .map((mainTab) => {
      if (!mainTab.subTabs || mainTab.subTabs.length === 0) {
        return permissions.has(mainTab.id) ? mainTab : null;
      }
      const allowedSubTabs = mainTab.subTabs.filter((sub) => permissions.has(sub.id));
      if (allowedSubTabs.length === 0) return null;
      return {
        ...mainTab,
        subTabs: allowedSubTabs,
      };
    })
    .filter((tab): tab is SidebarMainTab => tab !== null);
}
