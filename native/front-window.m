// Says which window is in front. Reads one command per line, answers with one line of JSON.
//   read                the app in front, its window title, and for some browsers the address.
//                       "seen" is a browser window as Accessibility shows it. It may be private: src/core/browser.ts decides
//   check BUNDLE_ID     may we ask this browser for its address? Never shows a question
//   ask BUNDLE_ID       the same, and macOS asks the person if that is still open
//   icon PATH           the icon of an app, as PNG in base64
// It never reads what is typed, the clipboard, pictures of the screen or the content of a page.
#import <AppKit/AppKit.h>
#import <ApplicationServices/ApplicationServices.h>

// These say for each window whether it is private. All others count as "cannot tell".
static BOOL canTellPrivate(NSString *bundleId) {
  static NSSet *ids;
  if (!ids) ids = [NSSet setWithArray:@[
    @"com.google.chrome", @"com.google.chrome.beta", @"com.google.chrome.dev", @"com.google.chrome.canary",
    @"com.microsoft.edgemac", @"com.brave.browser", @"com.vivaldi.vivaldi", @"ai.perplexity.comet",
    @"company.thebrowser.browser", @"com.operasoftware.opera",
  ]];
  return [ids containsObject:bundleId.lowercaseString];
}

// Every program that opens web pages, so that an unknown browser is not taken for a normal app.
static BOOL isBrowser(NSString *bundleId, NSURL *path) {
  if (canTellPrivate(bundleId)) return YES;
  if ([bundleId.lowercaseString isEqualToString:@"com.googlecode.iterm2"]) return NO;
  static NSMutableDictionary<NSString *, NSNumber *> *known;
  if (!known) known = [NSMutableDictionary dictionary];
  NSNumber *answer = known[bundleId];
  if (!answer) {
    NSDictionary *info = path ? [NSBundle bundleWithURL:path].infoDictionary : nil;
    BOOL found = NO;
    for (NSDictionary *type in info[@"CFBundleURLTypes"])
      for (NSString *scheme in type[@"CFBundleURLSchemes"])
        if ([scheme.lowercaseString isEqualToString:@"https"]) found = YES;
    known[bundleId] = answer = @(found);
  }
  return answer.boolValue;
}

static OSStatus automation(NSString *bundleId, BOOL ask) {
  NSAppleEventDescriptor *target = [NSAppleEventDescriptor descriptorWithBundleIdentifier:bundleId];
  return AEDeterminePermissionToAutomateTarget(target.aeDesc, typeWildCard, typeWildCard, ask);
}

static NSString *automationWord(OSStatus status) {
  if (status == noErr) return @"granted";
  if (status == errAEEventNotPermitted) return @"denied";
  if (status == procNotFound) return @"not running";
  return @"open";
}

static id valueOf(id element, CFStringRef name) {
  CFTypeRef value = NULL;
  if (!element || AXUIElementCopyAttributeValue((__bridge AXUIElementRef)element, name, &value) != kAXErrorSuccess) return nil;
  return CFBridgingRelease(value);
}

static NSString *textOf(id element, CFStringRef name) {
  id value = valueOf(element, name);
  if ([value isKindOfClass:NSURL.class]) return [value absoluteString];
  return [value isKindOfClass:NSString.class] ? value : nil;
}

static id frontWindow(pid_t pid) {
  id app = CFBridgingRelease(AXUIElementCreateApplication(pid));
  AXUIElementSetMessagingTimeout((__bridge AXUIElementRef)app, 0.5);
  id window = valueOf(app, kAXFocusedWindowAttribute) ?: valueOf(app, kAXMainWindowAttribute);
  if (window) AXUIElementSetMessagingTimeout((__bridge AXUIElementRef)window, 0.5);
  return window;
}

/// The address of the first web page below an element. Looks at a limited number of elements.
static NSString *pageAddress(id element, int depth, int *left) {
  if (!element || depth == 0 || --*left < 0) return nil;
  if ([textOf(element, kAXRoleAttribute) isEqualToString:@"AXWebArea"]) return textOf(element, kAXURLAttribute);
  id children = valueOf(element, kAXChildrenAttribute);
  if (![children isKindOfClass:NSArray.class]) return nil;
  for (id child in children) {
    NSString *found = pageAddress(child, depth - 1, left);
    if (found.length) return found;
  }
  return nil;
}

/// Title and address of a browser window, without a question to the browser itself.
static NSDictionary *seenPage(pid_t pid) {
  id window = frontWindow(pid);
  NSString *title = textOf(window, kAXTitleAttribute);
  if (!title) return nil;
  NSString *address = textOf(window, kAXDocumentAttribute);
  int left = 150;
  if (!address.length) address = pageAddress(window, 14, &left);
  return @{@"title": title, @"url": address ?: @""};
}

// {mode, address, title} of the front window, or nil.
static NSArray<NSString *> *browserPage(NSString *bundleId) {
  static NSMutableDictionary<NSString *, NSAppleScript *> *scripts;
  if (!scripts) scripts = [NSMutableDictionary dictionary];
  NSAppleScript *script = scripts[bundleId];
  if (!script) {
    // The name is one of our own list, see canTellPrivate.
    script = [[NSAppleScript alloc] initWithSource:[NSString stringWithFormat:
      @"with timeout of 1 second\ntell application id \"%@\" to tell front window to "
      @"return {mode as text, URL of active tab, title of active tab}\nend timeout", bundleId]];
    scripts[bundleId] = script;
  }
  NSDictionary *error = nil;
  NSAppleEventDescriptor *answer = [script executeAndReturnError:&error];
  if (!answer || answer.numberOfItems != 3) return nil;
  NSString *mode = [answer descriptorAtIndex:1].stringValue;
  if (!mode) return nil;
  return @[mode, [answer descriptorAtIndex:2].stringValue ?: @"", [answer descriptorAtIndex:3].stringValue ?: @""];
}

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
      result[@"seen"] = seenPage(front.processIdentifier) ?: (id)NSNull.null;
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
