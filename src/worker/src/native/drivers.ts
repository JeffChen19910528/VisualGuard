import type { AppTarget, Platform } from '../types.js';
import { androidDriver } from './android.js';
import type { AppDriver } from './driver.js';
import { iosDriver } from './ios.js';
import { windowsDriver } from './windows.js';

export type NativePlatform = 'windows' | 'android' | 'ios';

/** A new native platform is one driver plus one entry here. */
const drivers: Record<NativePlatform, (app: AppTarget) => AppDriver> = {
  windows: app => windowsDriver({ path: app.path!, args: app.args }),
  android: app => androidDriver({ ...app, id: app.id! }),
  ios: app => iosDriver({ ...app, id: app.id! }),
};

export const isNative = (platform: Platform | undefined): platform is NativePlatform => !!platform && Object.hasOwn(drivers, platform);
export const createDriver = (platform: NativePlatform, app: AppTarget): AppDriver => drivers[platform](app);
