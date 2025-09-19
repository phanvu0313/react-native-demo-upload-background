import {NativeModules, Platform} from 'react-native';

type UploadNotificationManagerType = {
  requestPermissions(): Promise<boolean>;
  showOrUpdateProgress(
    progress: number,
    totalActive: number,
    waiting: number,
  ): void;
  clearProgressNotification(): void;
};

const LINKING_ERROR =
  'UploadNotificationManager native module not available. ' +
  'Make sure you have rebuilt the app after installing dependencies.';

const NativeModule = NativeModules.UploadNotificationManager as
  | UploadNotificationManagerType
  | undefined;

const noop = () => {};

export const UploadNotifications: UploadNotificationManagerType =
  Platform.OS === 'ios' && NativeModule
    ? NativeModule
    : {
        async requestPermissions() {
          if (__DEV__) {
            console.warn(LINKING_ERROR);
          }
          return false;
        },
        showOrUpdateProgress: noop,
        clearProgressNotification: noop,
      };
