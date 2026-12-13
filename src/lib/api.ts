/** Thin typed wrapper over the preload bridge. Every screen goes through here. */

declare global {
  interface Window {
    hudoor?: {
      call: (method: string, payload?: unknown) => Promise<{ ok: boolean; data?: unknown; error?: string }>;
      exportBackup: () => Promise<{ ok: boolean; data?: { canceled: boolean; path?: string }; error?: string }>;
      importBackup: () => Promise<{ ok: boolean; data?: { canceled: boolean; path?: string }; error?: string }>;
      exportCsv: (payload: { filename: string; content: string }) => Promise<{ ok: boolean; data?: { canceled: boolean; path?: string }; error?: string }>;
      openDataFolder: () => Promise<{ ok: boolean; data?: { path: string } }>;
      print: () => Promise<{ ok: boolean }>;
      platform: string;
    };
  }
}

export const bridgeAvailable = () => typeof window !== 'undefined' && !!window.hudoor;

export async function call<T>(method: string, payload?: unknown): Promise<T> {
  if (!window.hudoor) throw new Error('التطبيق لازم يشتغل من داخل برنامج حضور');
  const res = await window.hudoor.call(method, payload ?? {});
  if (!res.ok) throw new Error(res.error || 'حصل خطأ غير متوقع');
  return res.data as T;
}

export const exportBackup = () => window.hudoor!.exportBackup();
export const importBackup = () => window.hudoor!.importBackup();
export const exportCsv = (filename: string, content: string) => window.hudoor!.exportCsv({ filename, content });
export const openDataFolder = () => window.hudoor!.openDataFolder();
export const printPage = () => window.hudoor!.print();
