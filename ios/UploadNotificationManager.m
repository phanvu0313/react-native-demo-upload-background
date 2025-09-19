#import "UploadNotificationManager.h"
#import <UserNotifications/UserNotifications.h>
#import <React/RCTUtils.h>

@implementation UploadNotificationManager

RCT_EXPORT_MODULE();

static NSString *const kUploadNotificationId = @"upload.queue.progress";

RCT_REMAP_METHOD(requestPermissions,
                 requestPermissionsWithResolver:(RCTPromiseResolveBlock)resolve
                 rejecter:(RCTPromiseRejectBlock)reject)
{
  UNUserNotificationCenter *center = [UNUserNotificationCenter currentNotificationCenter];
  UNAuthorizationOptions options = UNAuthorizationOptionAlert | UNAuthorizationOptionBadge | UNAuthorizationOptionSound;
  [center requestAuthorizationWithOptions:options
                        completionHandler:^(BOOL granted, NSError *_Nullable error) {
                          if (error != nil) {
                            reject(@"notification_error", error.localizedDescription, error);
                            return;
                          }
                          resolve(@(granted));
                        }];
}

RCT_EXPORT_METHOD(showOrUpdateProgress:(nonnull NSNumber *)progress
                  totalActive:(nonnull NSNumber *)totalActive
                  waiting:(nonnull NSNumber *)waiting)
{
  dispatch_async(dispatch_get_main_queue(), ^{
    UNUserNotificationCenter *center = [UNUserNotificationCenter currentNotificationCenter];
    UNMutableNotificationContent *content = [[UNMutableNotificationContent alloc] init];
    NSInteger roundedProgress = MIN(MAX(progress.integerValue, 0), 100);
    NSInteger activeCount = MAX(totalActive.integerValue, 0);
    NSInteger waitingCount = MAX(waiting.integerValue, 0);

    content.title = [NSString stringWithFormat:@"Đang upload %ld mục", (long)activeCount];
    NSString *body = [NSString stringWithFormat:@"Tiến độ %ld%%", (long)roundedProgress];
    if (waitingCount > 0) {
      body = [body stringByAppendingFormat:@" · %ld mục đang chờ", (long)waitingCount];
    }
    content.body = body;
    content.sound = [UNNotificationSound defaultSound];
    content.userInfo = @{@"uploadProgress": @(roundedProgress)};
    content.categoryIdentifier = @"upload.progress";
    content.threadIdentifier = @"upload.queue";
    if (@available(iOS 15.0, *)) {
      content.interruptionLevel = UNNotificationInterruptionLevelPassive;
    }

    UNNotificationRequest *request = [UNNotificationRequest requestWithIdentifier:kUploadNotificationId
                                                                          content:content
                                                                          trigger:nil];

    [center addNotificationRequest:request
             withCompletionHandler:^(NSError *_Nullable error) {
               if (error != nil) {
//                 RCTLogError(@"Failed to schedule upload progress notification: %@", error);
               }
             }];
  });
}

RCT_EXPORT_METHOD(clearProgressNotification)
{
  dispatch_async(dispatch_get_main_queue(), ^{
    UNUserNotificationCenter *center = [UNUserNotificationCenter currentNotificationCenter];
    [center removeDeliveredNotificationsWithIdentifiers:@[kUploadNotificationId]];
  });
}

@end
