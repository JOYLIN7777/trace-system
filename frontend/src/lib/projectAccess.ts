/**
 * 项目访问权限：管理员可见全部项目；普通用户只能看到自己创建或被授权的项目。
 * 授权名单保存在项目档案的 members（用户名列表）中，由管理员在「编辑项目信息」里维护。
 */
import { getStoredUser, type AuthUser } from '@/lib/auth';

export interface ProjectPermissionShape {
  createdBy?: string;
  members?: string[];
}

export function canAccessProject(
  project: ProjectPermissionShape | null | undefined,
  user: AuthUser | null = getStoredUser(),
): boolean {
  if (!project) return false;
  if (!user) return false;
  if (user.role === 'admin') return true;
  const uname = (user.username || '').trim().toLowerCase();
  if (!uname) return false;
  if ((project.createdBy || '').trim().toLowerCase() === uname) return true;
  return (project.members ?? []).some((m) => (m || '').trim().toLowerCase() === uname);
}
