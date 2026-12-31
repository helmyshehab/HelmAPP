import 'package:flutter/material.dart';
import 'package:helm_api_client/helm_api_client.dart';

import '../../auth/traveler_session.dart';
import '../../theme/helm_tokens.dart';
import 'phuket_planner_request.dart';
import 'planner_strings.dart';

/// Phuket planner checkout: mock deposit/full payment after offer acceptance.
class PhuketCheckoutScreen extends StatefulWidget {
  const PhuketCheckoutScreen({
    super.key,
    required this.apiClient,
    required this.auth,
    required this.offer,
    this.onViewBookingInTrips,
  });

  final HelmApiClient apiClient;
  final TravelerAuth auth;
  final Map<String, dynamic> offer;
  final ValueChanged<String>? onViewBookingInTrips;

  @override
  State<PhuketCheckoutScreen> createState() => _PhuketCheckoutScreenState();
}

class _PhuketCheckoutScreenState extends State<PhuketCheckoutScreen> {
  bool _paying = false;
  String? _error;
  Map<String, dynamic>? _result;
  String? _payClientRequestKey;

  Map<String, dynamic> get _payment =>
      Map<String, dynamic>.from(widget.offer['payment'] as Map? ?? {});

  String _money(String currency, int minor) =>
      '$currency ${(minor / 100).toStringAsFixed(2)}';

  Future<void> _pay() async {
    if (_paying || _result != null) return;
    final session = widget.auth.session;
    if (session == null) return;
    setState(() {
      _paying = true;
      _error = null;
    });
    try {
      _payClientRequestKey ??= checkoutPayClientRequestKey(widget.offer);
      final paid = await widget.apiClient.payPhuketCheckoutOffer(
        accessToken: session.accessToken,
        offerToken: widget.offer['offerToken'] as String,
        offerFingerprint: widget.offer['offerFingerprint'] as String,
        clientRequestKey: _payClientRequestKey!,
      );
      if (!mounted) return;
      final attempt = paid['paymentAttempt'] as Map?;
      if (attempt?['status'] == 'failed') {
        setState(() {
          _paying = false;
          _error = PlannerStrings.bilingual(
            'Mock payment failed. Your amount due is unchanged — try again.',
            'فشل الدفع التجريبي. المبلغ المستحق لم يتغيّر — حاول مرة أخرى.',
          );
        });
        return;
      }
      setState(() {
        _paying = false;
        _result = paid;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _paying = false;
        _error = PlannerStrings.bilingual(
          'Could not complete payment. Review the offer and try again.',
          'تعذّر إكمال الدفع. راجع العرض وحاول مرة أخرى.',
        );
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final payment = _payment;
    final dueNow = payment['dueNowMinor'] as int? ?? 0;
    final total = payment['totalMinor'] as int? ?? 0;
    final previousTotal = widget.offer['previousTotalMinor'] as int?;
    final balance = payment['balanceMinor'] as int? ?? 0;
    final mode = payment['mode'] as String? ?? 'deposit';
    final currency = payment['currency'] as String? ?? 'EGP';
    final balanceDueDate = payment['balanceDueDate'] as String?;
    final tripStartDate = widget.offer['tripStartDate'] as String?;
    final synthetic = payment['syntheticPricing'] == true;
    final paid = _result != null;
    final theme = Theme.of(context);

    return Scaffold(
      appBar: AppBar(
        title: Text(PlannerStrings.bilingual('Checkout', 'الدفع')),
      ),
      body: ListView(
        padding: const EdgeInsets.all(HelmSpacing.screen),
        children: [
          if (widget.offer['requiresAcceptance'] == true)
            Text(
              PlannerStrings.bilingual(
                'Prices were refreshed. Paying accepts this exact offer.',
                'تم تحديث الأسعار. الدفع يعني قبول هذا العرض كما هو.',
              ),
              key: const Key('phuket-checkout-accept-required'),
            ),
          if (previousTotal != null && widget.offer['requiresAcceptance'] == true)
            Text(PlannerStrings.bilingual(
              'Previous total ${_money(currency, previousTotal)}. Updated total ${_money(currency, total)}.',
              'الإجمالي السابق ${_money(currency, previousTotal)}. الإجمالي المحدّث ${_money(currency, total)}.',
            )),
          const SizedBox(height: HelmSpacing.sm),
          if (tripStartDate != null)
            Text(PlannerStrings.bilingual(
              'Selected trip starts on $tripStartDate',
              'تبدأ الرحلة المختارة في $tripStartDate',
            )),
          Text(
            mode == 'full'
                ? PlannerStrings.bilingual(
                    'Pay in full now (on or after the one-month deadline).',
                    'ادفع المبلغ كاملاً الآن (في أو بعد مهلة الشهر).',
                  )
                : PlannerStrings.bilingual(
                    'Pay 50% deposit now. Remaining balance is due later.',
                    'ادفع 50٪ عربون الآن. الباقي يُستحق لاحقاً.',
                  ),
            key: const Key('phuket-checkout-mode'),
          ),
          const SizedBox(height: HelmSpacing.md),
          Text(
            PlannerStrings.bilingual('Trip total', 'إجمالي الرحلة'),
            style: theme.textTheme.labelLarge,
          ),
          Text(
            _money(currency, total),
            key: const Key('phuket-checkout-total'),
            style: theme.textTheme.titleMedium,
          ),
          const SizedBox(height: HelmSpacing.sm),
          Text(
            PlannerStrings.bilingual('Amount due now', 'المبلغ المستحق الآن'),
            style: theme.textTheme.labelLarge,
          ),
          Text(
            _money(currency, dueNow),
            key: const Key('phuket-checkout-due-now'),
            style: theme.textTheme.titleMedium,
          ),
          const SizedBox(height: HelmSpacing.sm),
          Text(
            PlannerStrings.bilingual('Remaining balance', 'الرصيد المتبقي'),
            style: theme.textTheme.labelLarge,
          ),
          Text(
            balance > 0 && balanceDueDate != null
                ? '${_money(currency, balance)} due by $balanceDueDate'
                : balance > 0
                    ? _money(currency, balance)
                    : PlannerStrings.bilingual('None — pay in full now', 'لا شيء — ادفع بالكامل الآن'),
            key: const Key('phuket-checkout-balance'),
            style: theme.textTheme.titleMedium,
          ),
          Text(
            balance > 0 && balanceDueDate != null
                ? PlannerStrings.bilingual(
                    'Balance due date: $balanceDueDate',
                    'تاريخ استحقاق الباقي: $balanceDueDate',
                  )
                : PlannerStrings.bilingual(
                    'No remaining balance after this payment.',
                    'لا يتبقى رصيد بعد هذا الدفع.',
                  ),
            key: const Key('phuket-checkout-totals'),
          ),
          if (synthetic)
            Text(
              PlannerStrings.bilingual(
                PlannerStrings.syntheticPricingEn,
                PlannerStrings.syntheticPricingAr,
              ),
              key: const Key('phuket-checkout-synthetic'),
            ),
          Text(
            PlannerStrings.bilingual(
              'Mock payment — no real charge.',
              'دفع تجريبي — بلا خصم حقيقي.',
            ),
          ),
          if (_error != null) ...[
            const SizedBox(height: HelmSpacing.sm),
            Text(_error!, key: const Key('phuket-checkout-error')),
          ],
          if (paid) ...[
            const SizedBox(height: HelmSpacing.md),
            Text(
              (_result!['paymentStatus'] == 'paid_in_full')
                  ? PlannerStrings.bilingual(
                      'Paid in full. Operations will confirm your services.',
                      'تم الدفع بالكامل. ستؤكد العمليات خدماتك.',
                    )
                  : PlannerStrings.bilingual(
                      'Deposit received — Operations is confirming your services.',
                      'تم استلام العربون — العمليات تؤكد خدماتك.',
                    ),
              key: const Key('phuket-checkout-success'),
            ),
            if (widget.onViewBookingInTrips != null)
              FilledButton(
                key: const Key('phuket-checkout-view-trips'),
                onPressed: () => widget.onViewBookingInTrips!(
                  _result!['bookingId'] as String,
                ),
                child: Text(PlannerStrings.bilingual(
                  'View in Trips',
                  'عرض في الرحلات',
                )),
              ),
          ] else
            FilledButton(
              key: const Key('phuket-checkout-pay'),
              onPressed: _paying ? null : _pay,
              child: Text(
                _paying
                    ? PlannerStrings.bilingual('Paying…', 'جارٍ الدفع…')
                    : PlannerStrings.bilingual(
                        'Simulate payment',
                        'محاكاة الدفع',
                      ),
              ),
            ),
        ],
      ),
    );
  }
}
