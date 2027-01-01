import 'package:web/web.dart' as web;

const _key = 'helm.pending-build.v1';

String? read() {
  try {
    return web.window.sessionStorage.getItem(_key);
  } catch (_) {
    // The browser can deny storage, for example in a restricted iframe.
    return null;
  }
}

void write(String? intent) {
  try {
    final storage = web.window.sessionStorage;
    if (intent == null) {
      storage.removeItem(_key);
    } else {
      storage.setItem(_key, intent);
    }
  } catch (_) {
    // The in-memory handoff still works when storage is unavailable.
  }
}
