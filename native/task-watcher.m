// Runs only while a task is recorded. Tells each click, each text field that gets text, and keys that do something,
// as one line of JSON. It never tells which characters were typed.
//   shoot ID PATH       a picture of the window of event ID, as JPEG, with the place of the element
#import "element.h"
#import <Carbon/Carbon.h>
#import <ImageIO/ImageIO.h>
#import <ScreenCaptureKit/ScreenCaptureKit.h>
#import <dlfcn.h>
#import <fcntl.h>

typedef struct { CGWindowID window; CGRect bounds; CGRect element; } Place;
static NSMutableDictionary<NSNumber *, NSValue *> *places;
static NSMutableSet<NSNumber *> *opened;
static int lastId;
static BOOL scrolled;
static id typedInto;

static void say(NSDictionary *what) {
  NSData *json = [NSJSONSerialization dataWithJSONObject:what options:0 error:nil];
  fwrite(json.bytes, 1, json.length, stdout);
  fputc('\n', stdout);
  fflush(stdout);
}

/// The top window of an app at a point, or its top normal window.
static Place placeOf(pid_t pid, const CGPoint *point) {
  Place place = {0, CGRectNull, CGRectNull};
  NSArray *all = CFBridgingRelease(CGWindowListCopyWindowInfo(kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements, kCGNullWindowID));
  for (NSDictionary *one in all) {
    if ([one[(id)kCGWindowOwnerPID] intValue] != pid) continue;
    CGRect bounds;
    if (!CGRectMakeWithDictionaryRepresentation((__bridge CFDictionaryRef)one[(id)kCGWindowBounds], &bounds)) continue;
    if (point ? !CGRectContainsPoint(bounds, *point) : [one[(id)kCGWindowLayer] intValue] != 0) continue;
    place.window = [one[(id)kCGWindowNumber] unsignedIntValue];
    place.bounds = bounds;
    break;
  }
  return place;
}

/// The page must be the one of the window that was used. The browser itself only knows its front window.
static NSDictionary *contextOf(NSRunningApplication *app, id window, id element) {
  NSString *bundleId = app.bundleIdentifier ?: @"";
  BOOL browser = isBrowser(bundleId, app.bundleURL);
  id title = NSNull.null, url = NSNull.null, private = NSNull.null, seen = NSNull.null;
  if (browser && canTellPrivate(bundleId)) {
    seen = seenPage(window, element) ?: (id)NSNull.null;
    NSArray<NSString *> *page = automation(bundleId, NO) == noErr ? browserPage(bundleId) : nil;
    if (page && seen != NSNull.null && page[2].length && [seen[@"title"] containsString:page[2]]) {
      private = @(![page[0] isEqualToString:@"normal"]);
      if (![private boolValue]) { url = page[1]; title = page[2]; }
    }
  } else if (!browser) {
    title = textOf(window, kAXTitleAttribute) ?: (id)NSNull.null;
  }
  return @{@"seen": seen, @"window": @{
    @"app": app.localizedName ?: @"Unknown", @"appId": bundleId, @"path": app.bundleURL.path ?: @"",
    @"title": title, @"url": url, @"browser": @(browser), @"privateWindow": private,
  }};
}

static id focusOf(pid_t pid) {
  id app = CFBridgingRelease(AXUIElementCreateApplication(pid));
  AXUIElementSetMessagingTimeout((__bridge AXUIElementRef)app, 0.5);
  return valueOf(app, kAXFocusedUIElementAttribute);
}

static void tell(NSString *what, pid_t pid, id element, const CGPoint *point, NSDictionary *more) {
  NSRunningApplication *app = [NSRunningApplication runningApplicationWithProcessIdentifier:pid];
  if (!app || pid == getppid() || pid == getpid()) return; // Worktrace itself
  id focus = focusOf(pid);
  id window = valueOf(element, kAXWindowAttribute) ?: frontWindow(pid);
  Place place = placeOf(pid, point);
  place.element = frameOf(element);
  int number = ++lastId;
  places[@(number)] = [NSValue valueWithBytes:&place objCType:@encode(Place)];
  [places removeObjectForKey:@(number - 20)];
  NSMutableDictionary *event = [contextOf(app, window, element) mutableCopy];
  event[@"event"] = @(number);
  event[@"what"] = what;
  event[@"element"] = element ? describe(element) : (id)NSNull.null;
  event[@"secureFocus"] = @(isSecure(focus) || (!focus && IsSecureEventInputEnabled()));
  [event addEntriesFromDictionary:more];
  say(event);
}

static void clicked(NSEvent *event) {
  CGPoint point = CGEventGetLocation(event.CGEvent);
  id all = CFBridgingRelease(AXUIElementCreateSystemWide());
  AXUIElementSetMessagingTimeout((__bridge AXUIElementRef)all, 0.5);
  id element = elementAt(all, point);
  pid_t pid = 0;
  if (element) AXUIElementGetPid((__bridge AXUIElementRef)element, &pid);
  if (!pid) pid = NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier;
  typedInto = nil;
  tell(@"click", pid, element, &point, @{@"button": event.type == NSEventTypeRightMouseDown ? @"right" : @"left",
    @"count": @(event.clickCount), @"scrolled": @(scrolled)});
  scrolled = NO;
}

static NSString *specialKey(NSEvent *event, BOOL inField) {
  NSEventModifierFlags flags = event.modifierFlags;
  BOOL command = (flags & (NSEventModifierFlagCommand | NSEventModifierFlagControl)) != 0;
  NSDictionary<NSNumber *, NSString *> *always = @{@36: @"Enter", @76: @"Enter", @48: @"Tab", @53: @"Escape", @122: @"F1", @120: @"F2", @99: @"F3", @118: @"F4",
    @96: @"F5", @97: @"F6", @98: @"F7", @100: @"F8", @101: @"F9", @109: @"F10", @103: @"F11", @111: @"F12"};
  NSDictionary<NSNumber *, NSString *> *outside = @{@51: @"Delete", @117: @"Delete", @123: @"Left", @124: @"Right", @125: @"Down", @126: @"Up", @116: @"Page Up", @121: @"Page Down"};
  NSString *key = always[@(event.keyCode)] ?: (!inField || command ? outside[@(event.keyCode)] : nil);
  if (!key && command) {
    key = event.keyCode == 49 ? @"Space" : event.charactersIgnoringModifiers.uppercaseString;
    if (key.length != 1 && ![key isEqualToString:@"Space"]) return nil;
  }
  if (!key) return nil;
  if ([key isEqualToString:@"Enter"] && inField && (flags & NSEventModifierFlagShift)) return nil; // a new line in a text
  NSMutableString *name = [NSMutableString string];
  if (command) {
    if (flags & NSEventModifierFlagControl) [name appendString:@"Ctrl+"];
    if (flags & NSEventModifierFlagOption) [name appendString:@"Option+"];
    if (flags & NSEventModifierFlagShift) [name appendString:@"Shift+"];
    if (flags & NSEventModifierFlagCommand) [name appendString:@"Cmd+"];
  }
  [name appendString:key];
  return name;
}

static void pressed(NSEvent *event) {
  if (event.isARepeat) return;
  pid_t pid = NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier;
  id focus = focusOf(pid);
  BOOL inField = isSecure(focus) || isOneOf(textOf(focus, kAXRoleAttribute), editable());
  NSString *key = specialKey(event, inField);
  if (key) {
    typedInto = nil;
    tell(@"key", pid, focus, NULL, @{@"key": key});
  } else if (inField && !(typedInto && CFEqual((__bridge CFTypeRef)typedInto, (__bridge CFTypeRef)focus))) {
    typedInto = focus; // told once for each field
    tell(@"typing", pid, focus, NULL, @{});
  }
}

static NSDictionary *save(CGImageRef image, Place place, NSString *path) {
  size_t wide = CGImageGetWidth(image), high = CGImageGetHeight(image);
  size_t width = MIN((size_t)1280, wide), height = MAX((size_t)1, high * width / MAX((size_t)1, wide));
  CGColorSpaceRef space = CGColorSpaceCreateDeviceRGB();
  CGContextRef context = CGBitmapContextCreate(NULL, width, height, 8, 0, space, (CGBitmapInfo)kCGImageAlphaNoneSkipLast);
  CGColorSpaceRelease(space);
  if (!context) return nil;
  CGContextSetInterpolationQuality(context, kCGInterpolationHigh);
  CGContextDrawImage(context, CGRectMake(0, 0, width, height), image);
  CGImageRef small = CGBitmapContextCreateImage(context);
  CGContextRelease(context);
  NSMutableData *data = [NSMutableData data];
  CGImageDestinationRef file = CGImageDestinationCreateWithData((__bridge CFMutableDataRef)data, CFSTR("public.jpeg"), 1, NULL);
  CGImageDestinationAddImage(file, small, (__bridge CFDictionaryRef)@{(id)kCGImageDestinationLossyCompressionQuality: @0.72});
  BOOL done = CGImageDestinationFinalize(file);
  CFRelease(file);
  CGImageRelease(small);
  int out = done ? open(path.fileSystemRepresentation, O_WRONLY | O_CREAT | O_EXCL, 0600) : -1;
  if (out < 0) return nil;
  done = write(out, data.bytes, data.length) == (ssize_t)data.length;
  close(out);
  if (!done) return nil;
  id mark = NSNull.null;
  CGRect part = CGRectIntersection(place.element, place.bounds);
  // An element as big as its window says nothing.
  if (!CGRectIsNull(part) && part.size.width > 0 && part.size.width * part.size.height < 0.6 * place.bounds.size.width * place.bounds.size.height)
    mark = @{@"x": @((part.origin.x - place.bounds.origin.x) / place.bounds.size.width), @"y": @((part.origin.y - place.bounds.origin.y) / place.bounds.size.height),
      @"w": @(part.size.width / place.bounds.size.width), @"h": @(part.size.height / place.bounds.size.height)};
  return @{@"width": @(width), @"height": @(height), @"mark": mark};
}

static void answerShot(int number, CGImageRef image, Place place, NSString *path) {
  NSDictionary *saved = image ? save(image, place, path) : nil;
  say(@{@"shot": @(number), @"picture": saved ?: (id)NSNull.null});
}

static void shoot(int number, NSString *path) {
  Place place;
  NSValue *value = places[@(number)];
  if (!value || !CGPreflightScreenCaptureAccess()) return answerShot(number, NULL, (Place){0, CGRectNull, CGRectNull}, path);
  [value getValue:&place size:sizeof place];
  if (!place.window) return answerShot(number, NULL, place, path);
  // Answers in 2 ms, so the picture shows the moment of the click. Newer systems may drop it, then ScreenCaptureKit helps.
  typedef CGImageRef (*Take)(CGRect, CGWindowListOption, CGWindowID, CGWindowImageOption);
  Take take = (Take)dlsym(RTLD_DEFAULT, "CGWindowListCreateImage");
  CGImageRef image = take ? take(CGRectNull, kCGWindowListOptionIncludingWindow, place.window, kCGWindowImageBoundsIgnoreFraming) : NULL;
  if (image) {
    answerShot(number, image, place, path);
    CGImageRelease(image);
    return;
  }
  if (@available(macOS 14.0, *)) {
    [SCShareableContent getShareableContentWithCompletionHandler:^(SCShareableContent *content, NSError *error) {
      (void)error;
      SCWindow *window = nil;
      for (SCWindow *one in content.windows) if (one.windowID == place.window) window = one;
      if (!window) { dispatch_async(dispatch_get_main_queue(), ^{ answerShot(number, NULL, place, path); }); return; }
      SCStreamConfiguration *how = [SCStreamConfiguration new];
      how.width = (size_t)place.bounds.size.width * 2;
      how.height = (size_t)place.bounds.size.height * 2;
      how.showsCursor = NO;
      [SCScreenshotManager captureImageWithFilter:[[SCContentFilter alloc] initWithDesktopIndependentWindow:window] configuration:how completionHandler:^(CGImageRef found, NSError *problem) {
        (void)problem;
        if (found) CGImageRetain(found);
        dispatch_async(dispatch_get_main_queue(), ^{ answerShot(number, found, place, path); if (found) CGImageRelease(found); });
      }];
    }];
    return;
  }
  answerShot(number, NULL, place, path);
}

static void openFor(NSRunningApplication *app) {
  pid_t pid = app.processIdentifier;
  if (!pid || pid == getppid() || [opened containsObject:@(pid)]) return;
  [opened addObject:@(pid)];
  openPages(pid, YES);
}

static void command(NSString *line) {
  NSScanner *scanner = [NSScanner scannerWithString:line];
  int number = 0;
  if ([scanner scanString:@"shoot " intoString:nil] && [scanner scanInt:&number])
    shoot(number, [[line substringFromIndex:scanner.scanLocation] stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceCharacterSet]);
}

int main(void) {
  @autoreleasepool {
    if (!AXIsProcessTrusted()) { say(@{@"error": @"Accessibility is off"}); return 1; }
    [NSApplication sharedApplication];
    NSApp.activationPolicy = NSApplicationActivationPolicyProhibited;
    places = [NSMutableDictionary dictionary];
    opened = [NSMutableSet set];
    for (NSRunningApplication *app in NSWorkspace.sharedWorkspace.runningApplications)
      if (app.active || (app.activationPolicy == NSApplicationActivationPolicyRegular && isBrowser(app.bundleIdentifier ?: @"", app.bundleURL))) openFor(app);
    [NSWorkspace.sharedWorkspace.notificationCenter addObserverForName:NSWorkspaceDidActivateApplicationNotification object:nil queue:NSOperationQueue.mainQueue
      usingBlock:^(NSNotification *note) { openFor(note.userInfo[NSWorkspaceApplicationKey]); }];
    [NSEvent addGlobalMonitorForEventsMatchingMask:NSEventMaskLeftMouseDown | NSEventMaskRightMouseDown handler:^(NSEvent *event) { @autoreleasepool { clicked(event); } }];
    [NSEvent addGlobalMonitorForEventsMatchingMask:NSEventMaskScrollWheel handler:^(NSEvent *event) { if (fabs(event.scrollingDeltaY) > 1) scrolled = YES; }];
    [NSEvent addGlobalMonitorForEventsMatchingMask:NSEventMaskKeyDown handler:^(NSEvent *event) { @autoreleasepool { pressed(event); } }];
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
      char *line = NULL;
      size_t size = 0;
      ssize_t length;
      while ((length = getline(&line, &size, stdin)) > 0) {
        if (line[length - 1] == '\n') line[length - 1] = 0;
        NSString *text = @(line) ?: @"";
        dispatch_async(dispatch_get_main_queue(), ^{ @autoreleasepool { command(text); } });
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
