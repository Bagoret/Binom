// Says which window is in front. Reads one command per line, answers with one line of JSON.
//   read                the app in front, its window title, and for some browsers the address.
//                       "seen" is a browser window as Accessibility shows it. It may be private: src/core/browser.ts decides
//   check BUNDLE_ID     may we ask this browser for its address? Never shows a question
//   ask BUNDLE_ID       the same, and macOS asks the person if that is still open
//   screen              may Worktrace take pictures of windows? Never shows a question
//   ask-screen          the same, and macOS asks the person if that is still open
//   icon PATH           the icon of an app, as PNG in base64
// It never reads what is typed, the clipboard, the content of a page, and takes no picture.
#import "look.h"

static NSDictionary *readFront(void) {
  BOOL trusted = AXIsProcessTrusted();
  NSRunningApplication *front = NSWorkspace.sharedWorkspace.frontmostApplication;
  NSMutableDictionary *result = [@{@"titles": @(trusted), @"window": NSNull.null} mutableCopy];
  if (!front) return result;
  NSString *bundleId = front.bundleIdentifier ?: @"";
  BOOL browser = isBrowser(bundleId, front.bundleURL);
  id title = NSNull.null, url = NSNull.null, private = NSNull.null;
  if (browser && canTellPrivate(bundleId)) {
    OSStatus status = automation(bundleId, NO);
    result[@"automation"] = automationWord(status);
    NSArray<NSString *> *page = status == noErr ? browserPage(bundleId) : nil;
    if (page) {
      private = @(![page[0] isEqualToString:@"normal"]);
      if (![private boolValue]) { url = page[1]; title = page[2]; }
    } else if (trusted) {
      result[@"seen"] = seenPage(frontWindow(front.processIdentifier), nil) ?: (id)NSNull.null;
    }
  } else if (!browser && trusted) {
    title = textOf(frontWindow(front.processIdentifier), kAXTitleAttribute) ?: (id)NSNull.null;
  }
  result[@"window"] = @{
    @"app": front.localizedName ?: @"Unknown", @"appId": bundleId,
    @"path": front.bundleURL.path ?: @"", @"title": title, @"url": url,
    @"browser": @(browser), @"privateWindow": private,
  };
  return result;
}

static id iconOf(NSString *path) {
  if (![NSFileManager.defaultManager fileExistsAtPath:path]) return NSNull.null;
  NSInteger size = 64;
  NSBitmapImageRep *picture = [[NSBitmapImageRep alloc] initWithBitmapDataPlanes:NULL pixelsWide:size pixelsHigh:size
    bitsPerSample:8 samplesPerPixel:4 hasAlpha:YES isPlanar:NO colorSpaceName:NSDeviceRGBColorSpace bytesPerRow:0 bitsPerPixel:0];
  [NSGraphicsContext saveGraphicsState];
  NSGraphicsContext.currentContext = [NSGraphicsContext graphicsContextWithBitmapImageRep:picture];
  [[NSWorkspace.sharedWorkspace iconForFile:path] drawInRect:NSMakeRect(0, 0, size, size)];
  [NSGraphicsContext restoreGraphicsState];
  NSData *png = [picture representationUsingType:NSBitmapImageFileTypePNG properties:@{}];
  return [png base64EncodedStringWithOptions:0] ?: (id)NSNull.null;
}

static NSDictionary *answerTo(NSString *line) {
  if ([line hasPrefix:@"icon "]) return @{@"icon": iconOf([line substringFromIndex:5])};
  if ([line isEqualToString:@"read"]) return readFront();
  if ([line isEqualToString:@"screen"]) return @{@"screen": @(CGPreflightScreenCaptureAccess())};
  if ([line isEqualToString:@"ask-screen"]) return @{@"screen": @(CGRequestScreenCaptureAccess())};
  NSArray<NSString *> *parts = [line componentsSeparatedByString:@" "];
  if (parts.count == 2 && ([parts[0] isEqualToString:@"check"] || [parts[0] isEqualToString:@"ask"]))
    return @{@"automation": canTellPrivate(parts[1])
      ? automationWord(automation(parts[1], [parts[0] isEqualToString:@"ask"])) : @"unsupported"};
  return @{@"error": @"unknown command"};
}

int main(void) {
  @autoreleasepool {
    // The main thread runs the run loop, which keeps NSWorkspace up to date.
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
      char *line = NULL;
      size_t size = 0;
      ssize_t length;
      while ((length = getline(&line, &size, stdin)) > 0) {
        if (line[length - 1] == '\n') line[length - 1] = 0;
        NSString *command = @(line) ?: @"";
        dispatch_sync(dispatch_get_main_queue(), ^{ @autoreleasepool {
          NSData *json = [NSJSONSerialization dataWithJSONObject:answerTo(command) options:0 error:nil];
          fwrite(json.bytes, 1, json.length, stdout);
          fputc('\n', stdout);
          fflush(stdout);
        } });
      }
      exit(0); // Worktrace is gone
    });
    NSRunLoop *loop = NSRunLoop.mainRunLoop;
    [loop addPort:[NSMachPort port] forMode:NSDefaultRunLoopMode];
    [loop run];
  }
}
