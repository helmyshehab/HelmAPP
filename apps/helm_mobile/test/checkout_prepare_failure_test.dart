import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:helm_mobile/build/trip_gen/checkout_prepare_failure.dart';

Exception _prepareError(int status, String detail) => Exception(
      'preparePhuketCheckoutOffer failed: $status ${jsonEncode({
            'type': 'https://helm.app/errors/conflict',
            'title': 'Conflict',
            'status': status,
            'detail': detail,
            'code': 'CONFLICT',
          })}',
    );

void main() {
  test('past trip start asks for new dates, not a price refresh', () {
    final failure = checkoutPrepareFailureFor(_prepareError(
      409,
      'The selected trip start has passed. Choose new dates before checkout',
    ));
    expect(failure.kind, CheckoutPrepareFailureKind.startDatePassed);
    expect(failure.messageEn, contains('start date has passed'));
    expect(failure.messageEn.toLowerCase(), isNot(contains('accept')));
  });

  test('expired live prices use the refresh action', () {
    final failure = checkoutPrepareFailureFor(_prepareError(
      409,
      'Live prices expired. Prepare a new checkout offer',
    ));
    expect(failure.kind, CheckoutPrepareFailureKind.pricesExpired);
    expect(failure.messageEn, contains('Refresh prices'));
    expect(failure.messageEn.toLowerCase(), isNot(contains('accept')));
  });

  test('only real price changes ask the traveler to accept', () {
    for (final detail in [
      'Inventory or pricing changed; accept the refreshed offer before payment',
      'Supplier prices changed; review and accept the updated total before payment',
    ]) {
      final failure = checkoutPrepareFailureFor(_prepareError(409, detail));
      expect(failure.kind, CheckoutPrepareFailureKind.priceChanged, reason: detail);
      expect(failure.messageEn, contains('accept'));
    }
  });

  test('plan version conflicts reload instead of claiming a price change', () {
    final failure = checkoutPrepareFailureFor(_prepareError(
      409,
      'Plan version changed; accept the refreshed offer before payment',
    ));
    expect(failure.kind, CheckoutPrepareFailureKind.planChanged);
    expect(failure.messageEn.toLowerCase(), isNot(contains('price')));
  });

  test('incomplete quotes and budget misses explain the next step', () {
    expect(
      checkoutPrepareFailureFor(_prepareError(
        409,
        'Trip estimate is incomplete; resolve missing costs before checkout',
      )).kind,
      CheckoutPrepareFailureKind.incompleteQuote,
    );
    expect(
      checkoutPrepareFailureFor(_prepareError(
        409,
        'The sample trip exceeds the saved budget or accepted hotel upgrade limit',
      )).kind,
      CheckoutPrepareFailureKind.overBudget,
    );
  });

  test('non-409 and unparseable failures stay generic', () {
    expect(
      checkoutPrepareFailureFor(_prepareError(500, 'boom')).kind,
      CheckoutPrepareFailureKind.unavailable,
    );
    expect(
      checkoutPrepareFailureFor(
        Exception('preparePhuketCheckoutOffer failed: 409 not-json'),
      ).kind,
      CheckoutPrepareFailureKind.unavailable,
    );
    expect(
      checkoutPrepareFailureFor(StateError('offline')).kind,
      CheckoutPrepareFailureKind.unavailable,
    );
  });

  test('unknown 409 reasons never echo backend wording', () {
    final failure = checkoutPrepareFailureFor(_prepareError(
      409,
      'Supplier HTL-1 mapping 9a9c7195 rejected',
    ));
    expect(failure.kind, CheckoutPrepareFailureKind.unavailable);
    expect(failure.messageEn, isNot(contains('HTL-1')));
  });
}
