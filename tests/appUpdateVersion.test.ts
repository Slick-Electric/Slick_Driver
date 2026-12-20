import { describe, expect, it } from 'vitest';
import { isNewerAppVersion } from '../src/services/appUpdateVersion';

describe('App Update Version Checker', () => {
  it('blocks older versions when higher versionCode or versionName is published', () => {
    expect(
      isNewerAppVersion(
        {
          versionName: '1.0.1',
          versionCode: 2,
          apkUrl: 'https://example.com/slick-v2.apk',
          mandatory: true,
        },
        { versionCode: 1, versionName: '1.0.0' }
      )
    ).toBe(true);

    expect(
      isNewerAppVersion(
        {
          versionName: '1.0.1',
          versionCode: 1,
          apkUrl: 'https://example.com/slick-v1.0.1.apk',
        },
        { versionCode: 1, versionName: '1.0.0' }
      )
    ).toBe(true);
  });

  it('allows running app when installed matches or exceeds published release', () => {
    expect(
      isNewerAppVersion(
        {
          versionName: '1.0.1',
          versionCode: 2,
          apkUrl: 'https://example.com/slick-v2.apk',
        },
        { versionCode: 2, versionName: '1.0.1' }
      )
    ).toBe(false);

    expect(
      isNewerAppVersion(
        {
          versionName: '1.0.1',
          versionCode: 2,
          apkUrl: '',
        },
        { versionCode: 1, versionName: '1.0.0' }
      )
    ).toBe(false);
  });
});
