import AVFoundation
import Flutter
import QuickLook
import UIKit
import UserNotifications

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate {
  private let arrivalCamera = ArrivalCamera()
  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  func didInitializeImplicitFlutterEngine(_ engineBridge: FlutterImplicitEngineBridge) {
    GeneratedPluginRegistrant.register(with: engineBridge.pluginRegistry)
    let channel = FlutterMethodChannel(name: "helm/breathtaking",
                                       binaryMessenger: engineBridge.applicationRegistrar.messenger())
    channel.setMethodCallHandler { [weak self] call, result in
      self?.handleTripMode(call, result)
    }
  }

  private func handleTripMode(_ call: FlutterMethodCall, _ result: @escaping FlutterResult) {
    let args = call.arguments as? [String: Any] ?? [:]
    let center = UNUserNotificationCenter.current()
    switch call.method {
    case "scheduleAlerts":
      let alerts = args["alerts"] as? [[String: Any]] ?? []
      let schedule = {
        if alerts.isEmpty {
          DispatchQueue.main.async { result(true) }
          return
        }
        center.requestAuthorization(options: [.alert, .sound]) { allowed, error in
          if !allowed || error != nil {
            DispatchQueue.main.async { result(false) }
            return
          }
          let pending = DispatchGroup()
          let lock = NSLock()
          var added = true
          var hasFutureAlert = false
          for alert in alerts {
            guard let id = alert["id"] as? String, let at = alert["at"] as? NSNumber else { continue }
            let seconds = at.doubleValue / 1000 - Date().timeIntervalSince1970
            guard seconds > 0 else { continue }
            hasFutureAlert = true
            let content = UNMutableNotificationContent()
            content.title = alert["title"] as? String ?? "HELM trip reminder"
            content.body = alert["body"] as? String ?? ""
            content.sound = .default
            let trigger = UNTimeIntervalNotificationTrigger(timeInterval: seconds, repeats: false)
            pending.enter()
            center.add(UNNotificationRequest(identifier: id, content: content, trigger: trigger)) { error in
              if error != nil {
                lock.lock()
                added = false
                lock.unlock()
              }
              pending.leave()
            }
          }
          pending.notify(queue: .main) { result(hasFutureAlert && added) }
        }
      }
      if let prefix = args["replacePrefix"] as? String,
         let scope = args["scope"] as? String, prefix.hasPrefix(scope + "|"), prefix.count > scope.count + 1 {
        center.getPendingNotificationRequests { requests in
          center.removePendingNotificationRequests(withIdentifiers: requests.map(\.identifier).filter { $0.hasPrefix(prefix) })
          center.getDeliveredNotifications { delivered in
            center.removeDeliveredNotifications(withIdentifiers:
              delivered.map { $0.request.identifier }.filter { $0.hasPrefix(prefix) })
            schedule()
          }
        }
      } else {
        schedule()
      }
    case "clearAlerts":
      let prefix = (args["scope"] as? String ?? "") + "|"
      center.getPendingNotificationRequests { requests in
        center.removePendingNotificationRequests(withIdentifiers: requests.map(\.identifier).filter { $0.hasPrefix(prefix) })
        DispatchQueue.main.async { result(nil) }
      }
    case "hasVoucher", "saveVoucher", "openVoucher":
      do {
        try handleVoucher(call.method, args, result)
      } catch {
        result(FlutterError(code: "trip_voucher", message: "This voucher is unavailable.", details: nil))
      }
    case "takeArrivalPhoto":
      if let presenter = activePresenter() {
        arrivalCamera.takePhoto(from: presenter, result: result)
      } else {
        result(FlutterError(code: "arrival_camera", message: "Camera is unavailable.", details: nil))
      }
    case "saveArrivalPhoto", "loadArrivalPhoto", "deleteArrivalPhoto":
      do {
        try handleArrivalPhoto(call.method, args, result)
      } catch {
        result(FlutterError(code: "arrival_photo", message: "Could not access the private photo.", details: nil))
      }
    case "shareTripPostcard":
      do {
        try shareTripPostcard(call.arguments, result)
      } catch {
        result(FlutterError(code: "trip_postcard", message: "Sharing is unavailable.", details: nil))
      }
    default:
      result(FlutterMethodNotImplemented)
    }
  }

  private func shareTripPostcard(_ argument: Any?, _ result: @escaping FlutterResult) throws {
    guard let bytes = argument as? FlutterStandardTypedData,
          !bytes.data.isEmpty, bytes.data.count <= 10 * 1024 * 1024,
          let presenter = activePresenter() else { throw CocoaError(.fileWriteUnknown) }
    let manager = FileManager.default
    let folder = manager.temporaryDirectory.appendingPathComponent("helm-postcard-" + UUID().uuidString)
    try manager.createDirectory(at: folder, withIntermediateDirectories: false)
    let file = folder.appendingPathComponent("Thailand-postcard.png")
    do {
      try bytes.data.write(to: file, options: [.atomic, .completeFileProtectionUnlessOpen])
    } catch {
      try? manager.removeItem(at: folder)
      throw error
    }
    let share = UIActivityViewController(activityItems: [file], applicationActivities: nil)
    share.popoverPresentationController?.sourceView = presenter.view
    share.popoverPresentationController?.sourceRect = CGRect(x: presenter.view.bounds.midX,
      y: presenter.view.bounds.midY, width: 1, height: 1)
    share.completionWithItemsHandler = { _, _, _, _ in
      try? manager.removeItem(at: folder)
      DispatchQueue.main.async { result(nil) }
    }
    presenter.present(share, animated: true)
  }

  private func activePresenter() -> UIViewController? {
    guard let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene })
            .first(where: { $0.activationState == .foregroundActive }),
          var presenter = scene.windows.first(where: { $0.isKeyWindow })?.rootViewController else { return nil }
    while let presented = presenter.presentedViewController { presenter = presented }
    return presenter
  }

  private func handleArrivalPhoto(_ method: String, _ args: [String: Any], _ result: FlutterResult) throws {
    guard let key = args["key"] as? String,
          key.range(of: "^[A-Za-z0-9_-][A-Za-z0-9._-]{0,179}$", options: .regularExpression) != nil else {
      throw CocoaError(.fileWriteInvalidFileName)
    }
    let manager = FileManager.default
    var folder = try manager.url(for: .applicationSupportDirectory, in: .userDomainMask,
                                 appropriateFor: nil, create: true).appendingPathComponent("arrival-photos")
    try manager.createDirectory(at: folder, withIntermediateDirectories: true)
    var metadata = URLResourceValues()
    metadata.isExcludedFromBackup = true
    try folder.setResourceValues(metadata)
    let file = folder.appendingPathComponent(key).appendingPathExtension("jpg")
    switch method {
    case "saveArrivalPhoto":
      guard let bytes = args["bytes"] as? FlutterStandardTypedData,
            !bytes.data.isEmpty, bytes.data.count <= 3 * 1024 * 1024 else { throw CocoaError(.fileWriteUnknown) }
      try bytes.data.write(to: file, options: [.atomic, .completeFileProtection])
      result(nil)
    case "loadArrivalPhoto":
      result(manager.fileExists(atPath: file.path) ? FlutterStandardTypedData(bytes: try Data(contentsOf: file)) : nil)
    default:
      if manager.fileExists(atPath: file.path) { try manager.removeItem(at: file) }
      result(nil)
    }
  }

  private func handleVoucher(_ method: String, _ args: [String: Any], _ result: FlutterResult) throws {
    guard let key = args["key"] as? String,
          key.range(of: "^[A-Za-z0-9._-]{1,180}$", options: .regularExpression) != nil,
          key != ".", key != ".." else { throw CocoaError(.fileWriteInvalidFileName) }
    let manager = FileManager.default
    var folder = try manager.url(for: .applicationSupportDirectory, in: .userDomainMask,
                                 appropriateFor: nil, create: true).appendingPathComponent("trip-vouchers")
    try manager.createDirectory(at: folder, withIntermediateDirectories: true)
    var metadata = URLResourceValues()
    metadata.isExcludedFromBackup = true
    try folder.setResourceValues(metadata)
    let file = folder.appendingPathComponent(key)
    if method == "hasVoucher" {
      result(manager.fileExists(atPath: file.path))
      return
    }
    let types = ["application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"]
    guard let mime = args["contentType"] as? String, let ext = types[mime] else {
      throw CocoaError(.fileReadUnknown)
    }
    if method == "saveVoucher" {
      guard let bytes = args["bytes"] as? FlutterStandardTypedData,
            !bytes.data.isEmpty, bytes.data.count <= 10 * 1024 * 1024 else { throw CocoaError(.fileWriteUnknown) }
      try bytes.data.write(to: file, options: [.atomic, .completeFileProtectionUnlessOpen])
      result(nil)
      return
    }
    guard let presenter = activePresenter() else {
      throw CocoaError(.fileReadUnknown)
    }
    let preview = folder.appendingPathComponent(UUID().uuidString).appendingPathExtension(ext)
    try manager.copyItem(at: file, to: preview)
    presenter.present(TripVoucherPreview(file: preview), animated: true)
    result(nil)
  }
}

private final class ArrivalCamera: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
  private var completion: FlutterResult?

  func takePhoto(from presenter: UIViewController, result: @escaping FlutterResult) {
    guard completion == nil, UIImagePickerController.isSourceTypeAvailable(.camera) else {
      result(FlutterError(code: "arrival_camera", message: "Camera is unavailable.", details: nil))
      return
    }
    completion = result
    switch AVCaptureDevice.authorizationStatus(for: .video) {
    case .authorized:
      openCamera(from: presenter)
    case .notDetermined:
      AVCaptureDevice.requestAccess(for: .video) { [weak self, weak presenter] granted in
        DispatchQueue.main.async {
          guard let self else { return }
          if !granted {
            self.finish(with: self.permissionError)
          } else if let presenter, presenter.viewIfLoaded?.window != nil {
            self.openCamera(from: presenter)
          } else {
            self.finish(with: FlutterError(code: "arrival_camera", message: "Camera is unavailable.", details: nil))
          }
        }
      }
    case .denied, .restricted:
      finish(with: permissionError)
    @unknown default:
      finish(with: permissionError)
    }
  }

  private var permissionError: FlutterError {
    FlutterError(code: "arrival_camera_permission", message: "Camera access is off.", details: nil)
  }

  private func openCamera(from presenter: UIViewController) {
    let picker = UIImagePickerController()
    picker.sourceType = .camera
    if UIImagePickerController.isCameraDeviceAvailable(.front) {
      picker.cameraDevice = .front
    }
    picker.delegate = self
    presenter.present(picker, animated: true)
  }

  func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
    finish(picker, with: nil)
  }

  func imagePickerController(_ picker: UIImagePickerController,
                             didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
    guard let image = info[.originalImage] as? UIImage, max(image.size.width, image.size.height) > 0 else {
      finish(picker, with: FlutterError(code: "arrival_camera", message: "Could not read the camera photo.", details: nil))
      return
    }
    let scale = min(1, 1200 / max(image.size.width, image.size.height))
    let size = CGSize(width: max(1, image.size.width * scale), height: max(1, image.size.height * scale))
    let format = UIGraphicsImageRendererFormat()
    format.opaque = true
    format.scale = 1
    let bytes = UIGraphicsImageRenderer(size: size, format: format).jpegData(withCompressionQuality: 0.85) { _ in
      image.draw(in: CGRect(origin: .zero, size: size))
    }
    finish(picker, with: FlutterStandardTypedData(bytes: bytes))
  }

  private func finish(_ picker: UIImagePickerController, with value: Any?) {
    picker.dismiss(animated: true) { self.finish(with: value) }
  }

  private func finish(with value: Any?) {
    let result = completion
    completion = nil
    result?(value)
  }
}

private final class TripVoucherPreview: QLPreviewController, QLPreviewControllerDataSource {
  private let file: URL

  init(file: URL) {
    self.file = file
    super.init(nibName: nil, bundle: nil)
    dataSource = self
  }

  required init?(coder: NSCoder) { return nil }

  deinit { try? FileManager.default.removeItem(at: file) }

  func numberOfPreviewItems(in controller: QLPreviewController) -> Int { 1 }

  func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem {
    file as NSURL
  }
}
