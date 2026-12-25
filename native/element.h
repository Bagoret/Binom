// Finds the control at a point and its name. Shared by the task watcher and its test.
#import "look.h"

static BOOL isOneOf(NSString *role, NSArray<NSString *> *all) { return role && [all containsObject:role]; }

static NSArray<NSString *> *editable(void) { return @[@"AXTextField", @"AXTextArea", @"AXComboBox", @"AXSearchField"]; }
static NSArray<NSString *> *controls(void) {
  return @[@"AXButton", @"AXLink", @"AXCheckBox", @"AXRadioButton", @"AXPopUpButton", @"AXComboBox", @"AXTextField", @"AXTextArea",
    @"AXSearchField", @"AXMenuItem", @"AXMenuBarItem", @"AXMenuButton", @"AXTab", @"AXDisclosureTriangle", @"AXSlider", @"AXSwitch"];
}

static BOOL isSecure(id element) {
  return [textOf(element, kAXSubroleAttribute) isEqualToString:@"AXSecureTextField"] || [textOf(element, kAXRoleAttribute) isEqualToString:@"AXSecureTextField"];
}

static NSString *trimmed(NSString *text) {
  NSString *clean = [text stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
  return clean.length ? clean : nil;
}

/// Fixed text inside an element, as in a button made of several parts. Never what stands in a field.
static void addText(id element, int depth, int *left, NSMutableArray<NSString *> *found) {
  if (depth == 0 || --*left < 0) return;
  NSString *role = textOf(element, kAXRoleAttribute);
  if (isOneOf(role, editable()) || isSecure(element)) return;
  if ([role isEqualToString:@"AXStaticText"]) {
    NSString *text = trimmed(textOf(element, kAXValueAttribute));
    if (text) [found addObject:text];
    return;
  }
  id children = valueOf(element, kAXChildrenAttribute);
  if ([children isKindOfClass:NSArray.class]) for (id child in children) addText(child, depth - 1, left, found);
}

static NSString *nameOf(id element) {
  for (NSString *key in @[@"AXTitle", @"AXDescription"]) {
    NSString *text = trimmed(textOf(element, (__bridge CFStringRef)key));
    if (text) return text;
  }
  id label = valueOf(element, kAXTitleUIElementAttribute);
  if (label) {
    NSString *text = trimmed(textOf(label, kAXValueAttribute)) ?: trimmed(textOf(label, kAXTitleAttribute));
    if (text) return text;
  }
  for (NSString *key in @[@"AXPlaceholderValue", @"AXHelp"]) {
    NSString *text = trimmed(textOf(element, (__bridge CFStringRef)key));
    if (text) return text;
  }
  NSMutableArray<NSString *> *found = [NSMutableArray array];
  int left = 40;
  addText(element, 5, &left, found);
  NSString *text = trimmed([found componentsJoinedByString:@" "]);
  return text.length > 200 ? [text substringToIndex:200] : text;
}

/// The control that a click on this element means: the link around a text, the button around an icon.
static id controlOf(id element) {
  id one = element;
  for (int i = 0; one && i < 8; i++) {
    NSString *role = textOf(one, kAXRoleAttribute);
    if (isOneOf(role, controls())) return one;
    if (isOneOf(role, @[@"AXWebArea", @"AXWindow", @"AXSheet", @"AXApplication"])) break;
    one = valueOf(one, kAXParentAttribute);
  }
  return element;
}

/// CGRectNull if there is none, as with a locked screen. Its numbers are infinite, so never put them into JSON.
static CGRect frameOf(id element) {
  id value = valueOf(element, CFSTR("AXFrame"));
  CGRect frame = CGRectNull;
  if (value && CFGetTypeID((__bridge CFTypeRef)value) == AXValueGetTypeID()) AXValueGetValue((__bridge AXValueRef)value, kAXValueCGRectType, &frame);
  BOOL isReal = isfinite(frame.origin.x) && isfinite(frame.origin.y) && isfinite(frame.size.width) && isfinite(frame.size.height);
  return isReal ? frame : CGRectNull;
}

static id describe(id element) {
  NSString *role = textOf(element, kAXRoleAttribute);
  if (!role) return NSNull.null;
  BOOL secure = isSecure(element);
  if ([textOf(element, kAXSubroleAttribute) isEqualToString:@"AXTabButton"]) role = @"AXTab";
  if ([role isEqualToString:@"AXSecureTextField"]) role = @"AXTextField";
  return @{@"role": role, @"name": nameOf(element) ?: (id)NSNull.null, @"secure": @(secure)};
}

static id elementAt(id from, CGPoint point) {
  AXUIElementRef found = NULL;
  AXUIElementCopyElementAtPosition((__bridge AXUIElementRef)from, (float)point.x, (float)point.y, &found);
  return controlOf(CFBridgingRelease(found));
}

/// Chromium and Electron tell what is on a page only after this. It is taken back at the end.
static void openPages(pid_t pid, BOOL on) {
  id app = CFBridgingRelease(AXUIElementCreateApplication(pid));
  AXUIElementSetMessagingTimeout((__bridge AXUIElementRef)app, 0.5);
  for (NSString *key in @[@"AXManualAccessibility", @"AXEnhancedUserInterface"])
    AXUIElementSetAttributeValue((__bridge AXUIElementRef)app, (__bridge CFStringRef)key, on ? kCFBooleanTrue : kCFBooleanFalse);
}
