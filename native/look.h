// Reading apps, windows and pages, for both helpers and their test.
#import <AppKit/AppKit.h>
#import <ApplicationServices/ApplicationServices.h>
#pragma clang diagnostic ignored "-Wunused-function"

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

/// The address of the page around an element. The outermost one, because pages can hold frames of other sites.
static NSString *addressAround(id element) {
  NSString *found = nil;
  for (int i = 0; element && i < 80; i++) {
    if ([textOf(element, kAXRoleAttribute) isEqualToString:@"AXWebArea"]) found = textOf(element, kAXURLAttribute) ?: found;
    element = valueOf(element, kAXParentAttribute);
  }
  return found;
}

/// Title and address of a browser window, without a question to the browser itself. `inside` is an element of it or nil.
static NSDictionary *seenPage(id window, id inside) {
  NSString *title = textOf(window, kAXTitleAttribute);
  if (!title) return nil;
  NSString *address = textOf(window, kAXDocumentAttribute);
  int left = 150;
  if (!address.length) address = addressAround(inside);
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
