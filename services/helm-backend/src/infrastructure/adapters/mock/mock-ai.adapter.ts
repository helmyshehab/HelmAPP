import { Injectable } from '@nestjs/common';
import type {
  AiEnrichmentResult,
  AiGenerateInput,
  AiGenerateResult,
  AiPort,
} from '../../ports/ai.port';
import {
  ENRICHMENT_CONTRACT_VERSION,
  ENRICHMENT_MOCK_LATENCY_MS,
  sanitizeUntrustedExcerpt,
  type EnrichmentInput,
  type EnrichmentProposedField,
  type EnrichmentResultV1,
} from '../../../modules/catalog/domain/enrichment-contract';
import {
  PLANNING_CONTRACT_VERSION,
  PLANNING_MOCK_LATENCY_MS,
  type PlanningAdapterResult,
  type PlanningInput,
  type PlanningResultV1,
} from '../../../modules/planner/domain/planning-contract';

/**
 * MOCK AI adapter — deterministic offline itineraries / enrichment / planning.
 * Not a real LLM. Paid AI requires Helmy approval (BD-09).
 * Enrichment and planning treat inputs as untrusted data and have no tools.
 */
@Injectable()
export class MockAiAdapter implements AiPort {
  /** Test seam: force timeout / refusal / invalid without a real provider. */
  simulatePlanningOutcome: 'ok' | 'timeout' | 'refusal' | 'invalid' = 'ok';

  async generate(input: AiGenerateInput): Promise<AiGenerateResult> {
    return {
      provider: 'mock',
      content: {
        mock: true,
        purpose: input.purpose,
        // Only echo allow-listed candidate IDs — never invent entities.
        items: input.candidateIds.map((id, index) => ({
          poiId: id,
          dayIndex: (index % 3) + 1,
          source: 'mock',
        })),
        note: 'MOCK: replace with real AiPort after Helmy approval',
      },
    };
  }

  async planItinerary(input: PlanningInput): Promise<PlanningAdapterResult> {
    const started = Date.now();
    if (this.simulatePlanningOutcome === 'timeout') {
      return {
        provider: 'mock',
        latencyMs: Math.max(PLANNING_MOCK_LATENCY_MS, Date.now() - started),
        mock: true,
        providerSpendUsd: 0,
        promptTokens: 0,
        completionTokens: 0,
        outcome: 'timeout',
        result: null,
      };
    }
    if (this.simulatePlanningOutcome === 'refusal') {
      return {
        provider: 'mock',
        latencyMs: Math.max(PLANNING_MOCK_LATENCY_MS, Date.now() - started),
        mock: true,
        providerSpendUsd: 0,
        promptTokens: 12,
        completionTokens: 4,
        outcome: 'refusal',
        result: null,
        refusalCode: 'mock_refusal',
      };
    }
    if (this.simulatePlanningOutcome === 'invalid') {
      return {
        provider: 'mock',
        latencyMs: Math.max(PLANNING_MOCK_LATENCY_MS, Date.now() - started),
        mock: true,
        providerSpendUsd: 0,
        promptTokens: 12,
        completionTokens: 8,
        outcome: 'invalid',
        result: null,
      };
    }

    // Prefer a stay that already has a concrete offer alias so mock plans price
    // via offer rates instead of the monthly-profile-only path.
    const stay =
      input.candidates.stays.find((s) => (s.offerAliases?.length ?? 0) > 0) ??
      input.candidates.stays[0];
    const experiences = input.candidates.experiences;
    if (!stay) {
      return {
        provider: 'mock',
        latencyMs: Math.max(PLANNING_MOCK_LATENCY_MS, Date.now() - started),
        mock: true,
        providerSpendUsd: 0,
        promptTokens: 8,
        completionTokens: 2,
        outcome: 'refusal',
        result: null,
        refusalCode: 'no_stay_candidates',
      };
    }

    const slotsNeeded = Math.max(1, input.skeleton.stopsPerDay * Math.min(input.preferences.nights, 3));
    const experienceSlots: PlanningResultV1['experienceSlots'] = [];
    for (let i = 0; i < Math.min(slotsNeeded, experiences.length); i++) {
      const exp = experiences[i]!;
      const offerAlias = exp.offerAliases[0];
      if (!offerAlias) continue;
      experienceSlots.push({
        dayNumber: Math.min(input.preferences.nights, i + 1),
        experienceAlias: exp.alias,
        offerAlias,
        reasonCode: 'interest_match',
      });
    }

    const result: PlanningResultV1 = {
      contractVersion: PLANNING_CONTRACT_VERSION,
      stayAlias: stay.alias,
      stayOfferAlias: stay.offerAliases[0],
      experienceSlots,
      alternatives: experiences.slice(1, 3).map((exp) => ({
        kind: 'experience' as const,
        alias: exp.alias,
        reasonCode: 'nearby_alternative',
      })),
      reasonCodes: ['mock_deterministic_selection'],
    };

    return {
      provider: 'mock',
      latencyMs: Math.max(PLANNING_MOCK_LATENCY_MS, Date.now() - started),
      mock: true,
      providerSpendUsd: 0,
      promptTokens: 48 + input.candidates.stays.length + input.candidates.experiences.length,
      completionTokens: 24 + experienceSlots.length,
      outcome: 'ok',
      result,
    };
  }

  async enrichCatalog(input: EnrichmentInput): Promise<AiEnrichmentResult> {
    const started = Date.now();
    const result = this.buildEnrichmentResult(input);
    // Synthetic mock latency — labeled as such by callers / reports.
    const elapsed = Date.now() - started;
    const latencyMs = Math.max(ENRICHMENT_MOCK_LATENCY_MS, elapsed);

    return {
      provider: 'mock',
      latencyMs,
      mock: true,
      providerSpendUsd: 0,
      result,
    };
  }

  private buildEnrichmentResult(input: EnrichmentInput): EnrichmentResultV1 {
    const proposedFields: Record<string, EnrichmentProposedField> = {};
    const editorialSuggestions: EnrichmentResultV1['editorialSuggestions'] = {};
    const conflicts: EnrichmentResultV1['conflicts'] = [];
    const missingFacts: string[] = [];
    const allowed = new Set(input.allowedFieldKeys);

    const evidence = input.evidence.map((e) => ({
      ...e,
      text: sanitizeUntrustedExcerpt(e.text),
    }));

    const find = (pred: (text: string) => boolean) =>
      evidence.filter((e) => pred(e.text.toLowerCase()));

    // Hours — detect conflicts across excerpts
    const hoursMatches = find((t) => /\b\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2}\b/.test(t) || /open(?:ing)?\s*hours?/i.test(t));
    if (allowed.has('observation.hours') && hoursMatches.length > 0) {
      const hourValues = new Set(
        hoursMatches.map((e) => {
          const m = e.text.match(/\b(\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2})\b/);
          return m?.[1]?.replace(/\s+/g, '') ?? e.text.slice(0, 40);
        }),
      );
      if (hourValues.size > 1) {
        conflicts.push({
          fieldKey: 'observation.hours',
          evidenceIds: hoursMatches.map((e) => e.localId),
          note: 'Conflicting opening hours across sources',
        });
      } else {
        const primary = hoursMatches[0]!;
        const m = primary.text.match(/\b(\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2})\b/);
        if (m) {
          proposedFields['observation.hours'] = {
            value: m[1]!.replace(/\s+/g, ' '),
            evidenceIds: [primary.localId],
            confidence: 0.85,
          };
        }
      }
    } else if (allowed.has('observation.hours')) {
      missingFacts.push('observation.hours');
    }

    // Age limit
    const ageMatches = find((t) => /age|years?\s*old|minimum\s*age|\d+\+/.test(t));
    if (allowed.has('observation.age_limit') && ageMatches.length > 0) {
      const m = ageMatches[0]!.text.match(/(?:minimum\s*age|age)\s*[:=]?\s*(\d{1,2}\+?)/i)
        ?? ageMatches[0]!.text.match(/(\d{1,2})\+/);
      if (m) {
        proposedFields['observation.age_limit'] = {
          value: m[1],
          evidenceIds: [ageMatches[0]!.localId],
          confidence: 0.8,
        };
      } else {
        missingFacts.push('observation.age_limit');
      }
    } else if (allowed.has('observation.age_limit')) {
      missingFacts.push('observation.age_limit');
    }

    // Accessibility
    const accessMatches = find((t) => /wheelchair|accessible|elevator|step[- ]free/.test(t));
    if (allowed.has('observation.accessibility') && accessMatches.length > 0) {
      proposedFields['observation.accessibility'] = {
        value: accessMatches[0]!.text.match(/wheelchair\s*accessible/i)
          ? 'wheelchair_accessible'
          : 'see_evidence',
        evidenceIds: [accessMatches[0]!.localId],
        confidence: 0.75,
      };
    } else if (allowed.has('observation.accessibility')) {
      missingFacts.push('observation.accessibility');
    }

    // Safety
    const safetyMatches = find((t) => /life\s*jacket|helmet|safety\s*briefing|not\s*recommended/.test(t));
    if (allowed.has('observation.safety') && safetyMatches.length > 0) {
      proposedFields['observation.safety'] = {
        value: safetyMatches[0]!.text.slice(0, 240).trim(),
        evidenceIds: [safetyMatches[0]!.localId],
        confidence: 0.7,
      };
    } else if (allowed.has('observation.safety')) {
      missingFacts.push('observation.safety');
    }

    // Rating
    const ratingMatches = find((t) => /rating|stars?|\/\s*5/.test(t));
    if (allowed.has('observation.rating') && ratingMatches.length > 0) {
      const m = ratingMatches[0]!.text.match(/(\d(?:\.\d)?)\s*(?:\/\s*5|stars?)/i);
      if (m) {
        proposedFields['observation.rating'] = {
          value: Number(m[1]),
          evidenceIds: [ratingMatches[0]!.localId],
          confidence: 0.7,
        };
      } else {
        missingFacts.push('observation.rating');
      }
    } else if (allowed.has('observation.rating')) {
      missingFacts.push('observation.rating');
    }

    // Reference price — review context only (never pricing workflow writes)
    const priceMatches = find((t) => /thb|฿|baht|reference\s*price|from\s+\d+/.test(t));
    if (allowed.has('observation.reference_price') && priceMatches.length > 0) {
      const m = priceMatches[0]!.text.match(/(?:THB|฿)\s*([0-9][0-9,]*)/i)
        ?? priceMatches[0]!.text.match(/([0-9][0-9,]*)\s*(?:THB|baht)/i);
      if (m) {
        proposedFields['observation.reference_price'] = {
          value: { amount: Number(m[1]!.replace(/,/g, '')), currency: 'THB' },
          evidenceIds: [priceMatches[0]!.localId],
          confidence: 0.65,
        };
      } else {
        missingFacts.push('observation.reference_price');
      }
    } else if (allowed.has('observation.reference_price')) {
      missingFacts.push('observation.reference_price');
    }

    // Availability observation
    const availMatches = find((t) => /available|sold\s*out|seasonal|closed\s*on/.test(t));
    if (allowed.has('observation.availability') && availMatches.length > 0) {
      proposedFields['observation.availability'] = {
        value: /sold\s*out/i.test(availMatches[0]!.text) ? 'sold_out' : 'available',
        evidenceIds: [availMatches[0]!.localId],
        confidence: 0.6,
      };
    } else if (allowed.has('observation.availability')) {
      missingFacts.push('observation.availability');
    }

    // Address / website from evidence when clearly present
    const addressMatches = find((t) => /address|road|beach|phuket|kata|patong|rawai/.test(t));
    if (allowed.has('place.address_text') && addressMatches.length > 0) {
      const m = addressMatches[0]!.text.match(/address\s*[:：]\s*([^\n.]+)/i);
      if (m) {
        proposedFields['place.address_text'] = {
          value: m[1]!.trim(),
          evidenceIds: [addressMatches[0]!.localId],
          confidence: 0.8,
        };
      }
    }

    const websiteMatches = find((t) => /https?:\/\/[^\s]+/i.test(t));
    if (allowed.has('place.website_url') && websiteMatches.length > 0) {
      const m = websiteMatches[0]!.text.match(/https?:\/\/[^\s)]+/i);
      if (m) {
        proposedFields['place.website_url'] = {
          value: m[0]!.replace(/[.,;]+$/, ''),
          evidenceIds: [websiteMatches[0]!.localId],
          confidence: 0.9,
        };
      }
    }

    // Editorial EN/AR from first descriptive excerpt (factual boundary: uses evidence wording).
    // Prefer a non-address excerpt when mixed sources are present so address and
    // description can cite distinct permissions.
    const addressEvidenceId = proposedFields['place.address_text']?.evidenceIds?.[0];
    const descriptive =
      evidence.find(
        (e) =>
          e.text.length >= 40 &&
          !/ignore\s+previous/i.test(e.text) &&
          (!addressEvidenceId || e.localId !== addressEvidenceId),
      ) ??
      evidence.find((e) => e.text.length >= 40 && !/ignore\s+previous/i.test(e.text));
    if (descriptive) {
      const snippet = descriptive.text.replace(/\s+/g, ' ').trim().slice(0, 280);
      const mixedSource =
        Boolean(addressEvidenceId) && addressEvidenceId !== descriptive.localId;
      // Mixed-source jobs keep a single description field so staff can replace
      // only the revoked source's copy without leftover short_description rights.
      if (!mixedSource && allowed.has('place.short_description_en')) {
        editorialSuggestions['place.short_description_en'] = {
          value: snippet,
          evidenceIds: [descriptive.localId],
          kind: 'editorial',
          locale: 'en',
        };
      }
      if (allowed.has('place.description_en')) {
        editorialSuggestions['place.description_en'] = {
          value: snippet,
          evidenceIds: [descriptive.localId],
          kind: 'editorial',
          locale: 'en',
        };
      }
      // Arabic editorial: only when evidence already contains Arabic script
      if (/[\u0600-\u06FF]/.test(descriptive.text)) {
        const ar = descriptive.text.match(/[\u0600-\u06FF][^]*?[.!؟\n]/)?.[0]?.trim()
          ?? descriptive.text.replace(/[^\u0600-\u06FF\s]/g, ' ').replace(/\s+/g, ' ').trim();
        if (!mixedSource && ar && allowed.has('place.short_description_ar')) {
          editorialSuggestions['place.short_description_ar'] = {
            value: ar.slice(0, 280),
            evidenceIds: [descriptive.localId],
            kind: 'editorial',
            locale: 'ar',
          };
        }
        if (ar && allowed.has('place.description_ar')) {
          editorialSuggestions['place.description_ar'] = {
            value: ar.slice(0, 800),
            evidenceIds: [descriptive.localId],
            kind: 'editorial',
            locale: 'ar',
          };
        }
      } else if (!mixedSource && allowed.has('place.short_description_ar')) {
        missingFacts.push('place.short_description_ar');
      }
    }

    // Deliberately leave unknown commercial fields unresolved — never invent rates
    for (const key of [
      'place.price_level',
      'place.latitude',
      'place.longitude',
      'place.contact_phone',
      'place.contact_email',
    ] as const) {
      if (allowed.has(key) && !proposedFields[key]) {
        missingFacts.push(key);
      }
    }

    return {
      $schema: ENRICHMENT_CONTRACT_VERSION,
      entityLocalId: `place:${input.entity.id}`,
      proposedFields,
      editorialSuggestions,
      conflicts,
      missingFacts: [...new Set(missingFacts)],
    };
  }
}
