export interface AppReleaseConfig {
  versionName: string;
  versionCode: number;
  apkUrl: string;
  releaseNotes?: string;
  mandatory?: boolean;
  publishedAt?: string;
}

export interface InstalledAppVersion {
  versionCode: number;
  versionName: string;
  packageName?: string;
}

function compareSemver(a: string, b: string): number {
  const pa = a
    .replace(/^v/i, '')
    .split('.')
    .map((x) => parseInt(x, 10) || 0);
  const pb = b
    .replace(/^v/i, '')
    .split('.')
    .map((x) => parseInt(x, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i += 1) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

export function isNewerAppVersion(
  remote: AppReleaseConfig | null | undefined,
  installed: InstalledAppVersion
): boolean {
  if (!remote || !remote.apkUrl || !remote.apkUrl.trim()) return false;
  const rCode = Number(remote.versionCode || 0);
  const iCode = Number(installed.versionCode || 0);
  if (rCode > iCode) return true;
  if (rCode < iCode) return false;
  return compareSemver(remote.versionName || '0.0.0', installed.versionName || '0.0.0') > 0;
}
