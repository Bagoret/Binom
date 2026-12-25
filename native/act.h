// Finds one control by role and name, presses it or writes into it. Knows no positions, so it can never click blindly.
#import "element.h"

static const int SEARCH_LIMIT = 6000;
static const NSTimeInterval SEARCH_TIME = 4;

/// The same cleaning as for recorded names, see addEvent.
static NSString *cleanName(NSString *name) {
  if (!name) return nil;
  NSMutableArray<NSString *> *words = [NSMutableArray array];
  NSMutableCharacterSet *gaps = [NSCharacterSet.whitespaceAndNewlineCharacterSet mutableCopy];
  [gaps formUnionWithCharacterSet:NSCharacterSet.controlCharacterSet];
  for (NSString *word in [name componentsSeparatedByCharactersInSet:gaps]) if (word.length) [words addObject:word];
  NSString *text = [words componentsJoinedByString:@" "];
  return text.length > 120 ? [[text substringToIndex:120] stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceCharacterSet] : text;
}

static NSString *roleOf(id element) {
  id told = describe(element);
  return [told isKindOfClass:NSDictionary.class] ? told[@"role"] : nil;
}

/// NO if the window was too big to see all of it.
static BOOL collect(id element, NSString *role, NSString *name, int depth, int *left, NSDate *end, NSMutableArray *found) {
  if (!element) return YES;
  if (depth == 0 || --*left < 0 || end.timeIntervalSinceNow < 0) return NO;
  if ([roleOf(element) isEqualToString:role] && [cleanName(nameOf(element)) isEqualToString:name]) {
    CGRect frame = frameOf(element);
    if (!CGRectIsNull(frame) && frame.size.width > 0 && frame.size.height > 0) [found addObject:element];
  }
  id children = valueOf(element, kAXChildrenAttribute);
  BOOL all = YES;
  if ([children isKindOfClass:NSArray.class]) for (id child in children) all = collect(child, role, name, depth - 1, left, end, found) && all;
  return all;
}

/// The only control with this role and name that can be used, or why there is none.
static NSString *findOne(id window, NSString *role, NSString *name, id __strong *one) {
  if (!window || !role.length || !name.length) return @"none";
  NSMutableArray *found = [NSMutableArray array];
  int left = SEARCH_LIMIT;
  BOOL all = collect(window, role, name, 80, &left, [NSDate dateWithTimeIntervalSinceNow:SEARCH_TIME], found);
  if (found.count > 1) return @"many";
  if (!all) return @"unsure";
  if (!found.count) return @"none";
  if (isSecure(found[0])) return @"secure";
  id enabled = valueOf(found[0], kAXEnabledAttribute);
  if ([enabled isKindOfClass:NSNumber.class] && ![enabled boolValue]) return @"off";
  *one = found[0];
  return nil;
}

/// Presses, or writes if there is a text. Returns nil when done, or why not. `used` is the element.
static NSString *act(id window, NSString *role, NSString *name, NSString *text, id __strong *used) {
  id found = nil;
  NSString *why = findOne(window, role, name, &found);
  if (why) return why;
  AXUIElementRef one = (__bridge AXUIElementRef)found;
  *used = found;
  if (!text) return AXUIElementPerformAction(one, kAXPressAction) == kAXErrorSuccess ? nil : @"failed";
  if (!isOneOf(role, @[@"AXTextField", @"AXTextArea", @"AXSearchField"])) return @"failed";
  AXUIElementSetAttributeValue(one, kAXFocusedAttribute, kCFBooleanTrue);
  return AXUIElementSetAttributeValue(one, kAXValueAttribute, (__bridge CFTypeRef)text) == kAXErrorSuccess ? nil : @"failed";
}

/// Does the field hold what was written? Only used right after `act` wrote it.
static BOOL holds(id field, NSString *text) { return [textOf(field, kAXValueAttribute) isEqualToString:text]; }
