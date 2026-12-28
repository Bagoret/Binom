// Runs only while a task is recorded. Tells each click, each text field that gets text, and keys that do something,
// as one line of JSON. It never tells which characters were typed.
//   shoot ID PATH        the picture of the window at event ID, as JPEG, with the place of the element
//   compare NO ID ID     did the second event choose something in a menu that the first one opened?
#import "menu.h"
#import <Carbon/Carbon.h>
#import <ImageIO/ImageIO.h>
#import <ScreenCaptureKit/ScreenCaptureKit.h>
#import <fcntl.h>

static NSMutableDictionary<NSNumber *, NSValue *> *places;
static NSMutableDictionary<NSNumber *, Seen *> *clicks;
static dispatch_queue_t reader;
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

static id focusOf(pid_t pid) {
  id app = CFBridgingRelease(AXUIElementCreateApplication(pid));
  AXUIElementSetMessagingTimeout((__bridge AXUIElementRef)app, 0.5);
  return valueOf(app, kAXFocusedUIElementAttribute);
}

static void tell(NSString *what, pid_t pid, id element, const CGPoint *point, NSDictionary *more) {
  NSRunningApplication *app = [NSRunningApplication runningApplicationWithProcessIdentifier:pid];
  if (!app || pid == getppid() || pid == getpid()) return; // Binom itself
  id focus = focusOf(pid);
  id window = valueOf(element, kAXWindowAttribute) ?: frontWindow(pid);
  Place place = placeOf(pid, point);
  place.element = frameOf(element);
  int number = ++lastId;
  BOOL secret = isSecure(focus) || isSecure(element) || (!focus && IsSecureEventInputEnabled());
  Seen *seen = [Seen new];
  seen->bounds = place.bounds;
  seen->frame = place.element;
  seen->element = element;
  seen->field = fieldOf(focus, place.bounds);
  seen->hasPoint = point != NULL;
  if (point) seen->point = *point;
  seen->popup = place.popup;
  if (!secret && CGPreflightScreenCaptureAccess()) seen->image = take(place);
  clicks[@(number)] = seen;
  [clicks removeObjectForKey:@(number - 8)]; // each picture is some 10 MB
  places[@(number)] = [NSValue valueWithBytes:&place objCType:@encode(Place)];
  [places removeObjectForKey:@(number - 20)];
  NSMutableDictionary *event = [contextOf(app, window, element) mutableCopy];
  event[@"event"] = @(number);
  event[@"what"] = what;
  event[@"element"] = element ? describe(element) : (id)NSNull.null;
  event[@"secureFocus"] = @(secret);
  if (!secret && place.window) event[@"facts"] = moreOf(seen);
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
  size_t width = MIN((size_t)1600, wide), height = MAX((size_t)1, high * width / MAX((size_t)1, wide));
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
  if (!value || !CGPreflightScreenCaptureAccess()) return answerShot(number, NULL, (Place){0, 0, CGRectNull, CGRectNull}, path);
  [value getValue:&place size:sizeof place];
  if (!place.window) return answerShot(number, NULL, place, path);
  Seen *seen = clicks[@(number)];
  if (seen && seen->image) return answerShot(number, seen->image, place, path);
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

static const double QUIET = 0.15, WAIT_LIMIT = 1.5; // seconds

/// Waits until the window is quiet after `pick`, but not longer than WAIT_LIMIT or the next event. Then compares, beside all other work.
static void settle(int number, Seen *open, int pickId, Seen *pick, Place place, CGImageRef last, double waited) {
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(QUIET * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
    Seen *next = clicks[@(pickId + 1)];
    CGImageRef now = NULL;
    if (next && next->image && CGSizeEqualToSize(next->bounds.size, pick->bounds.size)) now = CGImageRetain(next->image);
    else if (!next && CGPreflightScreenCaptureAccess()) now = take(place);
    dispatch_async(reader, ^{ @autoreleasepool {
      BOOL quiet = next || !now || waited + QUIET >= WAIT_LIMIT;
      if (!quiet && last) quiet = changes(cellsOf(last, pick->bounds), cellsOf(now, pick->bounds)).count == 0 && waited >= 2 * QUIET;
      if (last) CGImageRelease(last);
      if (!quiet) { dispatch_async(dispatch_get_main_queue(), ^{ settle(number, open, pickId, pick, place, now, waited + QUIET); }); return; }
      NSDictionary *result = compare(open, pick, now);
      if (now) CGImageRelease(now);
      dispatch_async(dispatch_get_main_queue(), ^{ say(@{@"compared": @(number), @"result": result}); });
    } });
  });
}

static void openFor(NSRunningApplication *app) {
  pid_t pid = app.processIdentifier;
  if (!pid || pid == getppid() || [opened containsObject:@(pid)]) return;
  [opened addObject:@(pid)];
  openPages(pid, YES);
}

static void command(NSString *line) {
  NSScanner *scanner = [NSScanner scannerWithString:line];
  int number = 0, first = 0, second = 0;
  if ([scanner scanString:@"shoot " intoString:nil] && [scanner scanInt:&number])
    shoot(number, [[line substringFromIndex:scanner.scanLocation] stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceCharacterSet]);
  else if ([scanner scanString:@"compare " intoString:nil] && [scanner scanInt:&number] && [scanner scanInt:&first] && [scanner scanInt:&second]) {
    Seen *open = clicks[@(first)], *pick = clicks[@(second)];
    if (!open || !pick) { say(@{@"compared": @(number), @"result": NSNull.null}); return; }
    Place place;
    [places[@(second)] getValue:&place size:sizeof place];
    place.popup = 0; // closed by then, and a picture of a closed window fails
    settle(number, open, second, pick, place, NULL, 0);
  }
}

int main(void) {
  @autoreleasepool {
    if (!AXIsProcessTrusted()) { say(@{@"error": @"Accessibility is off"}); return 1; }
    [NSApplication sharedApplication];
    NSApp.activationPolicy = NSApplicationActivationPolicyProhibited;
    places = [NSMutableDictionary dictionary];
    opened = [NSMutableSet set];
    clicks = [NSMutableDictionary dictionary];
    reader = dispatch_queue_create("app.binom.reader", dispatch_queue_attr_make_with_qos_class(DISPATCH_QUEUE_SERIAL, QOS_CLASS_UTILITY, 0));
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
