// Loads the reading code of the task watcher into a test app. An app may always read its own windows, so this needs no permission.
#import "element.h"
typedef struct napi_env__ *napi_env; typedef struct napi_value__ *napi_value; typedef struct napi_callback_info__ *napi_callback_info;
extern int napi_create_function(napi_env, const char *, size_t, napi_value (*)(napi_env, napi_callback_info), void *, napi_value *);
extern int napi_get_cb_info(napi_env, napi_callback_info, size_t *, napi_value *, napi_value *, void **);
extern int napi_get_value_double(napi_env, napi_value, double *);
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

__attribute__((visibility("default"))) napi_value napi_register_module_v1(napi_env env, napi_value exports) {
  (void)exports;
  napi_value made;
  napi_create_function(env, "look", 4, look, NULL, &made);
  return made;
}
