import 'pending_build_storage_stub.dart'
    if (dart.library.js_interop) 'pending_build_storage_web.dart' as platform;

/// Browser-tab storage for public guest intent. Native apps keep it in memory.
class PendingBuildStorage {
  const PendingBuildStorage({
    this.read = platform.read,
    this.write = platform.write,
  });

  final String? Function() read;
  final void Function(String?) write;
}
