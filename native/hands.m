// Runs only while an approved SOP is repeated. One line of JSON in, one out:
//   {"id":1,"do":"press","appId":"…","role":"AXButton","name":"New order"}   {"id":2,"do":"write",…,"text":"…"}   {"id":3,"do":"touches"}
#import "act.h"

static int touches;
static NSMutableSet<NSNumber *> *opened;

static void say(NSDictionary *what) {
  NSData *json = [NSJSONSerialization dataWithJSONObject:what options:0 error:nil];
  fwrite(json.bytes, 1, json.length, stdout);
  fputc('\n', stdout);
  fflush(stdout);
}

static NSString *text(NSDictionary *from, NSString *key) { return [from[key] isKindOfClass:NSString.class] ? from[key] : nil; }

static void answer(NSDictionary *ask) {
  id number = ask[@"id"] ?: (id)NSNull.null;
  NSString *what = text(ask, @"do");
  if ([what isEqualToString:@"touches"]) return say(@{@"id": number, @"touches": @(touches)});
  BOOL writes = [what isEqualToString:@"write"];
  NSString *why = @"failed";
  // Only the app in front, which is the one that the user sees.
  NSRunningApplication *app = NSWorkspace.sharedWorkspace.frontmostApplication;
  if ((writes && text(ask, @"text")) || [what isEqualToString:@"press"]) {
    if (![app.bundleIdentifier isEqualToString:text(ask, @"appId")] || app.processIdentifier == getppid()) why = @"none";
    else {
      if (![opened containsObject:@(app.processIdentifier)]) {
        [opened addObject:@(app.processIdentifier)];
        openPages(app.processIdentifier, YES);
        [NSRunLoop.currentRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.7]];
      }
      id used = nil;
      NSString *wanted = writes ? text(ask, @"text") : nil;
      // A page that just changed can still tell its old names for a moment. So look twice, and it must be the same one.
      id first = nil, window = frontWindow(app.processIdentifier);
      why = findOne(window, text(ask, @"role"), text(ask, @"name"), &first);
      if (!why) {
        [NSThread sleepForTimeInterval:0.4];
        id second = nil;
        why = findOne(window, text(ask, @"role"), text(ask, @"name"), &second);
        if (!why && !CFEqual((__bridge CFTypeRef)first, (__bridge CFTypeRef)second)) why = @"none";
        if (!why && !app.active) why = @"none";
      }
      if (!why) why = act(window, text(ask, @"role"), text(ask, @"name"), wanted, &used);
      if (!why && wanted) {
        for (int i = 0; i < 15 && !holds(used, wanted); i++) [NSThread sleepForTimeInterval:0.1];
        if (!holds(used, wanted)) why = @"failed";
      }
    }
  }
  say(@{@"id": number, @"why": why ?: (id)NSNull.null});
}

int main(void) {
  @autoreleasepool {
    if (!AXIsProcessTrusted()) { say(@{@"error": @"Accessibility is off"}); return 1; }
    [NSApplication sharedApplication];
    NSApp.activationPolicy = NSApplicationActivationPolicyProhibited;
    opened = [NSMutableSet set];
    [NSEvent addGlobalMonitorForEventsMatchingMask:NSEventMaskLeftMouseDown | NSEventMaskRightMouseDown | NSEventMaskKeyDown handler:^(NSEvent *event) { (void)event; touches++; }];
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
      char *line = NULL;
      size_t size = 0;
      ssize_t length;
      while ((length = getline(&line, &size, stdin)) > 0) {
        id ask = [NSJSONSerialization JSONObjectWithData:[NSData dataWithBytes:line length:(NSUInteger)length] options:0 error:nil];
        if ([ask isKindOfClass:NSDictionary.class]) dispatch_async(dispatch_get_main_queue(), ^{ @autoreleasepool { answer(ask); } });
      }
      dispatch_async(dispatch_get_main_queue(), ^{
        for (NSNumber *pid in opened) openPages(pid.intValue, NO);
        exit(0);
      });
    });
    say(@{@"ready": @YES});
    [NSApp run];
  }
}
