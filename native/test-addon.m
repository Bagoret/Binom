// Loads the reading code of the task watcher into a test app. An app may always read its own windows, so this needs no permission.
#import "act.h"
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

__attribute__((visibility("default"))) napi_value napi_register_module_v1(napi_env env, napi_value exports) {
  napi_value made;
  extern int napi_set_named_property(napi_env, napi_value, const char *, napi_value);
  napi_create_function(env, "look", 4, look, NULL, &made);
  napi_set_named_property(env, exports, "look", made);
  napi_create_function(env, "act", 3, actNow, NULL, &made);
  napi_set_named_property(env, exports, "act", made);
  napi_create_function(env, "holds", 5, holdsNow, NULL, &made);
  napi_set_named_property(env, exports, "holds", made);
  return exports;
}
