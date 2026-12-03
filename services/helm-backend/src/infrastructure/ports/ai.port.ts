import type {
  EnrichmentInput,
  EnrichmentResultV1,
} from '../../modules/catalog/domain/enrichment-contract';

export type AiGenerateInput = {
  purpose: 'itinerary' | 'recommend';
  candidateIds: string[];
  constraints: Record<string, unknown>;
};

export type AiGenerateResult = {
  provider: string;
  content: Record<string, unknown>;
};

export type AiEnrichmentResult = {
  provider: string;
  /** Wall-clock latency of the adapter call; mock latency is synthetic. */
  latencyMs: number;
  mock: boolean;
  /** Provider spend in USD for this call. Mock always reports 0. */
  providerSpendUsd: number;
  result: EnrichmentResultV1;
};

/** Port for AI providers. Paid APIs require Helmy approval. */
export interface AiPort {
  generate(input: AiGenerateInput): Promise<AiGenerateResult>;
  /**
   * Typed catalog enrichment — tool-free. Treats evidence text as untrusted data.
   * Prompt 4 ships the mock adapter only; outbound/provider spend stays disabled.
   */
  enrichCatalog(input: EnrichmentInput): Promise<AiEnrichmentResult>;
}

export const AI_PORT = Symbol('AI_PORT');
