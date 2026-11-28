import { createContext } from 'react';
import type { AIConfig } from './ai-providers';

export type SettingsContextValue = {
  settings: AIConfig;
  /** 是否已完成从存储读取配置 */
  ready: boolean;
  /** 保存配置（加密后写入 sessionStorage 或 localStorage） */
  saveConfig: (config: AIConfig) => Promise<void>;
  /** 清除所有已保存的配置 */
  clearConfig: () => void;
};

export const SettingsContext = createContext<SettingsContextValue | null>(null);
