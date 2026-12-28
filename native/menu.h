// Compares the window at two clicks: did a menu open after the first, and was something chosen in it with the second?
// Only tells facts. src/core/menu.ts decides. All of it stays on this computer, also the reading of text in pictures.
#import "element.h"
#import <Vision/Vision.h>
#import <dlfcn.h>

/// What was on the screen at one click. The picture stays in memory and is dropped if nobody asks for it.
@interface Seen : NSObject {
@public
  CGImageRef image;
  CGRect bounds, frame, field; // field: where text is being entered
  CGPoint point;
  BOOL hasPoint;
  id element;
  CGWindowID popup; // the window of a native menu, or 0
}
@end
@implementation Seen
- (void)dealloc { if (image) CGImageRelease(image); }
@end

/// `popup` is an open menu of the same app. It is a window of its own.
typedef struct { CGWindowID window, popup; CGRect bounds; CGRect element; } Place;

/// The top window of an app at a point, or its top normal window. With a menu open, the window below it with the menu.
static Place placeOf(pid_t pid, const CGPoint *point) {
  Place place = {0, 0, CGRectNull, CGRectNull};
  CGRect menu = CGRectNull;
  NSArray *all = CFBridgingRelease(CGWindowListCopyWindowInfo(kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements, kCGNullWindowID));
  for (NSDictionary *one in all) {
    if ([one[(id)kCGWindowOwnerPID] intValue] != pid) continue;
    CGRect bounds;
    if (!CGRectMakeWithDictionaryRepresentation((__bridge CFDictionaryRef)one[(id)kCGWindowBounds], &bounds)) continue;
    int layer = [one[(id)kCGWindowLayer] intValue];
    if (!place.popup && layer == (int)CGWindowLevelForKey(kCGPopUpMenuWindowLevelKey) && (!point || CGRectContainsPoint(bounds, *point))) {
      place.popup = [one[(id)kCGWindowNumber] unsignedIntValue];
      menu = bounds;
      continue;
    }
    if (layer != 0 || (point && !place.popup && !CGRectContainsPoint(bounds, *point))) {
      if (layer == 0 || !point || !CGRectContainsPoint(bounds, *point)) continue;
    }
    place.window = [one[(id)kCGWindowNumber] unsignedIntValue];
    place.bounds = bounds;
    break;
  }
  if (place.popup) {
    if (!place.window) { place.window = place.popup; place.popup = 0; place.bounds = menu; }
    else place.bounds = CGRectUnion(place.bounds, menu);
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

/// A picture of the window, with its open menu. Answers in some 2 ms, so it shows the moment of the click.
/// Newer systems may drop these calls. Then there is none, and ScreenCaptureKit helps, see shoot.
static CGImageRef take(Place place) CF_RETURNS_RETAINED;
static CGImageRef take(Place place) {
  typedef CGImageRef (*Take)(CGRect, CFArrayRef, CGWindowImageOption);
  Take from = (Take)dlsym(RTLD_DEFAULT, "CGWindowListCreateImageFromArray");
  if (!from || !place.window) return NULL;
  const void *ids[2] = {(void *)(uintptr_t)(place.popup ?: place.window), (void *)(uintptr_t)place.window};
  CFArrayRef all = CFArrayCreate(NULL, ids, place.popup ? 2 : 1, NULL);
  CGImageRef image = from(place.bounds, all, kCGWindowImageBoundsIgnoreFraming);
  CFRelease(all);
  return image;
}

static BOOL isOnScreen(CGWindowID window) {
  for (NSDictionary *one in CFBridgingRelease(CGWindowListCopyWindowInfo(kCGWindowListOptionOnScreenOnly, kCGNullWindowID))) if ([one[(id)kCGWindowNumber] unsignedIntValue] == window) return YES;
  return NO;
}

/// Can a person write into it? Then its text is never read, neither from the app nor from a picture.
static BOOL isWritable(id element) {
  NSString *role = textOf(element, kAXRoleAttribute);
  if (isSecure(element) || isOneOf(role, @[@"AXTextField", @"AXTextArea", @"AXSearchField"])) return YES;
  if (![role isEqualToString:@"AXComboBox"]) return NO;
  // Chromium says of a list without a text box that it has no editable part. Of all others that is not known, so they count as fields.
  return !valueOf(element, CFSTR("ChromeAXNodeId")) || valueOf(element, CFSTR("AXEditableAncestor"));
}

static const double CELL = 4; // points

typedef struct { int w, h; NSData *data; } Cells;

static Cells cellsOf(CGImageRef image, CGRect bounds) {
  Cells made = {MAX(1, (int)(bounds.size.width / CELL)), MAX(1, (int)(bounds.size.height / CELL)), nil};
  NSMutableData *data = [NSMutableData dataWithLength:(NSUInteger)(made.w * made.h * 4)];
  CGColorSpaceRef space = CGColorSpaceCreateDeviceRGB();
  CGContextRef context = CGBitmapContextCreate(data.mutableBytes, (size_t)made.w, (size_t)made.h, 8, (size_t)made.w * 4, space, (CGBitmapInfo)kCGImageAlphaNoneSkipLast);
  CGColorSpaceRelease(space);
  if (!context) return made;
  CGContextSetInterpolationQuality(context, kCGInterpolationHigh);
  CGContextDrawImage(context, CGRectMake(0, 0, made.w, made.h), image);
  CGContextRelease(context);
  made.data = data;
  return made;
}

static BOOL differs(Cells a, Cells b, int at) {
  const uint8_t *one = a.data.bytes, *two = b.data.bytes;
  for (int i = 0; i < 3; i++) if (abs(one[at * 4 + i] - two[at * 4 + i]) > 8) return YES;
  return NO;
}

/// Areas that changed, in points from the corner of the window. Changes close together count as one.
static NSArray<NSValue *> *changes(Cells a, Cells b) {
  if (!a.data || !b.data || a.w != b.w || a.h != b.h) return @[];
  int w = a.w, h = a.h, reach = 2;
  NSMutableData *wide = [NSMutableData dataWithLength:(NSUInteger)(w * h)], *stack = [NSMutableData dataWithLength:(NSUInteger)(w * h) * sizeof(int)];
  uint8_t *on = wide.mutableBytes;
  int *next = stack.mutableBytes;
  for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) {
    if (!differs(a, b, y * w + x)) continue;
    for (int j = MAX(0, y - reach); j <= MIN(h - 1, y + reach); j++) for (int i = MAX(0, x - reach); i <= MIN(w - 1, x + reach); i++) on[j * w + i] = 1;
  }
  NSMutableArray<NSValue *> *found = [NSMutableArray array];
  for (int start = 0; start < w * h; start++) {
    if (on[start] != 1) continue;
    int count = 0, left = w, right = 0, top = h, bottom = 0;
    next[count++] = start;
    on[start] = 2;
    while (count) {
      int at = next[--count], x = at % w, y = at / w;
      left = MIN(left, x); right = MAX(right, x); top = MIN(top, y); bottom = MAX(bottom, y);
      const int beside[4] = {x > 0 ? at - 1 : -1, x < w - 1 ? at + 1 : -1, y > 0 ? at - w : -1, y < h - 1 ? at + w : -1};
      for (int i = 0; i < 4; i++) if (beside[i] >= 0 && on[beside[i]] == 1) { on[beside[i]] = 2; next[count++] = beside[i]; }
    }
    CGRect box = CGRectInset(CGRectMake(left * CELL, top * CELL, (right - left + 1) * CELL, (bottom - top + 1) * CELL), reach * CELL, reach * CELL);
    if (!CGRectIsNull(box) && box.size.width >= CELL && box.size.height >= CELL) [found addObject:[NSValue valueWithRect:box]];
  }
  return found;
}

/// Which part of an area changed, from 0 to 1.
static double share(Cells a, Cells b, CGRect area) {
  if (!a.data || !b.data || a.w != b.w || a.h != b.h) return 1;
  int all = 0, changed = 0;
  for (int y = MAX(0, (int)(area.origin.y / CELL)); y < MIN(a.h, (int)(CGRectGetMaxY(area) / CELL)); y++)
    for (int x = MAX(0, (int)(area.origin.x / CELL)); x < MIN(a.w, (int)(CGRectGetMaxX(area) / CELL)); x++) { all++; changed += differs(a, b, y * a.w + x); }
  return all ? (double)changed / all : 0;
}

static double distance(CGRect a, CGRect b) {
  double x = MAX(0, MAX(a.origin.x - CGRectGetMaxX(b), b.origin.x - CGRectGetMaxX(a))), y = MAX(0, MAX(a.origin.y - CGRectGetMaxY(b), b.origin.y - CGRectGetMaxY(a)));
  return hypot(x, y);
}

static NSDictionary *areaOf(CGRect box) { return @{@"x": @(box.origin.x), @"y": @(box.origin.y), @"w": @(box.size.width), @"h": @(box.size.height)}; }

/// For comparing: letters that look alike in a picture count as the same, nothing else does. "North" must never pass for "South".
static NSString *letters(NSString *text) {
  text = [text stringByFoldingWithOptions:NSDiacriticInsensitiveSearch locale:nil];
  for (NSArray<NSString *> *pair in @[@[@"0", @"o"], @[@"1", @"l"], @[@"I", @"l"], @[@"i", @"l"], @[@"|", @"l"]]) text = [text stringByReplacingOccurrencesOfString:pair[0] withString:pair[1]];
  return [[text.lowercaseString componentsSeparatedByCharactersInSet:NSCharacterSet.alphanumericCharacterSet.invertedSet] componentsJoinedByString:@""];
}

/// The text that the app itself tells at a point, if it is the one that was read there. `field` is YES if it stands in a field.
static NSString *toldText(id from, CGPoint point, NSString *read, BOOL *field) {
  AXUIElementRef hit = NULL;
  AXUIElementCopyElementAtPosition((__bridge AXUIElementRef)from, (float)point.x, (float)point.y, &hit);
  id element = CFBridgingRelease(hit);
  *field = isWritable(controlOf(element));
  if (!element || *field) return nil;
  NSString *text = trimmed([textOf(element, kAXRoleAttribute) isEqualToString:@"AXStaticText"] ? textOf(element, kAXValueAttribute) : nameOf(element));
  NSString *a = letters(text ?: @""), *b = letters(read);
  if (!a.length || !b.length) return nil;
  return [a isEqualToString:b] ? text : nil;
}

/// Reads the text in a part of the picture. `from` is asked for the exact words, nil if they are gone from the screen.
static NSArray<NSDictionary *> *linesIn(CGImageRef image, CGRect bounds, CGRect part, id from, CGRect field) {
  CGRect all = CGRectMake(0, 0, bounds.size.width, bounds.size.height);
  part = CGRectIntersection(part, all);
  if (!image || CGRectIsNull(part) || part.size.width < 8 || part.size.height < 8) return @[];
  double scale = (double)CGImageGetWidth(image) / bounds.size.width;
  CGImageRef cut = CGImageCreateWithImageInRect(image, CGRectMake(part.origin.x * scale, part.origin.y * scale, part.size.width * scale, part.size.height * scale));
  if (!cut) return @[];
  VNRecognizeTextRequest *request = [VNRecognizeTextRequest new];
  request.recognitionLanguages = @[@"en-US", @"de-DE", @"fr-FR"];
  request.usesLanguageCorrection = NO;
  [[[VNImageRequestHandler alloc] initWithCGImage:cut options:@{}] performRequests:@[request] error:nil];
  CGImageRelease(cut);
  NSMutableArray *lines = [NSMutableArray array];
  for (VNRecognizedTextObservation *one in request.results) {
    VNRecognizedText *best = [one topCandidates:1].firstObject;
    if (!best || lines.count >= 80) continue;
    CGRect box = CGRectMake(part.origin.x + one.boundingBox.origin.x * part.size.width, part.origin.y + (1 - CGRectGetMaxY(one.boundingBox)) * part.size.height,
      one.boundingBox.size.width * part.size.width, one.boundingBox.size.height * part.size.height);
    if (!CGRectIsNull(field) && CGRectIntersectsRect(CGRectInset(box, 0, box.size.height / 3), field)) continue;
    BOOL inField = NO;
    NSString *told = from ? toldText(from, CGPointMake(bounds.origin.x + CGRectGetMidX(box), bounds.origin.y + CGRectGetMidY(box)), best.string, &inField) : nil;
    if (inField) continue;
    [lines addObject:@{@"text": told ?: best.string, @"told": @((BOOL)(told != nil)), @"confidence": @(best.confidence), @"area": areaOf(box)}];
  }
  return lines;
}

/// The value that a list shows. Never what stands in a field that a person can write into.
static NSString *shownValue(id element) {
  NSString *role = textOf(element, kAXRoleAttribute);
  if (!isOneOf(role, @[@"AXPopUpButton", @"AXComboBox", @"AXMenuButton"]) || isWritable(element)) return nil;
  return trimmed(textOf(element, kAXValueAttribute));
}

/// The menu or list box around an element with its choices, and the menu items that lead to it. nil if there is none.
static NSDictionary *menuAround(id element, CGRect bounds) {
  NSMutableArray<NSString *> *path = [NSMutableArray array];
  id menu = nil;
  id one = element;
  for (int i = 0; one && i < 14; i++) {
    NSString *role = textOf(one, kAXRoleAttribute);
    if (isOneOf(role, @[@"AXWebArea", @"AXWindow", @"AXApplication", @"AXMenuBar"])) break;
    // A plain list on a page is a content list.
    BOOL isMenu = [role isEqualToString:@"AXMenu"] || ([role isEqualToString:@"AXList"] && !textOf(one, kAXSubroleAttribute));
    if (isMenu && !menu) menu = one;
    if (menu && one != menu && [role isEqualToString:@"AXMenuItem"]) { NSString *name = nameOf(one); if (name) [path insertObject:name atIndex:0]; }
    one = valueOf(one, kAXParentAttribute);
  }
  if (!menu) return nil;
  NSMutableArray *options = [NSMutableArray array];
  id children = valueOf(menu, kAXChildrenAttribute);
  if ([children isKindOfClass:NSArray.class]) for (id child in children) {
    if (options.count >= 40) break;
    NSString *name = textOf(child, kAXRoleAttribute) ? ([textOf(child, kAXRoleAttribute) isEqualToString:@"AXStaticText"] ? trimmed(textOf(child, kAXValueAttribute)) : nameOf(child)) : nil;
    if (name) [options addObject:name];
  }
  (void)bounds;
  return @{@"options": options, @"path": path};
}

/// Where text is being entered at this moment, in points of the window. CGRectNull if nowhere.
static CGRect fieldOf(id focus, CGRect bounds) {
  return focus && isWritable(focus) ? CGRectOffset(frameOf(focus), -bounds.origin.x, -bounds.origin.y) : CGRectNull;
}

/// More about a click than its element: its place in the window, the value of a list, the menu around it.
static NSDictionary *moreOf(Seen *seen) {
  CGRect frame = CGRectOffset(CGRectIntersection(seen->frame, seen->bounds), -seen->bounds.origin.x, -seen->bounds.origin.y);
  return @{
    @"value": shownValue(seen->element) ?: (id)NSNull.null, @"menu": menuAround(seen->element, seen->bounds) ?: (id)NSNull.null,
    @"point": seen->hasPoint ? @{@"x": @(seen->point.x - seen->bounds.origin.x), @"y": @(seen->point.y - seen->bounds.origin.y)} : (id)NSNull.null,
    @"frame": CGRectIsNull(frame) || !isfinite(frame.origin.x) ? (id)NSNull.null : areaOf(frame), @"size": @{@"w": @(seen->bounds.size.width), @"h": @(seen->bounds.size.height)},
  };
}

/// `after` is the window once it is quiet again after `pick`. With the same click twice it only looks at what closed.
static NSDictionary *compare(Seen *open, Seen *pick, CGImageRef after) {
  NSMutableDictionary *told = [@{@"region": NSNull.null, @"inside": @NO, @"gone": @((BOOL)!textOf(pick->element, kAXRoleAttribute)), @"change": @"none", @"before": @[], @"menu": @[], @"after": @[],
    @"value": shownValue(open->element) ?: (id)NSNull.null, @"pictures": @NO} mutableCopy];
  if (pick->popup) told[@"gone"] = @((BOOL)!isOnScreen(pick->popup)); // a native menu, all about it is told by the app
  if (!open->image || !pick->image || !after || !CGSizeEqualToSize(open->bounds.size, pick->bounds.size)) return told;
  told[@"pictures"] = @YES;
  Cells first = cellsOf(open->image, open->bounds), second = cellsOf(pick->image, pick->bounds), third = cellsOf(after, pick->bounds);
  CGSize size = pick->bounds.size;
  CGPoint point = CGPointMake(pick->point.x - pick->bounds.origin.x, pick->point.y - pick->bounds.origin.y);
  CGPoint from = CGPointMake(open->point.x - open->bounds.origin.x, open->point.y - open->bounds.origin.y);
  CGRect control = CGRectOffset(open->frame, -open->bounds.origin.x, -open->bounds.origin.y);
  if (CGRectIsNull(open->frame) || control.size.height > 90) control = CGRectMake(from.x - 20, from.y - 18, 40, 36);
  BOOL alone = open == pick;
  CGRect region = CGRectNull;
  for (NSValue *value in alone ? changes(second, third) : changes(first, second)) {
    CGRect one = value.rectValue;
    double part = one.size.width * one.size.height / (size.width * size.height);
    BOOL holds = pick->hasPoint && CGRectContainsPoint(CGRectInset(one, -4, -4), point);
    if (part > 0.6 || one.size.height < 20 || one.size.width < 24 || (!alone && distance(one, control) > 28) || (alone && !holds)) continue;
    if (holds || CGRectIsNull(region) || (one.size.width * one.size.height > region.size.width * region.size.height && !CGRectContainsPoint(region, point))) region = one;
  }
  if (CGRectIsNull(region)) return told;
  BOOL inside = pick->hasPoint && CGRectContainsPoint(CGRectInset(region, -4, -4), point) && !(CGRectContainsPoint(control, point) && !alone);
  told[@"region"] = areaOf(region);
  told[@"inside"] = @(inside);
  // Closed: what the menu covered is back. If the page went on, everything is new anyway.
  double open1 = share(first, second, region), back = share(first, third, region), moved = share(second, third, region);
  BOOL gone = alone || (moved > 0.3 * open1 && back < 0.5 * open1) || moved > 0.8;
  if (!pick->popup) told[@"gone"] = @(gone);
  if (inside && !gone) {
    // A submenu comes up beside the menu. A tick or another month only changes what is in it.
    told[@"change"] = @"none";
    for (NSValue *value in changes(second, third)) {
      CGRect one = value.rectValue, all = CGRectUnion(one, region);
      if (distance(one, region) > 28) continue;
      BOOL grows = all.size.width > region.size.width + 24 || CGRectGetMaxY(all) > CGRectGetMaxY(region) + 24;
      if (grows && !CGRectContainsRect(CGRectInset(control, -16, -16), one)) told[@"change"] = @"more";
      else if (![told[@"change"] isEqual:@"more"] && CGRectIntersectsRect(one, region)) told[@"change"] = @"row";
    }
  }
  if (pick->hasPoint && !inside && !gone) return told;
  id system = CFBridgingRelease(AXUIElementCreateSystemWide());
  pid_t pid = 0;
  if (pick->element) AXUIElementGetPid((__bridge AXUIElementRef)pick->element, &pid);
  if (pid) system = CFBridgingRelease(AXUIElementCreateApplication(pid));
  AXUIElementSetMessagingTimeout((__bridge AXUIElementRef)system, 0.3);
  if (pick->hasPoint) told[@"menu"] = linesIn(pick->image, pick->bounds, region, nil, pick->field);
  if (alone) { control = CGRectMake(region.origin.x, region.origin.y - 60, region.size.width, 60); }
  CGRect around = CGRectMake(control.origin.x - 240, control.origin.y - 44, control.size.width + 480, control.size.height + 60);
  if (isWritable(open->element)) return told;
  told[@"before"] = linesIn(open->image, open->bounds, around, system, open->field);
  if (gone) told[@"after"] = linesIn(after, pick->bounds, around, system, pick->field);
  return told;
}
