import { AppException } from '../../../common/errors/app.exception';
import {
  applyGrossMargin,
  applyTax,
  convertCurrency,
  divideMinor,
  eachLocalNight,
  minorUnitsForCurrency,
  normalizeDecimal,
  toMinorUnits,
  yearMonthOf,
} from './estimate-money';
import {
  ESTIMATE_CALCULATION_VERSION,
  type AccommodationUnitView,
  type CommercialSettingsView,
  type EstimateAvailability,
  type EstimateCompleteness,
  type EstimateInput,
  type EstimateLimitation,
  type EstimateLineItem,
  type EstimateResult,
  type FxReferenceView,
  type MonthlyProfileView,
  type OfferRateView,
  type OfferView,
  type RateAmountKind,
  type TaxInclusion,
} from './estimate-types';

export type CalculatorInventory = {
  unit: AccommodationUnitView;
  stayProfilesByMonth: Map<string, MonthlyProfileView | null>;
  stayOfferRates?: {
    offer: OfferView;
    baseByNight: Map<string, OfferRateView | null>;
    cleaning: OfferRateView | null;
    mandatoryFees: OfferRateView[];
    transport: OfferRateView | null;
  };
  experiences: Array<{
    selection: { experienceId: string; offerId: string };
    offer: OfferView;
    adultRate: OfferRateView | null;
    childRate: OfferRateView | null;
    groupRate: OfferRateView | null;
    transportRate: OfferRateView | null;
    mandatoryFees: OfferRateView[];
  }>;
};

function utcToday(): string {
  return new Date().toISOString().slice(0, 10);
}

function isRateExpired(rate: OfferRateView | MonthlyProfileView, asOf: string): boolean {
  if (rate.verificationStatus === 'stale' || rate.verificationStatus === 'rejected') {
    return true;
  }
  if ('effectiveUntil' in rate && rate.effectiveUntil && rate.effectiveUntil <= asOf) {
    return true;
  }
  return false;
}

function fxFor(
  sourceCurrency: string,
  displayCurrency: string,
  fxByCurrency: Map<string, FxReferenceView>,
): FxReferenceView | null {
  if (sourceCurrency === displayCurrency) return null;
  return fxByCurrency.get(sourceCurrency) ?? null;
}

function convertMaybe(
  amount: number | string | null,
  sourceCurrency: string,
  displayCurrency: string,
  fxByCurrency: Map<string, FxReferenceView>,
  settings: CommercialSettingsView,
  limitations: EstimateLimitation[],
  field: string,
): { minor: number | null; kindOk: boolean; sourceAmount: string | null } {
  if (amount === null || amount === undefined) {
    return { minor: null, kindOk: false, sourceAmount: null };
  }
  const sourceAmount = normalizeDecimal(amount);
  const sourceMinorUnits = minorUnitsForCurrency(sourceCurrency);
  const displayMinorUnits =
    settings.roundingMinorUnits || minorUnitsForCurrency(displayCurrency);
  const sourceMinor = toMinorUnits(sourceAmount, sourceMinorUnits, settings.roundingMode);
  if (sourceCurrency === displayCurrency) {
    return { minor: Number(sourceMinor), kindOk: true, sourceAmount };
  }
  const fx = fxFor(sourceCurrency, displayCurrency, fxByCurrency);
  if (!fx) {
    limitations.push({
      code: 'missing_fx',
      message: `No approved FX reference from ${sourceCurrency} to ${displayCurrency}`,
      field,
    });
    return { minor: null, kindOk: false, sourceAmount };
  }
  const converted = convertCurrency(
    sourceMinor,
    sourceMinorUnits,
    displayMinorUnits,
    fx.rate,
    settings.roundingMode,
  );
  return { minor: Number(converted), kindOk: true, sourceAmount };
}

const SUPPORTED_STAY_PRICE_UNITS = new Set(['per_night', 'per_stay']);

/**
 * Deterministic group + per-person estimate.
 * Accommodation: per_night charges each local night; per_stay charges once.
 * Cleaning fee and other mandatory offer fees apply once per stay when present on the offer.
 */
export function calculateDeterministicEstimate(args: {
  input: EstimateInput;
  settings: CommercialSettingsView;
  fxByCurrency: Map<string, FxReferenceView>;
  inventory: CalculatorInventory;
  quoteTtlMinutes?: number;
}): EstimateResult {
  const asOfDate = args.input.asOfDate ?? utcToday();
  const displayCurrency = args.input.displayCurrency ?? args.settings.displayCurrency;
  const nights = eachLocalNight(args.input.stay.checkIn, args.input.stay.checkOut);
  const party = args.input.party;
  const unit = args.inventory.unit;

  if (unit.placeId !== args.input.stay.placeId) {
    throw AppException.validation('Selected room/unit does not belong to the selected property');
  }
  if (party.adults < 1) {
    throw AppException.validation('At least one adult is required');
  }
  if (party.adults > unit.maxAdults) {
    throw AppException.validation('Adults exceed unit max_adults');
  }
  if (party.children > unit.maxChildren) {
    throw AppException.validation('Children exceed unit max_children');
  }
  if (party.adults + party.children > unit.maxOccupancy) {
    throw AppException.validation('Party exceeds unit max_occupancy');
  }

  const missing: EstimateLimitation[] = [];
  const limitations: EstimateLimitation[] = [];
  const lineItems: EstimateLineItem[] = [];
  const rateVersions: Record<string, unknown> = {};
  const availabilityItems: EstimateAvailability['items'] = [];

  let groupSubtotal: number | null = 0;
  let taxableExclusiveMinor = 0;
  let incomplete = false;

  const markIncomplete = (lim: EstimateLimitation) => {
    incomplete = true;
    missing.push(lim);
    groupSubtotal = null;
  };

  const pushLine = (line: EstimateLineItem) => {
    lineItems.push(line);
    if (groupSubtotal !== null && line.totalMinor !== null) {
      groupSubtotal += line.totalMinor;
      if (line.taxInclusion === 'exclusive' && line.kind !== 'tax' && line.kind !== 'margin') {
        taxableExclusiveMinor += line.totalMinor;
      }
    } else if (line.totalMinor === null && line.kind !== 'tax' && line.kind !== 'margin') {
      // already marked incomplete by caller when required
    }
  };

  const priceAmount = (opts: {
    key: string;
    kind: EstimateLineItem['kind'];
    label: string;
    qty: number;
    amount: number | string | null;
    amountKind: RateAmountKind;
    sourceCurrency: string;
    taxInclusion: TaxInclusion;
    rateVersionRef: string | null;
    pricingBasis?: Record<string, unknown>;
    notes?: string;
    required?: boolean;
  }) => {
    if (opts.qty <= 0) return;
    if (opts.required !== false && (opts.amountKind === 'unknown' || opts.amount === null)) {
      markIncomplete({
        code: 'unknown_price',
        message: `${opts.label} price is unknown (distinct from free admission)`,
        field: opts.key,
      });
      pushLine({
        key: opts.key,
        kind: opts.kind,
        label: opts.label,
        quantity: opts.qty,
        unitAmountMinor: null,
        totalMinor: null,
        currency: displayCurrency,
        sourceCurrency: opts.sourceCurrency,
        sourceAmount: null,
        amountKind: 'unknown',
        taxInclusion: opts.taxInclusion,
        rateVersionRef: opts.rateVersionRef,
        pricingBasis: opts.pricingBasis,
        notes: opts.notes,
      });
      return;
    }
    const converted = convertMaybe(
      opts.amountKind === 'explicit_free' ? 0 : opts.amount,
      opts.sourceCurrency,
      displayCurrency,
      args.fxByCurrency,
      args.settings,
      limitations,
      opts.key,
    );
    if (opts.amount !== null && opts.amountKind !== 'unknown' && !converted.kindOk) {
      markIncomplete({
        code: 'fx_required',
        message: `Cannot convert ${opts.label} into ${displayCurrency}`,
        field: opts.key,
      });
    }
    const unitMinor = converted.minor;
    const total = unitMinor === null ? null : unitMinor * opts.qty;
    pushLine({
      key: opts.key,
      kind: opts.kind,
      label: opts.label,
      quantity: opts.qty,
      unitAmountMinor: unitMinor,
      totalMinor: total,
      currency: displayCurrency,
      sourceCurrency: opts.sourceCurrency,
      sourceAmount: converted.sourceAmount,
      amountKind: opts.amountKind,
      taxInclusion: opts.taxInclusion,
      rateVersionRef: opts.rateVersionRef,
      pricingBasis: opts.pricingBasis,
      notes:
        opts.notes ??
        (opts.amountKind === 'explicit_free' ? 'Explicit free admission' : undefined),
    });
  };

  // --- Accommodation nights ---
  let cleaningApplied = false;
  let perStayBaseApplied = false;

  for (const night of nights) {
    const ym = yearMonthOf(night);
    const profile = args.inventory.stayProfilesByMonth.get(ym) ?? null;
    const offerNight = args.inventory.stayOfferRates?.baseByNight.get(night) ?? null;

    if (offerNight) {
      rateVersions[`stay.night.${night}`] = {
        type: 'offer_rate_version',
        id: offerNight.id,
        versionNo: offerNight.versionNo,
        amount: offerNight.amount,
        currency: offerNight.currency,
        priceUnit: offerNight.priceUnit,
        amountKind: offerNight.amountKind,
      };
      if (!SUPPORTED_STAY_PRICE_UNITS.has(offerNight.priceUnit)) {
        throw AppException.validation(
          `Unsupported accommodation price unit '${offerNight.priceUnit}' for ${ESTIMATE_CALCULATION_VERSION}; supported: per_night, per_stay`,
        );
      }
      if (isRateExpired(offerNight, asOfDate)) {
        markIncomplete({
          code: 'expired_rate',
          message: `Offer rate for ${night} is expired or stale`,
          field: `stay.night.${night}`,
        });
      } else if (offerNight.priceUnit === 'per_stay') {
        if (!perStayBaseApplied) {
          perStayBaseApplied = true;
          priceAmount({
            key: 'stay.per_stay',
            kind: 'accommodation_night',
            label: `Stay (per-stay rate from ${night})`,
            qty: 1,
            amount: offerNight.amount,
            amountKind: offerNight.amountKind,
            sourceCurrency: offerNight.currency,
            taxInclusion: offerNight.taxInclusion,
            rateVersionRef: offerNight.id,
            pricingBasis: rateVersions[`stay.night.${night}`] as Record<string, unknown>,
            notes: 'Charged once per stay',
          });
        }
      } else {
        priceAmount({
          key: `stay.night.${night}`,
          kind: 'accommodation_night',
          label: `Stay night ${night}`,
          qty: 1,
          amount: offerNight.amount,
          amountKind: offerNight.amountKind,
          sourceCurrency: offerNight.currency,
          taxInclusion: offerNight.taxInclusion,
          rateVersionRef: offerNight.id,
          pricingBasis: rateVersions[`stay.night.${night}`] as Record<string, unknown>,
        });
      }
    } else if (profile) {
      if (!SUPPORTED_STAY_PRICE_UNITS.has(profile.priceUnit)) {
        throw AppException.validation(
          `Unsupported monthly profile price unit '${profile.priceUnit}' for ${ESTIMATE_CALCULATION_VERSION}; supported: per_night, per_stay`,
        );
      }
      if (profile.priceUnit === 'per_stay') {
        throw AppException.validation(
          `Unsupported monthly profile price unit 'per_stay' for ${ESTIMATE_CALCULATION_VERSION}; sampled profiles must be per_night`,
        );
      }
      rateVersions[`stay.month.${ym}`] = {
        type: 'monthly_accommodation_profile',
        id: profile.id,
        versionNo: profile.versionNo,
        profileKind: profile.profileKind,
        amountMean: profile.amountMean,
        amountMin: profile.amountMin,
        amountMax: profile.amountMax,
        currency: profile.currency,
        priceUnit: profile.priceUnit,
        observationFingerprint: (profile as { observationFingerprint?: string })
          .observationFingerprint,
      };
      if (isRateExpired(profile, asOfDate)) {
        markIncomplete({
          code: 'expired_rate',
          message: `Monthly profile for ${ym} is expired or stale`,
          field: `stay.month.${ym}`,
        });
      } else if (profile.amountMean === null) {
        markIncomplete({
          code: 'unknown_price',
          message: `Monthly profile for ${ym} has no mean amount`,
          field: `stay.month.${ym}`,
        });
      } else {
        priceAmount({
          key: `stay.night.${night}`,
          kind: 'accommodation_night',
          label: `Stay night ${night} (${ym} ${profile.profileKind})`,
          qty: 1,
          amount: profile.amountMean,
          amountKind: profile.profileKind,
          sourceCurrency: profile.currency,
          taxInclusion: profile.taxInclusion,
          rateVersionRef: profile.id,
          pricingBasis: rateVersions[`stay.month.${ym}`] as Record<string, unknown>,
        });
      }
      if (!cleaningApplied && profile.mandatoryCleaningFee != null) {
        cleaningApplied = true;
        rateVersions['stay.cleaning_fee'] = {
          type: 'monthly_accommodation_profile',
          id: profile.id,
          amount: profile.mandatoryCleaningFee,
          currency: profile.cleaningFeeCurrency ?? profile.currency,
        };
        priceAmount({
          key: 'stay.cleaning_fee',
          kind: 'cleaning_fee',
          label: 'Mandatory cleaning fee (once per stay)',
          qty: 1,
          amount: profile.mandatoryCleaningFee,
          amountKind: profile.profileKind,
          sourceCurrency: profile.cleaningFeeCurrency ?? profile.currency,
          taxInclusion: profile.taxInclusion,
          rateVersionRef: profile.id,
          notes: 'Applied once per stay',
        });
      }
    } else {
      markIncomplete({
        code: 'missing_month_rate',
        message: `No monthly profile or offer rate for local night ${night} (${ym})`,
        field: `stay.night.${night}`,
      });
      limitations.push({
        code: 'unknown_month',
        message: `Month ${ym} left unknown — missing months stay unknown`,
        field: `stay.month.${ym}`,
      });
      pushLine({
        key: `stay.night.${night}`,
        kind: 'accommodation_night',
        label: `Stay night ${night}`,
        quantity: 1,
        unitAmountMinor: null,
        totalMinor: null,
        currency: displayCurrency,
        sourceCurrency: args.input.stay.currency,
        sourceAmount: null,
        amountKind: 'unknown',
        taxInclusion: 'unknown',
        rateVersionRef: null,
      });
    }
  }

  if (args.inventory.stayOfferRates?.cleaning && !cleaningApplied) {
    cleaningApplied = true;
    const c = args.inventory.stayOfferRates.cleaning;
    rateVersions['stay.cleaning_fee'] = {
      type: 'offer_rate_version',
      id: c.id,
      versionNo: c.versionNo,
      amount: c.amount,
      currency: c.currency,
    };
    if (isRateExpired(c, asOfDate)) {
      markIncomplete({
        code: 'expired_rate',
        message: 'Cleaning fee rate is expired or stale',
        field: 'stay.cleaning_fee',
      });
    } else {
      priceAmount({
        key: 'stay.cleaning_fee',
        kind: 'cleaning_fee',
        label: 'Mandatory cleaning fee (once per stay)',
        qty: 1,
        amount: c.amount,
        amountKind: c.amountKind,
        sourceCurrency: c.currency,
        taxInclusion: c.taxInclusion,
        rateVersionRef: c.id,
        notes: 'Applied once per stay',
      });
    }
  }

  for (const fee of args.inventory.stayOfferRates?.mandatoryFees ?? []) {
    const key = `stay.mandatory_fee.${fee.id}`;
    rateVersions[key] = {
      type: 'offer_rate_version',
      id: fee.id,
      versionNo: fee.versionNo,
      amount: fee.amount,
      currency: fee.currency,
    };
    if (isRateExpired(fee, asOfDate)) {
      markIncomplete({
        code: 'expired_rate',
        message: 'Mandatory fee rate is expired or stale',
        field: key,
      });
    } else {
      priceAmount({
        key,
        kind: 'cleaning_fee',
        label: 'Mandatory fee (once per stay)',
        qty: 1,
        amount: fee.amount,
        amountKind: fee.amountKind,
        sourceCurrency: fee.currency,
        taxInclusion: fee.taxInclusion,
        rateVersionRef: fee.id,
      });
    }
  }

  if (args.inventory.stayOfferRates?.transport) {
    const t = args.inventory.stayOfferRates.transport;
    rateVersions['stay.transport'] = {
      type: 'offer_rate_version',
      id: t.id,
      versionNo: t.versionNo,
      amount: t.amount,
      currency: t.currency,
    };
    if (isRateExpired(t, asOfDate)) {
      markIncomplete({
        code: 'expired_rate',
        message: 'Stay transport rate is expired or stale',
        field: 'stay.transport',
      });
    } else {
      priceAmount({
        key: 'stay.transport',
        kind: 'transport',
        label: 'Mandatory stay transport',
        qty: 1,
        amount: t.amount,
        amountKind: t.amountKind,
        sourceCurrency: t.currency,
        taxInclusion: t.taxInclusion,
        rateVersionRef: t.id,
      });
    }
  }

  availabilityItems.push({
    key: 'stay',
    status: args.inventory.stayOfferRates?.offer.availabilityStatus ?? 'unknown',
    supplierConfirmationRequired:
      (args.inventory.stayOfferRates?.offer.availabilityStatus ?? 'unknown') !== 'available',
  });

  // --- Experiences ---
  for (const exp of args.inventory.experiences) {
    const key = `experience.${exp.selection.experienceId}`;
    if (exp.offer.experienceId !== exp.selection.experienceId) {
      throw AppException.validation('Selected offer does not belong to the selected experience');
    }
    if (exp.offer.availabilityStatus === 'unavailable') {
      throw AppException.validation(
        `Offer ${exp.offer.code} is confirmed unavailable and is excluded`,
      );
    }

    availabilityItems.push({
      key,
      status: exp.offer.availabilityStatus,
      supplierConfirmationRequired: exp.offer.availabilityStatus !== 'available',
      notes:
        exp.offer.availabilityStatus === 'unknown'
          ? 'Supplier confirmation required'
          : undefined,
    });

    if (exp.groupRate) {
      if (isRateExpired(exp.groupRate, asOfDate)) {
        markIncomplete({
          code: 'expired_rate',
          message: `${exp.offer.nameEn} group rate is expired or stale`,
          field: `${key}.group`,
        });
      } else {
        priceAmount({
          key: `${key}.group`,
          kind: 'experience',
          label: `${exp.offer.nameEn} (group)`,
          qty: 1,
          amount: exp.groupRate.amount,
          amountKind: exp.groupRate.amountKind,
          sourceCurrency: exp.groupRate.currency,
          taxInclusion: exp.groupRate.taxInclusion,
          rateVersionRef: exp.groupRate.id,
        });
      }
    } else {
      if (exp.adultRate && isRateExpired(exp.adultRate, asOfDate)) {
        markIncomplete({
          code: 'expired_rate',
          message: `${exp.offer.nameEn} adult rate is expired or stale`,
          field: `${key}.adult`,
        });
      } else {
        priceAmount({
          key: `${key}.adult`,
          kind: 'experience',
          label: `${exp.offer.nameEn} (adult)`,
          qty: party.adults,
          amount: exp.adultRate?.amount ?? null,
          amountKind: exp.adultRate?.amountKind ?? 'unknown',
          sourceCurrency: exp.adultRate?.currency ?? displayCurrency,
          taxInclusion: exp.adultRate?.taxInclusion ?? 'unknown',
          rateVersionRef: exp.adultRate?.id ?? null,
          required: true,
        });
      }
      if (party.children > 0) {
        if (exp.childRate && isRateExpired(exp.childRate, asOfDate)) {
          markIncomplete({
            code: 'expired_rate',
            message: `${exp.offer.nameEn} child rate is expired or stale`,
            field: `${key}.child`,
          });
        } else {
          priceAmount({
            key: `${key}.child`,
            kind: 'experience',
            label: `${exp.offer.nameEn} (child)`,
            qty: party.children,
            amount: exp.childRate?.amount ?? null,
            amountKind: exp.childRate?.amountKind ?? 'unknown',
            sourceCurrency: exp.childRate?.currency ?? displayCurrency,
            taxInclusion: exp.childRate?.taxInclusion ?? 'unknown',
            rateVersionRef: exp.childRate?.id ?? null,
            required: true,
          });
        }
      }
    }

    // Mandatory transport / fees always applied when present on the offer.
    if (exp.transportRate) {
      if (isRateExpired(exp.transportRate, asOfDate)) {
        markIncomplete({
          code: 'expired_rate',
          message: `${exp.offer.nameEn} transport rate is expired or stale`,
          field: `${key}.transport`,
        });
      } else {
        priceAmount({
          key: `${key}.transport`,
          kind: 'transport',
          label: `${exp.offer.nameEn} mandatory transport`,
          qty: 1,
          amount: exp.transportRate.amount,
          amountKind: exp.transportRate.amountKind,
          sourceCurrency: exp.transportRate.currency,
          taxInclusion: exp.transportRate.taxInclusion,
          rateVersionRef: exp.transportRate.id,
        });
      }
    }
    for (const fee of exp.mandatoryFees) {
      const feeKey = `${key}.mandatory_fee.${fee.id}`;
      if (isRateExpired(fee, asOfDate)) {
        markIncomplete({
          code: 'expired_rate',
          message: `${exp.offer.nameEn} mandatory fee is expired or stale`,
          field: feeKey,
        });
      } else {
        priceAmount({
          key: feeKey,
          kind: 'experience',
          label: `${exp.offer.nameEn} mandatory fee`,
          qty: 1,
          amount: fee.amount,
          amountKind: fee.amountKind,
          sourceCurrency: fee.currency,
          taxInclusion: fee.taxInclusion,
          rateVersionRef: fee.id,
        });
      }
    }
  }

  let marginMinor: number | null = null;
  let taxMinor: number | null = null;
  let groupTotal: number | null = groupSubtotal;
  const displayMinorUnits =
    args.settings.roundingMinorUnits || minorUnitsForCurrency(displayCurrency);

  if (!args.settings.marginSignedOff && Number(args.settings.grossMarginRate) > 0) {
    limitations.push({
      code: 'margin_unsigned',
      message:
        'Proposed gross margin is present in commercial settings but not signed off; cost band shown without margin',
      field: 'commercial.margin',
    });
  }
  if (args.settings.applyMargin && groupSubtotal !== null) {
    const { pricedMinor, marginMinor: m } = applyGrossMargin(
      BigInt(groupSubtotal),
      args.settings.grossMarginRate,
      args.settings.roundingMode,
      displayMinorUnits,
    );
    marginMinor = Number(m);
    groupTotal = Number(pricedMinor);
    pushLine({
      key: 'commercial.margin',
      kind: 'margin',
      label: `Gross margin ${args.settings.grossMarginRate}`,
      quantity: 1,
      unitAmountMinor: marginMinor,
      totalMinor: marginMinor,
      currency: displayCurrency,
      sourceCurrency: displayCurrency,
      sourceAmount: null,
      amountKind: 'modelled_estimate',
      taxInclusion: 'unknown',
      rateVersionRef: args.settings.id,
    });
  }

  if (!args.settings.taxSignedOff && Number(args.settings.taxRate) > 0) {
    limitations.push({
      code: 'tax_unsigned',
      message: 'Tax rate present but not signed off; not applied',
      field: 'commercial.tax',
    });
  }
  // Apply approved tax only on tax-exclusive amounts (inclusive lines already contain tax).
  if (args.settings.applyTax && groupTotal !== null) {
    const taxBase =
      args.settings.applyMargin && marginMinor !== null
        ? // tax after margin on exclusive share proportionally is complex; use exclusive subtotal + margin share
          taxableExclusiveMinor +
          (groupSubtotal !== null && groupSubtotal > 0
            ? Math.round((marginMinor * taxableExclusiveMinor) / groupSubtotal)
            : 0)
        : taxableExclusiveMinor;
    taxMinor = Number(
      applyTax(BigInt(taxBase), args.settings.taxRate, args.settings.roundingMode, displayMinorUnits),
    );
    groupTotal += taxMinor;
    pushLine({
      key: 'commercial.tax',
      kind: 'tax',
      label: `Tax ${args.settings.taxRate} on exclusive amounts`,
      quantity: 1,
      unitAmountMinor: taxMinor,
      totalMinor: taxMinor,
      currency: displayCurrency,
      sourceCurrency: displayCurrency,
      sourceAmount: null,
      amountKind: 'modelled_estimate',
      taxInclusion: 'exclusive',
      rateVersionRef: args.settings.id,
    });
  }

  const travelerCount = party.adults + party.children;
  const perPerson =
    groupSubtotal === null
      ? null
      : Number(divideMinor(BigInt(groupSubtotal), travelerCount, args.settings.roundingMode));
  const perPersonTotal =
    groupTotal === null
      ? null
      : Number(divideMinor(BigInt(groupTotal), travelerCount, args.settings.roundingMode));

  const isComplete = !incomplete && missing.length === 0;
  const hardBudgetEligible = isComplete;

  const completeness: EstimateCompleteness = {
    isComplete,
    hardBudgetEligible,
    missing,
    limitations,
  };

  const unknownAvailability = availabilityItems.some((i) => i.status === 'unknown');
  const availability: EstimateAvailability = {
    overall: unknownAvailability
      ? 'unknown'
      : availabilityItems.every((i) => i.status === 'available')
        ? 'available'
        : 'unknown',
    items: availabilityItems,
  };

  const quoteExpiresAt =
    args.quoteTtlMinutes && args.quoteTtlMinutes > 0
      ? new Date(Date.now() + args.quoteTtlMinutes * 60_000).toISOString()
      : null;

  const fxRecord: Record<string, unknown> = {};
  for (const [ccy, fx] of args.fxByCurrency) {
    fxRecord[ccy] = {
      id: fx.id,
      rate: fx.rate,
      effectiveOn: fx.effectiveOn,
      pair: `${fx.baseCurrency}/${fx.quoteCurrency}`,
      source: fx.source,
    };
  }

  return {
    calculationVersion: ESTIMATE_CALCULATION_VERSION,
    commercialSettingsId: args.settings.id,
    fxReferenceId: args.fxByCurrency.values().next().value?.id ?? null,
    displayCurrency,
    normalizedInputs: {
      ...args.input,
      nights,
      asOfDate,
      displayCurrency,
      marketCode: args.input.marketCode ?? args.settings.marketCode,
    },
    selectedInventory: {
      placeId: args.input.stay.placeId,
      accommodationUnitId: unit.id,
      accommodationOfferId: args.inventory.stayOfferRates?.offer.id ?? null,
      unitKind: unit.unitKind,
      experiences: args.inventory.experiences.map((e) => ({
        experienceId: e.selection.experienceId,
        offerId: e.offer.id,
        availabilityStatus: e.offer.availabilityStatus,
      })),
    },
    rateVersions: {
      ...rateVersions,
      fxByCurrency: fxRecord,
      commercialSettingsVersion: args.settings.versionNo,
      commercialSettingsMarket: args.settings.marketCode,
    },
    lineItems,
    totals: {
      currency: displayCurrency,
      groupSubtotalMinor: groupSubtotal,
      perPersonMinor: perPerson,
      marginMinor,
      taxMinor,
      groupTotalMinor: groupTotal,
      perPersonTotalMinor: perPersonTotal,
    },
    completeness,
    availability,
    quoteExpiresAt,
  };
}
