import {
  Linking,
  NativeEventEmitter,
  NativeModules,
  Platform,
} from 'react-native';
import {
  resolveCloudAdminBaseUrl,
  SUPABASE_ANON_KEY,
  SUPABASE_URL,
} from './driverSyncService';
import appConfig from '../../app.json';
import {
  type AppReleaseConfig,
  type InstalledAppVersion,
  isNewerAppVersion,
} from './appUpdateVersion';

export {
  type AppReleaseConfig,
  type InstalledAppVersion,
  isNewerAppVersion,
} from './appUpdateVersion';

interface NativeApkUpdaterInterface {
  getAppVersion(): Promise<InstalledAppVersion>;
  canRequestPackageInstalls(): Promise<boolean>;
  openInstallPermissionSettings(): Promise<boolean>;
  downloadAndInstallApk(apkUrl: string): Promise<boolean>;
}

const ApkUpdaterModule = NativeModules.ApkUpdaterModule as
  | NativeApkUpdaterInterface
  | undefined;

export interface AppUpdateCheckResult {
  hasUpdate: boolean;
  installed: InstalledAppVersion;
  release: AppReleaseConfig | null;
}

export async function getInstalledAppVersion(): Promise<InstalledAppVersion> {
  if (Platform.OS === 'android' && ApkUpdaterModule?.getAppVersion) {
    try {
      return await ApkUpdaterModule.getAppVersion();
    } catch {
      // Fallback below
    }
  }
  const expoCfg = (appConfig as {
    expo?: { version?: string; android?: { versionCode?: number; package?: string } };
  }).expo;
  return {
    versionCode: Number(expoCfg?.android?.versionCode || 1),
    versionName: String(expoCfg?.version || '1.0.0'),
    packageName: String(expoCfg?.android?.package || 'com.iot.jbdbmsapp'),
  };
}

export async function fetchPublishedAppRelease(
  baseUrl?: string
): Promise<AppReleaseConfig | null> {
  // 1. Check Supabase first (works across mobile 4G/5G without local PC running)
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/deposit_settings?id=eq.driver_app_release&select=instructions,updated_at&limit=1`,
      {
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        },
      }
    );
    if (res.ok) {
      const rows = (await res.json()) as Array<{
        instructions?: string;
        updated_at?: string;
      }>;
      const raw = rows?.[0]?.instructions;
      if (raw) {
        const parsed =
          typeof raw === 'string'
            ? (JSON.parse(raw) as AppReleaseConfig)
            : (raw as AppReleaseConfig);
        if (parsed && parsed.apkUrl) {
          return {
            ...parsed,
            publishedAt: parsed.publishedAt || rows?.[0]?.updated_at,
          };
        }
      }
    }
  } catch {
    // Fall back to Admin API
  }

  // 2. Fallback to configured remote Slick Admin API if present
  const apiBase = resolveCloudAdminBaseUrl(baseUrl);
  if (apiBase) {
    const url = `${apiBase}/api/app-release`;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (res.ok) {
        const json = (await res.json()) as AppReleaseConfig | null;
        if (json && json.apkUrl) return json;
      }
    } catch {
      // Ignore remote API unreachable
    }
  }

  return null;
}

export async function checkForAppUpdate(
  baseUrl?: string
): Promise<AppUpdateCheckResult> {
  const [installed, release] = await Promise.all([
    getInstalledAppVersion(),
    fetchPublishedAppRelease(baseUrl),
  ]);
  const hasUpdate = isNewerAppVersion(release, installed);
  return { hasUpdate, installed, release };
}

export async function installAppUpdate(
  apkUrl: string,
  onProgress?: (pct: number) => void
): Promise<{ started: boolean; needsPermission?: boolean; error?: string }> {
  const cleanUrl = String(apkUrl || '').trim();
  if (!cleanUrl) {
    return { started: false, error: 'Missing APK download URL.' };
  }

  if (Platform.OS !== 'android' || !ApkUpdaterModule) {
    await Linking.openURL(cleanUrl);
    return { started: true };
  }

  try {
    const canInstall = await ApkUpdaterModule.canRequestPackageInstalls();
    if (!canInstall) {
      await ApkUpdaterModule.openInstallPermissionSettings();
      return {
        started: false,
        needsPermission: true,
        error:
          'Allow "Install unknown apps" for Slick Driver in Settings, then return and tap Update Now.',
      };
    }

    const emitter = new NativeEventEmitter(
      NativeModules.ApkUpdaterModule as never
    );
    const sub = emitter.addListener(
      'ApkUpdateDownloadProgress',
      (evt: { progress?: number }) => {
        if (typeof evt?.progress === 'number') {
          onProgress?.(evt.progress);
        }
      }
    );

    try {
      await ApkUpdaterModule.downloadAndInstallApk(cleanUrl);
      return { started: true };
    } finally {
      sub.remove();
    }
  } catch (err) {
    // Fallback: open direct URL in Chrome / Android Downloader if direct stream failed
    try {
      await Linking.openURL(cleanUrl);
      return { started: true };
    } catch {
      return {
        started: false,
        error:
          err instanceof Error ? err.message : 'Unable to download APK update.',
      };
    }
  }
}
