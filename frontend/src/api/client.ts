/** API客户端：当前基于种子数据模拟异步请求，后端就绪后替换requestXXX内部实现即可，界面无需改动 */
import { useQuery } from '@tanstack/react-query';
import {
  projectArchives,
  interfaceArchives,
  changeRecords,
  opsRunbooks,
  fieldDictionary,
  buildDashboardStats,
} from './mock';
import type { DashboardStats } from '@/types';

// 模拟网络延迟，让加载态可被观察；后端就绪后删除
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** 工作台统计 */
export function useDashboardStats() {
  return useQuery<DashboardStats>({
    queryKey: ['dashboard', 'stats'],
    queryFn: async () => {
      await delay(400);
      return buildDashboardStats();
    },
    staleTime: 60_000,
  });
}

/** 变更记录列表 */
export function useChangeRecords() {
  return useQuery({
    queryKey: ['changes'],
    queryFn: async () => {
      await delay(350);
      return [...changeRecords].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
  });
}

/** 接口档案列表 */
export function useInterfaceArchives() {
  return useQuery({
    queryKey: ['interfaces'],
    queryFn: async () => {
      await delay(350);
      return interfaceArchives;
    },
  });
}

/** 项目档案列表 */
export function useProjectArchives() {
  return useQuery({
    queryKey: ['projects'],
    queryFn: async () => {
      await delay(300);
      return projectArchives;
    },
  });
}

/** 运维手册列表 */
export function useOpsRunbooks() {
  return useQuery({
    queryKey: ['ops'],
    queryFn: async () => {
      await delay(300);
      return opsRunbooks;
    },
  });
}

/** 字段字典 */
export function useFieldDictionary() {
  return useQuery({
    queryKey: ['field-dictionary'],
    queryFn: async () => {
      await delay(200);
      return fieldDictionary;
    },
  });
}
