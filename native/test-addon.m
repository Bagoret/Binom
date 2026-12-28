// Loads the reading code of the task watcher into a test app. An app may always read its own windows, so this needs no permission.
#import "act.h"
#import "menu.h"
#import <ImageIO/ImageIO.h>
typedef struct napi_env__ *napi_env; typedef struct napi_value__ *napi_value; typedef struct napi_callback_info__ *napi_callback_info;
extern int napi_create_function(napi_env, const char *, size_t, napi_value (*)(napi_env, napi_callback_info), void *, napi_value *);
extern int napi_get_cb_info(napi_env, napi_callback_info, size_t *, napi_value *, napi_value *, void **);
extern int napi_get_value_double(napi_env, napi_value, double *);
extern int napi_get_value_string_utf8(napi_env, napi_value, char *, size_t, size_t *);
extern int napi_create_string_utf8(napi_env, const char *, size_t, napi_value *);

// look(x, y): JSON of the element there. x below 0 opens the pages.
static napi_value look(napi_env env, napi_callback_info info) {
  size_t count = 2;
  napi_value given[2], answer;
  double x = 0, y = 0;
  napi_get_cb_info(env, info, &count, given, NULL, NULL);
  napi_get_value_double(env, given[0], &x);
  napi_get_value_double(env, given[1], &y);
  @autoreleasepool {
    NSString *text = @"null";
    if (x < 0) openPages(getpid(), YES);
    else {
      id app = CFBridgingRelease(AXUIElementCreateApplication(getpid()));
      id element = elementAt(app, CGPointMake(x, y));
      CGRect frame = frameOf(element);
      NSDictionary *found = @{@"element": describe(element), @"url": addressAround(element) ?: @"",
        @"frame": CGRectIsNull(frame) ? (id)NSNull.null : @[@(frame.origin.x), @(frame.origin.y), @(frame.size.width), @(frame.size.height)]};
      text = [[NSString alloc] initWithData:[NSJSONSerialization dataWithJSONObject:found options:0 error:nil] encoding:NSUTF8StringEncoding];
    }
    napi_create_string_utf8(env, text.UTF8String, strlen(text.UTF8String), &answer);
  }
  return answer;
}

static id lastUsed;
// holds(text): does the last field hold it?
static napi_value holdsNow(napi_env env, napi_callback_info info) {
  size_t count = 1, length;
  napi_value given[1], answer;
  char part[500] = {0};
  napi_get_cb_info(env, info, &count, given, NULL, NULL);
  napi_get_value_string_utf8(env, given[0], part, sizeof part, &length);
  const char *word = holds(lastUsed, @(part)) ? "yes" : "no";
  napi_create_string_utf8(env, word, strlen(word), &answer);
  return answer;
}

// act(role, name, text or ""): why it did nothing, or "". Acts on the focused window of this app only.
static napi_value actNow(napi_env env, napi_callback_info info) {
  size_t count = 3, length;
  napi_value given[3], answer;
  char part[3][500] = {{0}};
  napi_get_cb_info(env, info, &count, given, NULL, NULL);
  for (int i = 0; i < 3; i++) napi_get_value_string_utf8(env, given[i], part[i], sizeof part[i], &length);
  @autoreleasepool {
    id app = CFBridgingRelease(AXUIElementCreateApplication(getpid()));
    NSArray *windows = valueOf(app, kAXWindowsAttribute);
    NSString *why = act(windows.firstObject, @(part[0]), @(part[1]), part[2][0] ? @(part[2]) : nil, &lastUsed) ?: @"";
    napi_create_string_utf8(env, why.UTF8String, strlen(why.UTF8String), &answer);
  }
  return answer;
}

static CGImageRef pictureAt(const char *path) {
  CGImageSourceRef source = path[0] ? CGImageSourceCreateWithURL((__bridge CFURLRef)[NSURL fileURLWithPath:@(path)], NULL) : NULL;
  CGImageRef image = source ? CGImageSourceCreateImageAtIndex(source, 0, NULL) : NULL;
  if (source) CFRelease(source);
  return image;
}

static NSMutableDictionary<NSNumber *, Seen *> *clicks;
static id lastField;
// press(number, x, y, picture, bounds as "x y w h"): what the watcher would tell about a click. x below 0 is a key.
static napi_value pressNow(napi_env env, napi_callback_info info) {
  size_t count = 5, length;
  napi_value given[5], answer;
  double number, x, y, b[4];
  char path[1000] = {0}, bounds[200] = {0};
  napi_get_cb_info(env, info, &count, given, NULL, NULL);
  napi_get_value_double(env, given[0], &number);
  napi_get_value_double(env, given[1], &x);
  napi_get_value_double(env, given[2], &y);
  napi_get_value_string_utf8(env, given[3], path, sizeof path, &length);
  napi_get_value_string_utf8(env, given[4], bounds, sizeof bounds, &length);
  sscanf(bounds, "%lf %lf %lf %lf", b, b + 1, b + 2, b + 3);
  @autoreleasepool {
    if (!clicks) clicks = [NSMutableDictionary dictionary];
    id app = CFBridgingRelease(AXUIElementCreateApplication(getpid()));
    Seen *seen = [Seen new];
    seen->bounds = CGRectMake(b[0], b[1], b[2], b[3]);
    seen->hasPoint = x >= 0;
    seen->point = CGPointMake(x, y);
    seen->element = x >= 0 ? elementAt(app, seen->point) : valueOf(app, kAXFocusedUIElementAttribute);
    seen->frame = frameOf(seen->element);
    seen->image = pictureAt(path);
    // The test window is not in front, so its fields never have the focus for macOS. The one that was clicked stands for it.
    id focus = valueOf(app, kAXFocusedUIElementAttribute);
    seen->field = fieldOf(focus ?: lastField, seen->bounds);
    if (isWritable(seen->element)) lastField = seen->element;
    clicks[@((int)number)] = seen;
    NSMutableDictionary *told = [moreOf(seen) mutableCopy];
    told[@"element"] = seen->element ? describe(seen->element) : (id)NSNull.null;
    NSString *text = [[NSString alloc] initWithData:[NSJSONSerialization dataWithJSONObject:told options:0 error:nil] encoding:NSUTF8StringEncoding];
    napi_create_string_utf8(env, text.UTF8String, strlen(text.UTF8String), &answer);
  }
  return answer;
}

// compare(open, pick, picture after)
static napi_value compareNow(napi_env env, napi_callback_info info) {
  size_t count = 3, length;
  napi_value given[3], answer;
  double open, pick;
  char path[1000] = {0};
  napi_get_cb_info(env, info, &count, given, NULL, NULL);
  napi_get_value_double(env, given[0], &open);
  napi_get_value_double(env, given[1], &pick);
  napi_get_value_string_utf8(env, given[2], path, sizeof path, &length);
  @autoreleasepool {
    CGImageRef after = pictureAt(path);
    NSDictionary *told = compare(clicks[@((int)open)], clicks[@((int)pick)], after);
    if (after) CGImageRelease(after);
    NSString *text = [[NSString alloc] initWithData:[NSJSONSerialization dataWithJSONObject:told options:0 error:nil] encoding:NSUTF8StringEncoding];
    napi_create_string_utf8(env, text.UTF8String, strlen(text.UTF8String), &answer);
  }
  return answer;
}

static NSString *nativeResult;

static id childWith(id element, NSString *role, NSString *name, int depth) {
  if (!element || depth == 0) return nil;
  if ([textOf(element, kAXRoleAttribute) isEqualToString:role] && (!name || [nameOf(element) isEqualToString:name])) return element;
  id children = valueOf(element, kAXChildrenAttribute);
  if ([children isKindOfClass:NSArray.class]) for (id one in children) { id found = childWith(one, role, name, depth - 1); if (found) return found; }
  return nil;
}

static Seen *seenAt(CGPoint point, NSMutableDictionary *told) {
  id app = CFBridgingRelease(AXUIElementCreateApplication(getpid()));
  Place place = placeOf(getpid(), &point);
  Seen *seen = [Seen new];
  seen->element = elementAt(app, point);
  seen->bounds = place.bounds; seen->frame = frameOf(seen->element); seen->field = CGRectNull;
  seen->point = point; seen->hasPoint = YES; seen->popup = place.popup;
  seen->image = take(place);
  [told addEntriesFromDictionary:moreOf(seen)];
  told[@"element"] = seen->element ? describe(seen->element) : (id)NSNull.null;
  told[@"popup"] = @((BOOL)(place.popup != 0));
  return seen;
}

static void storePicture(CGImageRef image, NSString *path) {
  if (!image) return;
  CGImageDestinationRef file = CGImageDestinationCreateWithURL((__bridge CFURLRef)[NSURL fileURLWithPath:path], CFSTR("public.png"), 1, NULL);
  CGImageDestinationAddImage(file, image, NULL);
  CGImageDestinationFinalize(file);
  CFRelease(file);
}

static void later(double seconds, void (^job)(void)) {
  // Also while a menu is open, when the main queue stands still
  [NSRunLoop.mainRunLoop addTimer:[NSTimer timerWithTimeInterval:seconds repeats:NO block:^(NSTimer *timer) { (void)timer; @autoreleasepool { job(); } }] forMode:NSRunLoopCommonModes];
}

// chooseNative(x, y, option, picture): call it, then click the list. Looks at the open native list, chooses, and keeps what the watcher would tell.
static napi_value chooseNative(napi_env env, napi_callback_info info) {
  size_t count = 4, length;
  napi_value given[4], answer;
  double x, y;
  char part[2][1000] = {{0}};
  napi_get_cb_info(env, info, &count, given, NULL, NULL);
  napi_get_value_double(env, given[0], &x);
  napi_get_value_double(env, given[1], &y);
  napi_get_value_string_utf8(env, given[2], part[0], 1000, &length);
  napi_get_value_string_utf8(env, given[3], part[1], 1000, &length);
  NSString *option = @(part[0]), *path = @(part[1]);
  nativeResult = nil;
  @autoreleasepool {
    NSMutableDictionary *first = [NSMutableDictionary dictionary], *second = [NSMutableDictionary dictionary];
    CGPoint point = CGPointMake(x, y);
    Seen *open = seenAt(point, first);
    NSWindow *window = NSApp.windows.firstObject;
    for (NSWindow *one in NSApp.windows) if (one.visible && one.contentView.frame.size.width > 300) window = one;
    later(0.7, ^{
      id app = CFBridgingRelease(AXUIElementCreateApplication(getpid()));
      id item = childWith(open->element, @"AXMenuItem", option, 8) ?: childWith(app, @"AXMenuItem", option, 25);
      CGRect frame = frameOf(item);
      if (CGRectIsNull(frame)) { 
        NSMutableArray *seen = [NSMutableArray array];
        for (NSDictionary *w in CFBridgingRelease(CGWindowListCopyWindowInfo(kCGWindowListOptionOnScreenOnly, kCGNullWindowID))) if ([w[(id)kCGWindowOwnerPID] intValue] == getpid()) [seen addObject:[w[(id)kCGWindowLayer] stringValue]];
        nativeResult = [NSString stringWithFormat:@"{\"error\":\"no menu item, window layers %@, app active %d, key %d\"}", [seen componentsJoinedByString:@" "], NSApp.active, window.keyWindow];
        return;
      }
      Seen *pick = seenAt(CGPointMake(CGRectGetMidX(frame), CGRectGetMidY(frame)), second);
      storePicture(pick->image, path);
      AXUIElementPerformAction((__bridge AXUIElementRef)item, kAXPressAction);
      later(0.8, ^{
        Place place = placeOf(getpid(), &point);
        CGImageRef after = take(place);
        NSDictionary *all = @{@"open": first, @"pick": second, @"compared": compare(open, pick, after)};
        if (after) CGImageRelease(after);
        nativeResult = [[NSString alloc] initWithData:[NSJSONSerialization dataWithJSONObject:all options:0 error:nil] encoding:NSUTF8StringEncoding];
      });
    });
  }
  napi_create_string_utf8(env, "", 0, &answer);
  return answer;
}

static napi_value nativeDone(napi_env env, napi_callback_info info) {
  (void)info;
  napi_value answer;
  const char *text = (nativeResult ?: @"").UTF8String;
  napi_create_string_utf8(env, text, strlen(text), &answer);
  return answer;
}

__attribute__((visibility("default"))) napi_value napi_register_module_v1(napi_env env, napi_value exports) {
  napi_value made;
  extern int napi_set_named_property(napi_env, napi_value, const char *, napi_value);
  napi_create_function(env, "look", 4, look, NULL, &made);
  napi_set_named_property(env, exports, "look", made);
  napi_create_function(env, "act", 3, actNow, NULL, &made);
  napi_set_named_property(env, exports, "act", made);
  napi_create_function(env, "holds", 5, holdsNow, NULL, &made);
  napi_set_named_property(env, exports, "holds", made);
  napi_create_function(env, "press", 5, pressNow, NULL, &made);
  napi_set_named_property(env, exports, "press", made);
  napi_create_function(env, "compare", 7, compareNow, NULL, &made);
  napi_set_named_property(env, exports, "compare", made);
  napi_create_function(env, "chooseNative", 12, chooseNative, NULL, &made);
  napi_set_named_property(env, exports, "chooseNative", made);
  napi_create_function(env, "nativeDone", 10, nativeDone, NULL, &made);
  napi_set_named_property(env, exports, "nativeDone", made);
  return exports;
}
