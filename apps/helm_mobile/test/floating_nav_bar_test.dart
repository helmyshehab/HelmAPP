import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/auth/fake_traveler_auth.dart';
import 'package:helm_mobile/main.dart';
import 'package:helm_mobile/tabs/discover_tab.dart';
import 'package:helm_mobile/theme/helm_floating_nav_bar.dart';
import 'package:helm_mobile/theme/helm_theme.dart';
import 'package:helm_mobile/theme/helm_tokens.dart' show HelmRadius;
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

HelmApiClient _emptyClient() {
  final mock = MockClient((request) async {
    return http.Response(
      jsonEncode({'items': [], 'total': 0, 'limit': 20, 'offset': 0}),
      200,
      headers: {'content-type': 'application/json; charset=utf-8'},
    );
  });
  return HelmApiClient(baseUrl: 'https://api.test', httpClient: mock);
}

Future<void> _pumpShell(
  WidgetTester tester, {
  required Size viewport,
  TextDirection textDirection = TextDirection.ltr,
  double textScale = 1,
  EdgeInsets safePadding = EdgeInsets.zero,
}) async {
  tester.view.devicePixelRatio = 1;
  tester.view.physicalSize = viewport;
  addTearDown(tester.view.reset);

  final auth = FakeTravelerAuth();
  addTearDown(auth.dispose);

  await tester.pumpWidget(
    MediaQuery(
      data: MediaQueryData(
        size: viewport,
        padding: safePadding,
        textScaler: TextScaler.linear(textScale),
      ),
      child: MaterialApp(
        theme: HelmTheme.light(),
        builder: (context, child) => Directionality(
          textDirection: textDirection,
          child: child!,
        ),
        home: HelmShell(auth: auth, apiClient: _emptyClient()),
      ),
    ),
  );
  await tester.pumpAndSettle();
}

void main() {
  test('floating nav metrics match Phase 2A tokens', () {
    expect(HelmFloatingNav.height, 72);
    expect(HelmFloatingNav.maxWidth, 560);
    expect(HelmFloatingNav.sideMargin, 16);
    expect(HelmFloatingNav.bottomMargin, 10);
    expect(HelmRadius.navBar, 26);
    expect(HelmFloatingNav.heightFor(TextScaler.noScaling), 72);
    expect(HelmFloatingNav.heightFor(const TextScaler.linear(1.5)), 108);
  });

  for (final width in [320.0, 390.0, 1024.0, 1440.0]) {
    testWidgets('floating bar reserves space and centers at ${width.toInt()}',
        (tester) async {
      const height = 844.0;
      const safeBottom = 34.0;
      await _pumpShell(
        tester,
        viewport: Size(width, height),
        safePadding: const EdgeInsets.only(bottom: safeBottom),
      );

      expect(find.byType(NavigationBar), findsOneWidget);
      expect(find.byKey(HelmFloatingNavBar.surfaceKey), findsOneWidget);

      final surface = tester.getRect(find.byKey(HelmFloatingNavBar.surfaceKey));
      final nav = tester.getRect(find.byType(NavigationBar));
      final scaffold = tester.getRect(find.byType(Scaffold));

      expect(surface.left, greaterThanOrEqualTo(HelmFloatingNav.sideMargin - 0.5));
      expect(
        surface.right,
        lessThanOrEqualTo(width - HelmFloatingNav.sideMargin + 0.5),
      );
      expect(surface.width, lessThanOrEqualTo(HelmFloatingNav.maxWidth + 0.5));
      if (width > HelmFloatingNav.maxWidth + 2 * HelmFloatingNav.sideMargin) {
        expect(surface.width, closeTo(HelmFloatingNav.maxWidth, 0.5));
        expect(
          (surface.left + surface.right) / 2,
          closeTo(width / 2, 1),
        );
      }

      expect(nav.height, closeTo(HelmFloatingNav.height, 0.5));
      expect(
        scaffold.bottom - surface.bottom,
        closeTo(safeBottom + HelmFloatingNav.bottomMargin, 1),
      );

      // Shrink-wrapped chrome: only bar + padding/safe area — not the viewport.
      final chrome = tester.getRect(find.byType(HelmFloatingNavBar));
      final expectedChromeHeight = HelmFloatingNav.topGap +
          HelmFloatingNav.height +
          safeBottom +
          HelmFloatingNav.bottomMargin;
      expect(chrome.bottom, closeTo(height, 0.5));
      expect(chrome.height, closeTo(expectedChromeHeight, 1));
      expect(surface.top, greaterThanOrEqualTo(chrome.top));

      // Body keeps real page content onstage beside the floating bar.
      expect(find.byType(DiscoverTab), findsOneWidget);
      expect(find.byKey(const Key('explore-heading')), findsOneWidget);
      expect(find.byKey(const Key('discover-empty')), findsOneWidget);
      final heading = tester.getRect(find.byKey(const Key('explore-heading')));
      expect(heading.height, greaterThan(0));
      expect(heading.bottom, lessThanOrEqualTo(surface.top + 0.5));
    });
  }

  testWidgets('floating bar does not consume the Scaffold body height',
      (tester) async {
    const viewport = Size(390, 844);
    await _pumpShell(tester, viewport: viewport);

    final scaffold = tester.getRect(find.byType(Scaffold));
    final chrome = tester.getRect(find.byType(HelmFloatingNavBar));
    final appBar = tester.getRect(find.byType(AppBar));
    final bodyHeight = chrome.top - appBar.bottom;

    expect(chrome.height, lessThan(160));
    expect(bodyHeight, greaterThan(viewport.height * 0.5));
    expect(find.byKey(const Key('discover-search-field')), findsOneWidget);
    expect(scaffold.height, closeTo(viewport.height, 0.5));
  });


  testWidgets('RTL keeps five equal destinations and floating chrome',
      (tester) async {
    await _pumpShell(
      tester,
      viewport: const Size(390, 844),
      textDirection: TextDirection.rtl,
      safePadding: const EdgeInsets.only(bottom: 20),
    );

    expect(find.text('Explore'), findsWidgets);
    expect(find.text('Build'), findsOneWidget);
    expect(find.text('Packages'), findsOneWidget);
    expect(find.text('Trips'), findsOneWidget);
    expect(find.text('Profile'), findsOneWidget);

    final surface = tester.getRect(find.byKey(HelmFloatingNavBar.surfaceKey));
    expect(surface.width, lessThanOrEqualTo(390 - 2 * HelmFloatingNav.sideMargin + 0.5));
    expect(
      tester.widget<NavigationBar>(find.byType(NavigationBar)).selectedIndex,
      0,
    );
  });

  testWidgets('large text grows bar height without shrinking targets',
      (tester) async {
    await _pumpShell(
      tester,
      viewport: const Size(390, 844),
      textScale: 1.5,
    );

    final nav = tester.widget<NavigationBar>(find.byType(NavigationBar));
    expect(nav.height, closeTo(108, 0.5));
    expect(
      tester.getSize(find.byKey(HelmFloatingNavBar.surfaceKey)).height,
      closeTo(108, 0.5),
    );
    expect(HelmTheme.minTapTarget.height, 48);
  });
}
