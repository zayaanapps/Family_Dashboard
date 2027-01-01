import {APK_LATEST_RELEASE_URL} from './platform';

export interface LatestApkInfo {
  tagName: string;
  version: string;
  downloadUrl: string;
  apkSizeBytes: number;
}

export function isSafeGithubUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'github.com' ||
        parsed.hostname === 'objects.githubusercontent.com' ||
        parsed.hostname.endsWith('.github.com') ||
        parsed.hostname.endsWith('.githubusercontent.com'))
    );
  } catch {
    return false;
  }
}

export const DEFAULT_APK_INFO: LatestApkInfo = {
  tagName: '',
  version: '',
  downloadUrl: APK_LATEST_RELEASE_URL,
  apkSizeBytes: 0,
};

/**
 * Fetches latest APK metadata from the static rate-limit-free `latest-apk.json`
 * manifest emitted during GitHub Pages deployment, with a safe GitHub release fallback.
 */
export async function fetchLatestApkInfo(): Promise<LatestApkInfo> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}latest-apk.json?t=${Date.now()}`, {
      cache: 'no-store',
    });
    if (!res.ok) return DEFAULT_APK_INFO;

    const data = (await res.json()) as {
      tagName?: unknown;
      downloadUrl?: unknown;
      htmlUrl?: unknown;
      apkSizeBytes?: unknown;
    };
    const tag = typeof data.tagName === 'string' ? data.tagName.trim() : '';
    const version = tag.match(/(\d+(?:\.\d+)*)/)?.[1] ?? tag;
    const url = isSafeGithubUrl(data.downloadUrl)
      ? data.downloadUrl
      : isSafeGithubUrl(data.htmlUrl)
        ? data.htmlUrl
        : APK_LATEST_RELEASE_URL;

    return {
      tagName: tag,
      version,
      downloadUrl: url,
      apkSizeBytes: typeof data.apkSizeBytes === 'number' ? data.apkSizeBytes : 0,
    };
  } catch {
    return DEFAULT_APK_INFO;
  }
}
