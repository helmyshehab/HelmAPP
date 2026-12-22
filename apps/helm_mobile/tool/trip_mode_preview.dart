import 'dart:convert';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/build/trip_gen/breathtaking_screen.dart';
import 'package:helm_mobile/build/trip_gen/breathtaking_services.dart';
import 'package:helm_mobile/build/trip_gen/breathtaking_trip.dart';
import 'package:helm_mobile/theme/helm_theme.dart';
import 'package:helm_mobile/theme/helm_theme_controller.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

/// Isolated Breathtaking Trip Mode preview. Uses the confirmed booking fixture
/// from `test/breathtaking_trip_test.dart` and never contacts staging.
///
/// Camera, private photo files and recap storage on this web preview are
/// simulated. Native iOS/Android camera permission and capture are unverified.
Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final previewCamera = _PreviewArrivalCamera();
  final themeController = await HelmThemeController.load();
  final booking = confirmedTripModeBooking();
  final trip = BreathtakingTrip.fromBooking(booking);
  if (trip == null) {
    throw StateError('Confirmed Trip Mode fixture could not be parsed');
  }
  final network = MockClient(_PreviewApi().handle);
  final api = HelmApiClient(
    baseUrl: 'https://trip-mode-preview.invalid',
    httpClient: network,
  );
  runApp(
    ListenableBuilder(
      listenable: themeController,
      builder: (context, _) => MaterialApp(
        title: 'HELM Trip Mode preview',
        debugShowCheckedModeBanner: false,
        theme: HelmTheme.light(),
        darkTheme: HelmTheme.dark(),
        themeMode: themeController.mode,
        builder: (context, child) => Banner(
          message: 'SIM CAMERA',
          location: BannerLocation.topEnd,
          color: const Color(0xFFBCA47E),
          textStyle: const TextStyle(
            color: Color(0xFF0B151C),
            fontSize: 9,
            fontWeight: FontWeight.w600,
          ),
          child: child ?? const SizedBox.shrink(),
        ),
        home: BreathtakingScreen(
          trip: trip,
          account: 'preview-traveler',
          now: () => DateTime.utc(2027, 3, 17, 2),
          services:
              _PreviewTripServices(api, network, () => booking, previewCamera),
        ),
      ),
    ),
  );
}

/// In-memory stand-in for the native arrival camera channel.
/// This is not a verified device camera, permission prompt or private file store.
class _PreviewArrivalCamera extends MethodChannel {
  _PreviewArrivalCamera() : super('helm/breathtaking');

  final _files = <String, Uint8List>{};
  Uint8List? _captureBytes;

  @override
  Future<T?> invokeMethod<T>(String method, [dynamic arguments]) async {
    final args = arguments as Map?;
    switch (method) {
      case 'takeArrivalPhoto':
        return (_captureBytes ??= await _simulatedCapture()) as T;
      case 'saveArrivalPhoto':
        _files[args!['key'] as String] = args['bytes'] as Uint8List;
        return null;
      case 'loadArrivalPhoto':
        return _files[args!['key']] as T?;
      case 'deleteArrivalPhoto':
        _files.remove(args!['key']);
        return null;
      case 'hasVoucher':
        return _files.containsKey(args!['key'] as String) as T;
      case 'saveVoucher':
        _files[args!['key'] as String] = args['bytes'] as Uint8List;
        return null;
      case 'openVoucher':
        if (!_files.containsKey(args!['key'] as String)) {
          throw PlatformException(code: 'missing_voucher');
        }
        return null;
      default:
        throw MissingPluginException(
            'Preview mock has no native handler for $method');
    }
  }

  Future<Uint8List> _simulatedCapture() async {
    const width = 720.0;
    const height = 900.0;
    final recorder = ui.PictureRecorder();
    final canvas = Canvas(recorder);
    canvas.drawRect(
      const Rect.fromLTWH(0, 0, width, height),
      Paint()..color = const Color(0xFF142831),
    );
    canvas.drawRect(
      const Rect.fromLTWH(36, 36, width - 72, height - 72),
      Paint()
        ..color = const Color(0xFFBCA47E)
        ..style = PaintingStyle.stroke
        ..strokeWidth = 3,
    );
    final painter = TextPainter(
      text: const TextSpan(
        text: 'Simulated preview capture\nNot a native camera photo',
        style: TextStyle(
          color: Color(0xFFF3EFE6),
          fontSize: 28,
          height: 1.35,
        ),
      ),
      textAlign: TextAlign.center,
      textDirection: TextDirection.ltr,
    )..layout(maxWidth: width - 96);
    painter.paint(
      canvas,
      Offset((width - painter.width) / 2, (height - painter.height) / 2),
    );
    final image = await recorder.endRecording().toImage(
          width.toInt(),
          height.toInt(),
        );
    final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
    image.dispose();
    if (bytes == null) {
      throw StateError('Preview could not encode the simulated capture');
    }
    return bytes.buffer.asUint8List();
  }
}

class _PreviewTripServices extends BreathtakingServices {
  _PreviewTripServices(
    HelmApiClient api,
    http.Client network,
    this.current,
    MethodChannel platform,
  ) : super(api, 'preview-token', client: network, platform: platform);

  final DemoTripBooking Function() current;

  @override
  Future<DemoTripBooking> refreshBooking(String id) async => current();
}

class _PreviewApi {
  Future<http.Response> handle(http.Request request) async {
    final path = request.url.path;
    if (path.contains('/weather/')) {
      return _json({'status': 'forecast', 'low': 24, 'high': 30, 'rain': 70});
    }
    if (path.startsWith('/v1/destinations/')) {
      return _destination(path.substring('/v1/destinations/'.length));
    }
    if (path.endsWith('/chat')) {
      return _json({
        'source': 'ollama',
        'choices': [
          {'name': 'Curated café', 'area': 'asok-nana'},
          {'name': 'Riverside coffee room', 'area': 'charoen-krung'}
        ],
        'note': 'Check hours.',
      }, status: 201);
    }
    if (path.contains('/night-edit/')) {
      return _json({
        'hotel': 'Peranakan Boutique Hotel',
        'choices': [
          {
            'name': 'Mock Old Town Supper',
            'kind': 'dinner',
            'address': '1 Mock Old Town Lane',
            'walkMinutes': 5,
            'startLocal': '18:35',
            'returnLocal': '19:40',
            'lowMinor': 64000,
            'highMinor': 110000
          },
          {
            'name': 'Mock Rooftop',
            'kind': 'nightlife',
            'address': '2 Mock Old Town Lane',
            'walkMinutes': 5,
            'startLocal': '19:50',
            'returnLocal': '20:40',
            'lowMinor': 90000,
            'highMinor': 150000
          },
        ]
      });
    }
    if (path.endsWith('/day-detour')) {
      final body = jsonDecode(request.body) as Map<String, dynamic>;
      if (body['mode'] == 'detour') {
        return _json({
          'status': 'no_fit',
          'reason': 'There is no room without moving an existing stop.',
        }, status: 201);
      }
      return _json({
        'status': 'ready',
        'proposal': {
          'venueId': 'mock-krabi-cafe',
          'name': 'Mock indoor Krabi café',
          'fixedId': 'paid-pickup',
          'fixedLabel': 'Emerald Pool tour',
          'fixedAt': '2027-03-20T03:00:00.000Z',
          'anchorName': 'Krabi Seabass Hotel lobby',
          'walkMinutes': 7,
          'bufferMinutes': 15,
          'startLocal': '09:02',
          'endLocal': '09:27',
          'leaveBy': '09:38',
          'removed': ['Riverside walk'],
          'lowMinor': 18000,
          'highMinor': 26000,
        }
      }, status: 201);
    }
    if (path.endsWith('/document')) {
      return _json({
        'url': 'https://trip-mode-preview.invalid/voucher.pdf',
        'expiresInSeconds': 300,
        'fileName': 'Mock voucher.pdf',
        'contentType': 'application/pdf',
      });
    }
    if (path == '/voucher.pdf') {
      return http.Response('%PDF-1.4 mock', 200);
    }
    return _json({'title': 'Preview mock has no handler for $path'},
        status: 404);
  }

  http.Response _destination(String slug) {
    const cities = {
      'bangkok': ('Bangkok', 'بانكوك'),
      'krabi': ('Krabi', 'كرابي'),
      'phuket': ('Phuket', 'بوكيت'),
    };
    final city = cities[slug];
    if (city == null) {
      return _json({'title': 'Preview mock has no destination for $slug'},
          status: 404);
    }
    return _json({
      'id': 'preview-$slug',
      'slug': slug,
      'nameEn': city.$1,
      'nameAr': city.$2,
      'countryCode': 'TH',
      'status': 'published',
      // Cover-present uses a preview-only URL. No local Bangkok destination
      // photograph is bundled, so the hero keeps the midnight fallback if the
      // image host cannot be resolved.
      if (slug == 'bangkok')
        'cover': {
          'url': 'https://trip-mode-preview.invalid/media/cover-present',
          'altTextEn': 'Preview cover fixture',
        },
    });
  }

  http.Response _json(Map<String, dynamic> body, {int status = 200}) =>
      http.Response(jsonEncode(body), status,
          headers: {'content-type': 'application/json'});
}

DemoBookingService _service(
  String id,
  String kind,
  Map<String, dynamic> details, {
  bool voucher = false,
}) =>
    DemoBookingService(
      id: id,
      kind: kind,
      status: 'confirmed',
      details: details,
      activitySlug: null,
      attentionNote: null,
      confirmedAt: null,
      document: DemoBookingServiceDocument(
        available: voucher,
        fileName: voucher ? 'Mock voucher.pdf' : null,
        contentType: voucher ? 'application/pdf' : null,
      ),
    );

/// Confirmed `expansionDemo` booking assembled from existing test fixtures.
DemoTripBooking confirmedTripModeBooking() => DemoTripBooking(
      id: 'test-booking',
      draftId: 'draft',
      title: 'Bangkok–Krabi–Phuket',
      status: 'confirmed',
      bookingKind: 'thailand_combo',
      paymentStatus: 'paid_in_full',
      mockPayment: true,
      quote: const TripDraftQuote(
        id: 'quote',
        draftId: 'draft',
        currency: 'EGP',
        source: 'mock',
        rateVersion: 'test',
        travelerCount: 2,
        nights: 9,
        flightTotalEgp: 0,
        lodgingTotalEgp: 0,
        activitiesTotalEgp: 0,
        transferTotalEgp: 0,
        totalEgp: 110000,
        createdAt: '',
        expiresAt: '',
      ),
      createdAt: '',
      constraints: {
        'expansionDemo': true,
        'itinerary': {
          'answers': {'adults': 2},
          'tripMode': {
            'days': [
              {
                'date': '2027-03-17',
                'city': 'bangkok',
                'stops': [
                  {
                    'label': 'Golden Mount',
                    'role': 'experience',
                    'startLocal': '10:00',
                    'endLocal': '11:00',
                    'gateAdmissionMinor': 20000
                  },
                  {
                    'label': 'Lunch near the hotel',
                    'role': 'meal',
                    'startLocal': '13:00',
                    'endLocal': '14:00'
                  },
                  {
                    'label': 'Rajadamnern Muay Thai',
                    'role': 'experience',
                    'prepaid': true,
                    'startLocal': '18:00',
                    'endLocal': '21:30'
                  },
                ]
              },
              {
                'date': '2027-03-20',
                'city': 'krabi',
                'stops': [
                  {
                    'label': 'Riverside walk',
                    'role': 'experience',
                    'startLocal': '09:00',
                    'endLocal': '09:30'
                  },
                  {
                    'label': 'Emerald Pool tour',
                    'role': 'experience',
                    'prepaid': true,
                    'startLocal': '10:00',
                    'endLocal': '15:00'
                  },
                ]
              },
              {'date': '2027-03-22', 'city': 'phuket', 'stops': []},
              {
                'date': '2027-03-23',
                'city': 'phuket',
                'stops': [
                  {
                    'label': 'Hong Island tour',
                    'role': 'experience',
                    'prepaid': true,
                    'startLocal': '09:00',
                    'endLocal': '17:00'
                  },
                ]
              },
            ]
          }
        },
      },
      services: [
        _service(
            'activity',
            'activity',
            {
              'activityName': 'Rajadamnern Muay Thai',
              'time': '2027-03-17T18:00:00+07:00',
              'meetingPoint': 'Stadium gate',
              'provider': 'Mock fight desk',
            },
            voucher: true),
        _service('paid-pickup', 'activity', {
          'activityName': 'Emerald Pool tour',
          'time': '2027-03-20T10:00:00+07:00',
          'meetingPoint': 'Krabi Seabass Hotel lobby',
        }),
        _service('hong-island', 'activity', {
          'activityName': 'Hong Island tour',
          'time': '2027-03-23T09:00:00+07:00',
          'meetingPoint': 'Hotel lobby',
          'provider': 'Mock tour desk',
        }),
        _service('old', 'stay', {
          'property': 'Krabi Seabass Hotel',
          'checkInAt': '2027-03-19T14:00:00+07:00',
          'checkOutAt': '2027-03-22T09:00:00+07:00',
          'address': '273 Utarakit Road, Krabi',
          'localAddress': '273 ถนนอุตรกิจ กระบี่',
        }),
        _service(
          'ferry',
          'transfers',
          {
            'pickup': 'Krabi Seabass side entrance',
            'pickupAt': '2027-03-22T10:15:00+07:00',
            'pickupAddress': '273 Utarakit Road, Krabi',
            'pickupLocalAddress': '273 ถนนอุตรกิจ กระบี่',
            'dropoff': 'Peranakan Boutique Hotel',
            'driverName': 'Mock driver',
            'driverPhone': '+66812345678',
            'vehicleDetails': 'White van',
            'licensePlate': 'MOCK 1234',
          },
          voucher: true,
        ),
        _service('new', 'stay', {
          'property': 'Peranakan Boutique Hotel',
          'checkInAt': '2027-03-22T14:00:00+07:00',
          'checkOutAt': '2027-03-25T11:00:00+07:00',
          'address': '89/1 Phuket Road, Phuket',
          'localAddress': '89/1 ถนนภูเก็ต ภูเก็ต',
        }),
      ],
    );
