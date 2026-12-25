/**
 * DO NOT EDIT.
 * Generated from packages/openapi/openapi.yaml
 * Run: pnpm --filter @helm/api-client-ts codegen
 */

import type { components } from "./schema.js";

export type HealthResponse = components["schemas"]["HealthResponse"];
export type ReadyResponse = components["schemas"]["ReadyResponse"];
export type MetaResponse = components["schemas"]["MetaResponse"];
export type MeResponse = components["schemas"]["MeResponse"];
export type BootstrapCustomerProfileResponse =
  components["schemas"]["BootstrapCustomerProfileResponse"];
export type TripDraft = components["schemas"]["TripDraft"];
export type TripDraftQuote = components["schemas"]["TripDraftQuote"];
export type DemoTripBooking = components["schemas"]["DemoTripBooking"];
export type DemoBookingService = components["schemas"]["DemoBookingService"];
export type DemoTripBookingList = components["schemas"]["DemoTripBookingList"];
export type StaffDemoTripBooking = components["schemas"]["StaffDemoTripBooking"];
export type StaffDemoTripBookingList = components["schemas"]["StaffDemoTripBookingList"];
export type CreateDemoTripBookingRequest = components["schemas"]["CreateDemoTripBookingRequest"];
export type UpdateDemoBookingServiceRequest =
  components["schemas"]["UpdateDemoBookingServiceRequest"];
export type BookingDocumentDownload = components["schemas"]["BookingDocumentDownload"];
export type HotelBookingQueue = components["schemas"]["HotelBookingQueue"];
export type HotelBookingQueueStatus = components["schemas"]["HotelBookingQueueStatus"];
export type HotelBookingDetail = components["schemas"]["HotelBookingDetail"];
export type HotelBookingChannel = components["schemas"]["HotelBookingChannel"];
export type HotelReservation = components["schemas"]["HotelReservation"];
export type HotelMaterialChange = components["schemas"]["HotelMaterialChange"];
export type RecordHotelReservationRequest = components["schemas"]["RecordHotelReservationRequest"];
export type AcceptedStayTerms = components["schemas"]["AcceptedStayTerms"];
export type TravelerStayQuote = components["schemas"]["TravelerStayQuote"];
export type StaffStayQuote = components["schemas"]["StaffStayQuote"];
export type TravelerStayQuoteList = components["schemas"]["TravelerStayQuoteList"];
export type StaffStayQuoteList = components["schemas"]["StaffStayQuoteList"];
export type IssueStaffStayQuoteRequest = components["schemas"]["IssueStaffStayQuoteRequest"];
export type ReviseStaffStayQuoteRequest = components["schemas"]["ReviseStaffStayQuoteRequest"];
export type AcceptStaffStayQuoteRequest = components["schemas"]["AcceptStaffStayQuoteRequest"];
export type HotelChange = components["schemas"]["HotelChange"];
export type SupportMessage = components["schemas"]["SupportMessage"];
export type SupportThreadSummary = components["schemas"]["SupportThreadSummary"];
export type SupportThreadDetail = components["schemas"]["SupportThreadDetail"];
export type SupportThreadList = components["schemas"]["SupportThreadList"];
export type PostSupportMessageRequest = components["schemas"]["PostSupportMessageRequest"];
export type CreateTripRequestRequest = components["schemas"]["CreateTripRequestRequest"];
export type UpdateTripRequestRequest = components["schemas"]["UpdateTripRequestRequest"];
export type TripRequest = components["schemas"]["TripRequest"];
export type StaffTripRequest = components["schemas"]["StaffTripRequest"];
export type TripRequestList = components["schemas"]["TripRequestList"];
export type StaffTripRequestList = components["schemas"]["StaffTripRequestList"];
export type TripDraftListResponse = components["schemas"]["TripDraftListResponse"];
export type CreateTripDraftRequest = components["schemas"]["CreateTripDraftRequest"];
export type UpdateTripDraftRequest = components["schemas"]["UpdateTripDraftRequest"];
export type TripDraftItineraryResponse =
  components["schemas"]["TripDraftItineraryResponse"];
export type TripDraftItineraryDay = components["schemas"]["TripDraftItineraryDay"];
export type TripDraftItineraryItem = components["schemas"]["TripDraftItineraryItem"];
export type DestinationListResponse = components["schemas"]["DestinationListResponse"];
export type DestinationPublic = components["schemas"]["DestinationPublic"];
export type DestinationCoverPublic = components["schemas"]["DestinationCoverPublic"];
export type PlaceCoverPublic = components["schemas"]["PlaceCoverPublic"];
export type CatalogCoverPublic = components["schemas"]["CatalogCoverPublic"];
export type UpdateDestinationCoverAltRequest =
  components["schemas"]["UpdateDestinationCoverAltRequest"];
export type UpdatePlaceCoverAltRequest =
  components["schemas"]["UpdatePlaceCoverAltRequest"];
export type UpdatePackageCoverAltRequest =
  components["schemas"]["UpdatePackageCoverAltRequest"];
export type PlaceListResponse = components["schemas"]["PlaceListResponse"];
export type PlacePublic = components["schemas"]["PlacePublic"];
export type CategoryListResponse = components["schemas"]["CategoryListResponse"];
export type TagListResponse = components["schemas"]["TagListResponse"];
export type PlaceAdminSummary = components["schemas"]["PlaceAdminSummary"];
export type PlaceAdmin = components["schemas"]["PlaceAdmin"];
export type BaliCatalogIdentityExport =
  components["schemas"]["BaliCatalogIdentityExport"];
export type CatalogImportResult = components["schemas"]["CatalogImportResult"];
export type CatalogImportRunStatus = components["schemas"]["CatalogImportRunStatus"];
export type CatalogImportRunListItem = components["schemas"]["CatalogImportRunListItem"];
export type CatalogImportRunListResponse = components["schemas"]["CatalogImportRunListResponse"];
export type CatalogImportRunDetail = components["schemas"]["CatalogImportRunDetail"];
export type CatalogIntakeDryRunResult = components["schemas"]["CatalogIntakeDryRunResult"];
export type CatalogIntakeBatchDetail = components["schemas"]["CatalogIntakeBatchDetail"];
export type CatalogIntakeApplyRequest = components["schemas"]["CatalogIntakeApplyRequest"];
export type CatalogIntakeApplyResult = components["schemas"]["CatalogIntakeApplyResult"];
export type CatalogIntakeRowResolution = components["schemas"]["CatalogIntakeRowResolution"];
export type CreatePlaceRequest = components["schemas"]["CreatePlaceRequest"];
export type LifecycleTransitionRequest = components["schemas"]["LifecycleTransitionRequest"];
export type CatalogImportRequest = components["schemas"]["CatalogImportRequest"];
export type DestinationAdmin = components["schemas"]["DestinationAdmin"];
export type DestinationAdminListResponse = components["schemas"]["DestinationAdminListResponse"];
export type CreateDestinationRequest = components["schemas"]["CreateDestinationRequest"];
export type UpdateDestinationRequest = components["schemas"]["UpdateDestinationRequest"];
export type ReplaceDestinationTagsRequest = components["schemas"]["ReplaceDestinationTagsRequest"];
export type GeoCountryListResponse = components["schemas"]["GeoCountryListResponse"];
export type GeoCountry = components["schemas"]["GeoCountry"];
export type GeoCityListResponse = components["schemas"]["GeoCityListResponse"];
export type CatalogCountryMediaPublic = components["schemas"]["CatalogCountryMediaPublic"];
export type CountryMediaPublicMap = components["schemas"]["CountryMediaPublicMap"];
export type CountryAdmin = components["schemas"]["CountryAdmin"];
export type CountryMediaRole = components["schemas"]["CountryMediaRole"];
export type CountryMediaPlatform = components["schemas"]["CountryMediaPlatform"];
export type UpdateCountryMediaMetadataRequest =
  components["schemas"]["UpdateCountryMediaMetadataRequest"];
export type AuditEventListResponse = components["schemas"]["AuditEventListResponse"];
export type LifecycleStatus = components["schemas"]["LifecycleStatus"];
export type PackagePublic = components["schemas"]["PackagePublic"];
export type PackagePublicListResponse = components["schemas"]["PackagePublicListResponse"];
export type PackageAdmin = components["schemas"]["PackageAdmin"];
export type PackageAdminListResponse = components["schemas"]["PackageAdminListResponse"];
export type CreatePackageRequest = components["schemas"]["CreatePackageRequest"];
export type UpdatePackageRequest = components["schemas"]["UpdatePackageRequest"];

export type HelmClientOptions = {
  baseUrl: string;
  fetch?: typeof globalThis.fetch;
  accessToken?: string;
};

export function createHelmClient(options: HelmClientOptions) {
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const base = options.baseUrl.replace(/\/$/, "");

  async function getJson<T>(path: string, init?: RequestInit): Promise<T> {
    const headers = new Headers(init?.headers);
    if (options.accessToken) {
      headers.set("Authorization", `Bearer ${options.accessToken}`);
    }
    const res = await fetchImpl(`${base}${path}`, { ...init, headers });
    if (!res.ok) throw new Error(`${path} failed: ${res.status}`);
    return (await res.json()) as T;
  }

  async function sendJson<T>(path: string, init: RequestInit): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set("Content-Type", "application/json");
    if (options.accessToken) {
      headers.set("Authorization", `Bearer ${options.accessToken}`);
    }
    const res = await fetchImpl(`${base}${path}`, { ...init, headers });
    if (!res.ok) throw new Error(`${path} failed: ${res.status}`);
    return (await res.json()) as T;
  }

  function qs(params: Record<string, string | number | boolean | undefined>): string {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v === undefined) continue;
      sp.set(k, String(v));
    }
    const s = sp.toString();
    return s ? `?${s}` : "";
  }

  return {
    async getHealth(): Promise<HealthResponse> {
      return getJson<HealthResponse>("/v1/health");
    },
    async getReady(): Promise<ReadyResponse> {
      const res = await fetchImpl(`${base}/v1/ready`);
      if (res.status !== 200 && res.status !== 503) {
        throw new Error(`getReady failed: ${res.status}`);
      }
      return (await res.json()) as ReadyResponse;
    },
    async getMeta(): Promise<MetaResponse> {
      return getJson<MetaResponse>("/v1/meta");
    },
    async getMe(accessToken?: string): Promise<MeResponse> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("getMe requires an access token");
      const res = await fetchImpl(`${base}/v1/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`getMe failed: ${res.status}`);
      return (await res.json()) as MeResponse;
    },
    async bootstrapCustomerProfile(
      accessToken?: string,
    ): Promise<BootstrapCustomerProfileResponse> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("bootstrapCustomerProfile requires an access token");
      const res = await fetchImpl(`${base}/v1/customer/profile/bootstrap`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`bootstrapCustomerProfile failed: ${res.status}`);
      return (await res.json()) as BootstrapCustomerProfileResponse;
    },
    async listTripDrafts(accessToken?: string): Promise<TripDraftListResponse> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("listTripDrafts requires an access token");
      const res = await fetchImpl(`${base}/v1/trips/drafts`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`listTripDrafts failed: ${res.status}`);
      return (await res.json()) as TripDraftListResponse;
    },
    async createTripDraft(
      body: CreateTripDraftRequest,
      accessToken?: string,
    ): Promise<TripDraft> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("createTripDraft requires an access token");
      return sendJson<TripDraft>("/v1/trips/drafts", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
    },
    async getTripDraft(id: string, accessToken?: string): Promise<TripDraft> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("getTripDraft requires an access token");
      const res = await fetchImpl(`${base}/v1/trips/drafts/${encodeURIComponent(id)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`getTripDraft failed: ${res.status}`);
      return (await res.json()) as TripDraft;
    },
    async deleteTripDraft(id: string, accessToken?: string): Promise<void> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("deleteTripDraft requires an access token");
      const res = await fetchImpl(`${base}/v1/trips/drafts/${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 204) return;
      throw new Error(`deleteTripDraft failed: ${res.status}`);
    },
    async getTripDraftItinerary(
      id: string,
      accessToken?: string,
    ): Promise<TripDraftItineraryResponse> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("getTripDraftItinerary requires an access token");
      const res = await fetchImpl(
        `${base}/v1/trips/drafts/${encodeURIComponent(id)}/itinerary`,
        {
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      if (!res.ok) throw new Error(`getTripDraftItinerary failed: ${res.status}`);
      return (await res.json()) as TripDraftItineraryResponse;
    },
    async listStaffDemoTripBookings(id?: string): Promise<StaffDemoTripBookingList> {
      if (!options.accessToken) throw new Error("listStaffDemoTripBookings requires an access token");
      const query = id ? `?id=${encodeURIComponent(id)}` : "";
      const res = await fetchImpl(`${base}/v1/admin/trips/demo-bookings${query}`, {
        cache: "no-store",
        headers: { Authorization: `Bearer ${options.accessToken}` },
      });
      if (!res.ok) throw new Error(`listStaffDemoTripBookings failed: ${res.status}`);
      return (await res.json()) as StaffDemoTripBookingList;
    },
    async updateDemoBookingService(
      id: string,
      serviceId: string,
      body: UpdateDemoBookingServiceRequest,
      accessToken?: string,
    ): Promise<DemoTripBooking> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("updateDemoBookingService requires an access token");
      const path = `/v1/admin/trips/demo-bookings/${encodeURIComponent(id)}/services/${encodeURIComponent(serviceId)}`;
      const res = await fetchImpl(`${base}${path}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(`updateDemoBookingService failed: ${res.status}`);
      return (await res.json()) as DemoTripBooking;
    },
    async uploadDemoBookingServiceDocument(
      id: string,
      serviceId: string,
      file: Blob,
      fileName?: string,
      accessToken?: string,
    ): Promise<DemoTripBooking> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("uploadDemoBookingServiceDocument requires an access token");
      const form = new FormData();
      form.append("file", file, fileName ?? "document");
      const path = `/v1/admin/trips/demo-bookings/${encodeURIComponent(id)}/services/${encodeURIComponent(serviceId)}/document`;
      const res = await fetchImpl(`${base}${path}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      });
      if (!res.ok) throw new Error(`uploadDemoBookingServiceDocument failed: ${res.status}`);
      return (await res.json()) as DemoTripBooking;
    },
    async getStaffDemoBookingServiceDocument(
      id: string,
      serviceId: string,
      accessToken?: string,
    ): Promise<BookingDocumentDownload> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("getStaffDemoBookingServiceDocument requires an access token");
      const path = `/v1/admin/trips/demo-bookings/${encodeURIComponent(id)}/services/${encodeURIComponent(serviceId)}/document`;
      const res = await fetchImpl(`${base}${path}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`getStaffDemoBookingServiceDocument failed: ${res.status}`);
      return (await res.json()) as BookingDocumentDownload;
    },
    async listStaffStayQuotes(placeId?: string, accessToken?: string): Promise<StaffStayQuoteList> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("listStaffStayQuotes requires an access token");
      const query = placeId ? `?placeId=${encodeURIComponent(placeId)}` : "";
      const res = await fetchImpl(`${base}/v1/admin/hotel-quotes${query}`, {
        cache: "no-store",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`listStaffStayQuotes failed: ${res.status}`);
      return (await res.json()) as StaffStayQuoteList;
    },
    async issueStaffStayQuote(
      body: IssueStaffStayQuoteRequest,
      accessToken?: string,
    ): Promise<StaffStayQuote> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("issueStaffStayQuote requires an access token");
      const res = await fetchImpl(`${base}/v1/admin/hotel-quotes`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(`issueStaffStayQuote failed: ${res.status}`);
      return (await res.json()) as StaffStayQuote;
    },
    async getStaffStayQuote(id: string, accessToken?: string): Promise<StaffStayQuote> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("getStaffStayQuote requires an access token");
      const res = await fetchImpl(`${base}/v1/admin/hotel-quotes/${encodeURIComponent(id)}`, {
        cache: "no-store",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`getStaffStayQuote failed: ${res.status}`);
      return (await res.json()) as StaffStayQuote;
    },
    async reviseStaffStayQuote(
      id: string,
      body: ReviseStaffStayQuoteRequest,
      accessToken?: string,
    ): Promise<StaffStayQuote> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("reviseStaffStayQuote requires an access token");
      const res = await fetchImpl(`${base}/v1/admin/hotel-quotes/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(`reviseStaffStayQuote failed: ${res.status}`);
      return (await res.json()) as StaffStayQuote;
    },
    async listTravelerStayQuotes(accessToken?: string): Promise<TravelerStayQuoteList> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("listTravelerStayQuotes requires an access token");
      const res = await fetchImpl(`${base}/v1/trips/hotel-quotes`, {
        cache: "no-store",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`listTravelerStayQuotes failed: ${res.status}`);
      return (await res.json()) as TravelerStayQuoteList;
    },
    async getTravelerStayQuote(id: string, accessToken?: string): Promise<TravelerStayQuote> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("getTravelerStayQuote requires an access token");
      const res = await fetchImpl(`${base}/v1/trips/hotel-quotes/${encodeURIComponent(id)}`, {
        cache: "no-store",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`getTravelerStayQuote failed: ${res.status}`);
      return (await res.json()) as TravelerStayQuote;
    },
    async acceptTravelerStayQuote(
      id: string,
      body: AcceptStaffStayQuoteRequest,
      accessToken?: string,
    ): Promise<TravelerStayQuote> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("acceptTravelerStayQuote requires an access token");
      const res = await fetchImpl(`${base}/v1/trips/hotel-quotes/${encodeURIComponent(id)}/accept`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(`acceptTravelerStayQuote failed: ${res.status}`);
      return (await res.json()) as TravelerStayQuote;
    },
    async prepareCheckoutOffer(
      body: { draftId: string; clientRequestKey: string },
      accessToken?: string,
    ): Promise<{
      offerToken: string;
      offerFingerprint: string;
      payment: { currency: string; totalMinor: number; dueNowMinor: number };
    }> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("prepareCheckoutOffer requires an access token");
      const res = await fetchImpl(`${base}/v1/planner/checkout/prepare`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(`prepareCheckoutOffer failed: ${res.status}`);
      return (await res.json()) as {
        offerToken: string;
        offerFingerprint: string;
        payment: { currency: string; totalMinor: number; dueNowMinor: number };
      };
    },
    async payCheckoutOffer(
      body: { offerToken: string; offerFingerprint: string; clientRequestKey: string },
      accessToken?: string,
    ): Promise<{ bookingId: string; paymentStatus: string }> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("payCheckoutOffer requires an access token");
      const res = await fetchImpl(`${base}/v1/planner/checkout/pay`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(`payCheckoutOffer failed: ${res.status}`);
      return (await res.json()) as { bookingId: string; paymentStatus: string };
    },
    async listHotelBookingQueue(accessToken?: string): Promise<HotelBookingQueue> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("listHotelBookingQueue requires an access token");
      const res = await fetchImpl(`${base}/v1/admin/hotel-bookings`, {
        cache: "no-store",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`listHotelBookingQueue failed: ${res.status}`);
      return (await res.json()) as HotelBookingQueue;
    },
    async getHotelBooking(serviceId: string, accessToken?: string): Promise<HotelBookingDetail> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("getHotelBooking requires an access token");
      const res = await fetchImpl(`${base}/v1/admin/hotel-bookings/${encodeURIComponent(serviceId)}`, {
        cache: "no-store",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`getHotelBooking failed: ${res.status}`);
      return (await res.json()) as HotelBookingDetail;
    },
    async recordHotelReservation(
      serviceId: string,
      body: RecordHotelReservationRequest,
      accessToken?: string,
    ): Promise<HotelBookingDetail> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("recordHotelReservation requires an access token");
      const path = `/v1/admin/hotel-bookings/${encodeURIComponent(serviceId)}/reservation`;
      const res = await fetchImpl(`${base}${path}`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(`recordHotelReservation failed: ${res.status}`);
      return (await res.json()) as HotelBookingDetail;
    },
    async uploadHotelBookingVoucher(
      serviceId: string,
      file: Blob,
      fileName?: string,
      accessToken?: string,
    ): Promise<HotelBookingDetail> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("uploadHotelBookingVoucher requires an access token");
      const form = new FormData();
      form.append("file", file, fileName ?? "voucher.pdf");
      const path = `/v1/admin/hotel-bookings/${encodeURIComponent(serviceId)}/voucher`;
      const res = await fetchImpl(`${base}${path}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      });
      if (!res.ok) throw new Error(`uploadHotelBookingVoucher failed: ${res.status}`);
      return (await res.json()) as HotelBookingDetail;
    },
    async confirmHotelBooking(
      serviceId: string,
      accessToken?: string,
    ): Promise<HotelBookingDetail & { replayed: boolean }> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("confirmHotelBooking requires an access token");
      const path = `/v1/admin/hotel-bookings/${encodeURIComponent(serviceId)}/confirm`;
      const res = await fetchImpl(`${base}${path}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`confirmHotelBooking failed: ${res.status}`);
      return (await res.json()) as HotelBookingDetail & { replayed: boolean };
    },
    async cancelHotelBooking(
      serviceId: string,
      body: { reason: string },
      accessToken?: string,
    ): Promise<HotelBookingDetail> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("cancelHotelBooking requires an access token");
      const path = `/v1/admin/hotel-bookings/${encodeURIComponent(serviceId)}/cancel`;
      const res = await fetchImpl(`${base}${path}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(`cancelHotelBooking failed: ${res.status}`);
      return (await res.json()) as HotelBookingDetail;
    },
    async listDemoTripBookings(accessToken?: string): Promise<DemoTripBookingList> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("listDemoTripBookings requires an access token");
      const res = await fetchImpl(`${base}/v1/trips/demo-bookings`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`listDemoTripBookings failed: ${res.status}`);
      return (await res.json()) as DemoTripBookingList;
    },
    async getDemoTripBooking(id: string, accessToken?: string): Promise<DemoTripBooking> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("getDemoTripBooking requires an access token");
      const res = await fetchImpl(`${base}/v1/trips/demo-bookings/${encodeURIComponent(id)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`getDemoTripBooking failed: ${res.status}`);
      return (await res.json()) as DemoTripBooking;
    },
    async getDemoBookingServiceDocument(
      id: string,
      serviceId: string,
      accessToken?: string,
    ): Promise<BookingDocumentDownload> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("getDemoBookingServiceDocument requires an access token");
      const path = `/v1/trips/demo-bookings/${encodeURIComponent(id)}/services/${encodeURIComponent(serviceId)}/document`;
      const res = await fetchImpl(`${base}${path}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`getDemoBookingServiceDocument failed: ${res.status}`);
      return (await res.json()) as BookingDocumentDownload;
    },
    async getHotelChange(id: string, serviceId: string, accessToken?: string): Promise<HotelChange> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("getHotelChange requires an access token");
      const path = `/v1/trips/demo-bookings/${encodeURIComponent(id)}/services/${encodeURIComponent(serviceId)}/hotel-change`;
      const res = await fetchImpl(`${base}${path}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`getHotelChange failed: ${res.status}`);
      return (await res.json()) as HotelChange;
    },
    async acceptHotelChange(
      id: string,
      serviceId: string,
      version: string,
      accessToken?: string,
    ): Promise<HotelChange> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("acceptHotelChange requires an access token");
      const path = `/v1/trips/demo-bookings/${encodeURIComponent(id)}/services/${encodeURIComponent(serviceId)}/hotel-change/accept`;
      const res = await fetchImpl(`${base}${path}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ version }),
      });
      if (!res.ok) throw new Error(`acceptHotelChange failed: ${res.status}`);
      return (await res.json()) as HotelChange;
    },
    async createDemoTripBooking(
      body: CreateDemoTripBookingRequest,
      accessToken?: string,
    ): Promise<DemoTripBooking> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("createDemoTripBooking requires an access token");
      const res = await fetchImpl(`${base}/v1/trips/demo-bookings`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(`createDemoTripBooking failed: ${res.status}`);
      return (await res.json()) as DemoTripBooking;
    },
    async listSupportThreads(accessToken?: string): Promise<SupportThreadList> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("listSupportThreads requires an access token");
      const res = await fetchImpl(`${base}/v1/support/threads`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`listSupportThreads failed: ${res.status}`);
      return (await res.json()) as SupportThreadList;
    },
    async getSupportThread(threadId: string, accessToken?: string): Promise<SupportThreadDetail> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("getSupportThread requires an access token");
      const res = await fetchImpl(
        `${base}/v1/support/threads/${encodeURIComponent(threadId)}`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (!res.ok) throw new Error(`getSupportThread failed: ${res.status}`);
      return (await res.json()) as SupportThreadDetail;
    },
    async getSupportThreadByBooking(
      bookingId: string,
      accessToken?: string,
    ): Promise<SupportThreadDetail> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("getSupportThreadByBooking requires an access token");
      const res = await fetchImpl(
        `${base}/v1/support/threads/by-booking/${encodeURIComponent(bookingId)}`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (!res.ok) throw new Error(`getSupportThreadByBooking failed: ${res.status}`);
      return (await res.json()) as SupportThreadDetail;
    },
    async postSupportMessageByBooking(
      bookingId: string,
      body: PostSupportMessageRequest,
      accessToken?: string,
    ): Promise<SupportThreadDetail> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("postSupportMessageByBooking requires an access token");
      const res = await fetchImpl(
        `${base}/v1/support/threads/by-booking/${encodeURIComponent(bookingId)}/messages`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      if (!res.ok) throw new Error(`postSupportMessageByBooking failed: ${res.status}`);
      return (await res.json()) as SupportThreadDetail;
    },
    async listStaffSupportThreads(): Promise<SupportThreadList> {
      if (!options.accessToken) throw new Error("listStaffSupportThreads requires an access token");
      const res = await fetchImpl(`${base}/v1/admin/support/threads`, {
        cache: "no-store",
        headers: { Authorization: `Bearer ${options.accessToken}` },
      });
      if (!res.ok) throw new Error(`listStaffSupportThreads failed: ${res.status}`);
      return (await res.json()) as SupportThreadList;
    },
    async getStaffSupportThread(threadId: string): Promise<SupportThreadDetail> {
      if (!options.accessToken) throw new Error("getStaffSupportThread requires an access token");
      const res = await fetchImpl(
        `${base}/v1/admin/support/threads/${encodeURIComponent(threadId)}`,
        {
          cache: "no-store",
          headers: { Authorization: `Bearer ${options.accessToken}` },
        },
      );
      if (!res.ok) throw new Error(`getStaffSupportThread failed: ${res.status}`);
      return (await res.json()) as SupportThreadDetail;
    },
    async postStaffSupportMessage(
      threadId: string,
      body: PostSupportMessageRequest,
    ): Promise<SupportThreadDetail> {
      if (!options.accessToken) throw new Error("postStaffSupportMessage requires an access token");
      const res = await fetchImpl(
        `${base}/v1/admin/support/threads/${encodeURIComponent(threadId)}/messages`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${options.accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(body),
        },
      );
      if (!res.ok) throw new Error(`postStaffSupportMessage failed: ${res.status}`);
      return (await res.json()) as SupportThreadDetail;
    },
    async listStaffTripRequests(id?: string): Promise<StaffTripRequestList> {
      if (!options.accessToken) throw new Error("listStaffTripRequests requires an access token");
      const query = id ? `?id=${encodeURIComponent(id)}` : "";
      const res = await fetchImpl(`${base}/v1/admin/trips/requests${query}`, {
        cache: "no-store",
        headers: { Authorization: `Bearer ${options.accessToken}` },
      });
      if (!res.ok) throw new Error(`listStaffTripRequests failed: ${res.status}`);
      return (await res.json()) as StaffTripRequestList;
    },
    async getStaffTripRequest(id: string): Promise<StaffTripRequest> {
      if (!options.accessToken) throw new Error("getStaffTripRequest requires an access token");
      const res = await fetchImpl(
        `${base}/v1/admin/trips/requests/${encodeURIComponent(id)}`,
        {
          cache: "no-store",
          headers: { Authorization: `Bearer ${options.accessToken}` },
        },
      );
      if (!res.ok) throw new Error(`getStaffTripRequest failed: ${res.status}`);
      return (await res.json()) as StaffTripRequest;
    },
    async updateStaffTripRequest(
      id: string,
      body: UpdateTripRequestRequest,
      accessToken?: string,
    ): Promise<StaffTripRequest> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("updateStaffTripRequest requires an access token");
      const res = await fetchImpl(`${base}/v1/admin/trips/requests/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(`updateStaffTripRequest failed: ${res.status}`);
      return (await res.json()) as StaffTripRequest;
    },
    async listTripRequests(accessToken?: string): Promise<TripRequestList> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("listTripRequests requires an access token");
      const res = await fetchImpl(`${base}/v1/trips/requests`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`listTripRequests failed: ${res.status}`);
      return (await res.json()) as TripRequestList;
    },
    async getTripRequest(id: string, accessToken?: string): Promise<TripRequest> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("getTripRequest requires an access token");
      const res = await fetchImpl(`${base}/v1/trips/requests/${encodeURIComponent(id)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`getTripRequest failed: ${res.status}`);
      return (await res.json()) as TripRequest;
    },
    async createTripRequest(
      body: CreateTripRequestRequest,
      accessToken?: string,
    ): Promise<TripRequest> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("createTripRequest requires an access token");
      const res = await fetchImpl(`${base}/v1/trips/requests`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(`createTripRequest failed: ${res.status}`);
      return (await res.json()) as TripRequest;
    },
    async createTripDraftQuote(
      id: string,
      accessToken?: string,
      expectedConstraints?: Record<string, unknown>,
    ): Promise<TripDraftQuote> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("createTripDraftQuote requires an access token");
      const res = await fetchImpl(`${base}/v1/trips/drafts/${encodeURIComponent(id)}/quote`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          ...(expectedConstraints === undefined ? {} : { "Content-Type": "application/json" }),
        },
        body: expectedConstraints === undefined ? undefined : JSON.stringify({ expectedConstraints }),
      });
      if (!res.ok) throw new Error(`createTripDraftQuote failed: ${res.status}`);
      return (await res.json()) as TripDraftQuote;
    },
    async getTripDraftQuote(id: string, accessToken?: string): Promise<TripDraftQuote> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("getTripDraftQuote requires an access token");
      const res = await fetchImpl(`${base}/v1/trips/drafts/${encodeURIComponent(id)}/quote`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`getTripDraftQuote failed: ${res.status}`);
      return (await res.json()) as TripDraftQuote;
    },
    async updateTripDraft(
      id: string,
      body: UpdateTripDraftRequest,
      accessToken?: string,
    ): Promise<TripDraft> {
      const token = accessToken ?? options.accessToken;
      if (!token) throw new Error("updateTripDraft requires an access token");
      return sendJson<TripDraft>(`/v1/trips/drafts/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
    },
    async listDestinations(params?: {
      country?: string;
      featured?: boolean;
      q?: string;
      limit?: number;
      offset?: number;
    }): Promise<DestinationListResponse> {
      return getJson<DestinationListResponse>(
        `/v1/destinations${qs({
          country: params?.country,
          featured: params?.featured,
          q: params?.q,
          limit: params?.limit,
          offset: params?.offset,
        })}`,
      );
    },
    async getDestination(slug: string): Promise<DestinationPublic> {
      return getJson<DestinationPublic>(`/v1/destinations/${encodeURIComponent(slug)}`);
    },
    async listCatalogPlaces(params?: {
      country?: string;
      city?: string;
      area?: string;
      destinationSlug?: string;
      category?: string;
      subcategory?: string;
      minRating?: number;
      priceLevel?: number;
      tag?: string;
      featured?: boolean;
      q?: string;
      sort?: "name" | "rating" | "updated";
      limit?: number;
      offset?: number;
    }): Promise<PlaceListResponse> {
      return getJson<PlaceListResponse>(
        `/v1/catalog/places${qs({
          country: params?.country,
          city: params?.city,
          area: params?.area,
          destinationSlug: params?.destinationSlug,
          category: params?.category,
          subcategory: params?.subcategory,
          minRating: params?.minRating,
          priceLevel: params?.priceLevel,
          tag: params?.tag,
          featured: params?.featured,
          q: params?.q,
          sort: params?.sort,
          limit: params?.limit,
          offset: params?.offset,
        })}`,
      );
    },
    async getCatalogPlace(slug: string): Promise<PlacePublic> {
      return getJson<PlacePublic>(`/v1/catalog/places/${encodeURIComponent(slug)}`);
    },
    async listCatalogCategories(): Promise<CategoryListResponse> {
      return getJson<CategoryListResponse>("/v1/catalog/categories");
    },
    async listCatalogTags(): Promise<TagListResponse> {
      return getJson<TagListResponse>("/v1/catalog/tags");
    },
    async listGeoCountries(params?: {
      active?: boolean;
      q?: string;
      limit?: number;
      offset?: number;
      includeMedia?: boolean;
      platform?: "web" | "mobile";
    }): Promise<GeoCountryListResponse> {
      return getJson<GeoCountryListResponse>(
        `/v1/geo/countries${qs({
          active: params?.active,
          q: params?.q,
          limit: params?.limit,
          offset: params?.offset,
          includeMedia: params?.includeMedia,
          platform: params?.platform,
        })}`,
      );
    },
    async getGeoCountry(
      code: string,
      params?: { platform?: "web" | "mobile" },
    ): Promise<GeoCountry> {
      return getJson<GeoCountry>(
        `/v1/geo/countries/${encodeURIComponent(code)}${qs({
          platform: params?.platform,
        })}`,
      );
    },
    async listGeoCities(params?: {
      country?: string;
      q?: string;
      limit?: number;
      offset?: number;
    }): Promise<GeoCityListResponse> {
      return getJson<GeoCityListResponse>(
        `/v1/geo/cities${qs({
          country: params?.country,
          q: params?.q,
          limit: params?.limit,
          offset: params?.offset,
        })}`,
      );
    },
    async listPackages(): Promise<PackagePublicListResponse> {
      return getJson<PackagePublicListResponse>("/v1/packages");
    },
    async getPackage(slug: string): Promise<PackagePublic> {
      return getJson<PackagePublic>(`/v1/packages/${encodeURIComponent(slug)}`);
    },
    async adminListPackages(): Promise<PackageAdminListResponse> {
      if (!options.accessToken) throw new Error("adminListPackages requires an access token");
      const res = await fetchImpl(`${base}/v1/admin/packages`, {
        cache: "no-store",
        headers: { Authorization: `Bearer ${options.accessToken}` },
      });
      if (!res.ok) throw new Error(`adminListPackages failed: ${res.status}`);
      return (await res.json()) as PackageAdminListResponse;
    },
    async adminGetPackage(id: string): Promise<PackageAdmin> {
      if (!options.accessToken) throw new Error("adminGetPackage requires an access token");
      const res = await fetchImpl(`${base}/v1/admin/packages/${encodeURIComponent(id)}`, {
        cache: "no-store",
        headers: { Authorization: `Bearer ${options.accessToken}` },
      });
      if (!res.ok) throw new Error(`adminGetPackage failed: ${res.status}`);
      return (await res.json()) as PackageAdmin;
    },
    async adminCreatePackage(body: CreatePackageRequest): Promise<PackageAdmin> {
      if (!options.accessToken) throw new Error("adminCreatePackage requires an access token");
      const res = await fetchImpl(`${base}/v1/admin/packages`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${options.accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(`adminCreatePackage failed: ${res.status}`);
      return (await res.json()) as PackageAdmin;
    },
    async adminUpdatePackage(id: string, body: UpdatePackageRequest): Promise<PackageAdmin> {
      if (!options.accessToken) throw new Error("adminUpdatePackage requires an access token");
      const res = await fetchImpl(`${base}/v1/admin/packages/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${options.accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(`adminUpdatePackage failed: ${res.status}`);
      return (await res.json()) as PackageAdmin;
    },
    async adminUnpublishPackage(id: string): Promise<PackageAdmin> {
      if (!options.accessToken) throw new Error("adminUnpublishPackage requires an access token");
      const res = await fetchImpl(
        `${base}/v1/admin/packages/${encodeURIComponent(id)}/unpublish`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${options.accessToken}` },
        },
      );
      if (!res.ok) throw new Error(`adminUnpublishPackage failed: ${res.status}`);
      return (await res.json()) as PackageAdmin;
    },
    async adminPublishPackage(id: string): Promise<PackageAdmin> {
      if (!options.accessToken) throw new Error("adminPublishPackage requires an access token");
      const res = await fetchImpl(
        `${base}/v1/admin/packages/${encodeURIComponent(id)}/publish`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${options.accessToken}` },
        },
      );
      if (!res.ok) throw new Error(`adminPublishPackage failed: ${res.status}`);
      return (await res.json()) as PackageAdmin;
    },
    async adminUploadPackageCover(
      id: string,
      input: {
        file: Blob;
        altTextEn: string;
        altTextAr?: string;
        fileName?: string;
      },
    ): Promise<PackageAdmin> {
      const form = new FormData();
      form.append("file", input.file, input.fileName ?? "cover");
      form.append("altTextEn", input.altTextEn);
      if (input.altTextAr !== undefined) {
        form.append("altTextAr", input.altTextAr);
      }
      const headers = new Headers();
      if (options.accessToken) {
        headers.set("Authorization", `Bearer ${options.accessToken}`);
      }
      const path = `/v1/admin/packages/${encodeURIComponent(id)}/cover`;
      const res = await fetchImpl(`${base}${path}`, {
        method: "POST",
        headers,
        body: form,
      });
      if (!res.ok) throw new Error(`${path} failed: ${res.status}`);
      return (await res.json()) as PackageAdmin;
    },
    async adminUpdatePackageCoverAlt(
      id: string,
      body: UpdatePackageCoverAltRequest,
    ): Promise<PackageAdmin> {
      return sendJson<PackageAdmin>(
        `/v1/admin/packages/${encodeURIComponent(id)}/cover`,
        { method: "PATCH", body: JSON.stringify(body) },
      );
    },
    async adminDeletePackageCover(id: string): Promise<PackageAdmin> {
      const headers = new Headers();
      if (options.accessToken) {
        headers.set("Authorization", `Bearer ${options.accessToken}`);
      }
      const path = `/v1/admin/packages/${encodeURIComponent(id)}/cover`;
      const res = await fetchImpl(`${base}${path}`, { method: "DELETE", headers });
      if (!res.ok) throw new Error(`${path} failed: ${res.status}`);
      return (await res.json()) as PackageAdmin;
    },
    async adminListCatalogDestinations(params?: {
      q?: string;
      country?: string;
      featured?: boolean;
      lifecycleStatus?: LifecycleStatus;
      parentId?: string;
      topLevelOnly?: boolean;
      limit?: number;
      offset?: number;
    }): Promise<DestinationAdminListResponse> {
      return getJson<DestinationAdminListResponse>(
        `/v1/admin/catalog/destinations${qs({
          q: params?.q,
          country: params?.country,
          featured: params?.featured,
          lifecycleStatus: params?.lifecycleStatus,
          parentId: params?.parentId,
          topLevelOnly: params?.topLevelOnly,
          limit: params?.limit,
          offset: params?.offset,
        })}`,
      );
    },
    async adminGetCatalogDestination(id: string): Promise<DestinationAdmin> {
      return getJson<DestinationAdmin>(
        `/v1/admin/catalog/destinations/${encodeURIComponent(id)}`,
      );
    },
    async adminCreateCatalogDestination(
      body: CreateDestinationRequest,
    ): Promise<DestinationAdmin> {
      return sendJson<DestinationAdmin>("/v1/admin/catalog/destinations", {
        method: "POST",
        body: JSON.stringify(body),
      });
    },
    async adminUpdateCatalogDestination(
      id: string,
      body: UpdateDestinationRequest,
    ): Promise<DestinationAdmin> {
      return sendJson<DestinationAdmin>(
        `/v1/admin/catalog/destinations/${encodeURIComponent(id)}`,
        { method: "PATCH", body: JSON.stringify(body) },
      );
    },
    async adminTransitionCatalogDestination(
      id: string,
      body: LifecycleTransitionRequest,
    ): Promise<DestinationAdmin> {
      return sendJson<DestinationAdmin>(
        `/v1/admin/catalog/destinations/${encodeURIComponent(id)}/transition`,
        { method: "POST", body: JSON.stringify(body) },
      );
    },
    async adminReplaceCatalogDestinationTags(
      id: string,
      body: ReplaceDestinationTagsRequest,
    ): Promise<DestinationAdmin> {
      return sendJson<DestinationAdmin>(
        `/v1/admin/catalog/destinations/${encodeURIComponent(id)}/tags`,
        { method: "PUT", body: JSON.stringify(body) },
      );
    },
    async adminUploadDestinationCover(
      id: string,
      input: {
        file: Blob;
        altTextEn: string;
        altTextAr?: string;
        fileName?: string;
      },
    ): Promise<DestinationAdmin> {
      const form = new FormData();
      form.append("file", input.file, input.fileName ?? "cover");
      form.append("altTextEn", input.altTextEn);
      if (input.altTextAr !== undefined) {
        form.append("altTextAr", input.altTextAr);
      }
      const headers = new Headers();
      if (options.accessToken) {
        headers.set("Authorization", `Bearer ${options.accessToken}`);
      }
      const path = `/v1/admin/catalog/destinations/${encodeURIComponent(id)}/cover`;
      const res = await fetchImpl(`${base}${path}`, {
        method: "POST",
        headers,
        body: form,
      });
      if (!res.ok) throw new Error(`${path} failed: ${res.status}`);
      return (await res.json()) as DestinationAdmin;
    },
    async adminUpdateDestinationCoverAlt(
      id: string,
      body: UpdateDestinationCoverAltRequest,
    ): Promise<DestinationAdmin> {
      return sendJson<DestinationAdmin>(
        `/v1/admin/catalog/destinations/${encodeURIComponent(id)}/cover`,
        { method: "PATCH", body: JSON.stringify(body) },
      );
    },
    async adminDeleteDestinationCover(id: string): Promise<DestinationAdmin> {
      const headers = new Headers();
      if (options.accessToken) {
        headers.set("Authorization", `Bearer ${options.accessToken}`);
      }
      const path = `/v1/admin/catalog/destinations/${encodeURIComponent(id)}/cover`;
      const res = await fetchImpl(`${base}${path}`, { method: "DELETE", headers });
      if (!res.ok) throw new Error(`${path} failed: ${res.status}`);
      return (await res.json()) as DestinationAdmin;
    },
    async adminListCatalogCountries(params?: {
      active?: boolean;
      q?: string;
      limit?: number;
      offset?: number;
    }): Promise<GeoCountryListResponse> {
      return getJson<GeoCountryListResponse>(
        `/v1/admin/catalog/countries${qs({
          active: params?.active,
          q: params?.q,
          limit: params?.limit,
          offset: params?.offset,
        })}`,
      );
    },
    async adminGetCatalogCountry(code: string): Promise<CountryAdmin> {
      return getJson<CountryAdmin>(
        `/v1/admin/catalog/countries/${encodeURIComponent(code)}`,
      );
    },
    async adminUploadCountryMedia(
      code: string,
      role: CountryMediaRole,
      input: {
        file: Blob;
        altTextEn: string;
        altTextAr?: string;
        attribution?: string;
        sourceUrl?: string;
        fileName?: string;
        platform?: CountryMediaPlatform;
      },
    ): Promise<CountryAdmin> {
      const form = new FormData();
      form.append("file", input.file, input.fileName ?? "cover");
      form.append("altTextEn", input.altTextEn);
      if (input.altTextAr !== undefined) form.append("altTextAr", input.altTextAr);
      if (input.attribution !== undefined) {
        form.append("attribution", input.attribution);
      }
      if (input.sourceUrl !== undefined) form.append("sourceUrl", input.sourceUrl);
      const headers = new Headers();
      if (options.accessToken) {
        headers.set("Authorization", `Bearer ${options.accessToken}`);
      }
      const path = `/v1/admin/catalog/countries/${encodeURIComponent(code)}/media/${encodeURIComponent(role)}${qs({
        platform: input.platform,
      })}`;
      const res = await fetchImpl(`${base}${path}`, {
        method: "POST",
        headers,
        body: form,
      });
      if (!res.ok) throw new Error(`${path} failed: ${res.status}`);
      return (await res.json()) as CountryAdmin;
    },
    async adminUpdateCountryMediaMetadata(
      code: string,
      role: CountryMediaRole,
      body: UpdateCountryMediaMetadataRequest,
      params?: { platform?: CountryMediaPlatform },
    ): Promise<CountryAdmin> {
      return sendJson<CountryAdmin>(
        `/v1/admin/catalog/countries/${encodeURIComponent(code)}/media/${encodeURIComponent(role)}${qs({
          platform: params?.platform,
        })}`,
        { method: "PATCH", body: JSON.stringify(body) },
      );
    },
    async adminDeleteCountryMedia(
      code: string,
      role: CountryMediaRole,
      params?: { platform?: CountryMediaPlatform },
    ): Promise<CountryAdmin> {
      const headers = new Headers();
      if (options.accessToken) {
        headers.set("Authorization", `Bearer ${options.accessToken}`);
      }
      const path = `/v1/admin/catalog/countries/${encodeURIComponent(code)}/media/${encodeURIComponent(role)}${qs({
        platform: params?.platform,
      })}`;
      const res = await fetchImpl(`${base}${path}`, { method: "DELETE", headers });
      if (!res.ok) throw new Error(`${path} failed: ${res.status}`);
      return (await res.json()) as CountryAdmin;
    },
    async adminListAuditEvents(params: {
      entityType: string;
      entityId: string;
      limit?: number;
      offset?: number;
    }): Promise<AuditEventListResponse> {
      return getJson<AuditEventListResponse>(
        `/v1/admin/audit-events${qs({
          entityType: params.entityType,
          entityId: params.entityId,
          limit: params.limit,
          offset: params.offset,
        })}`,
      );
    },
    async adminExportBaliCatalogIdentity(): Promise<BaliCatalogIdentityExport> {
      return getJson<BaliCatalogIdentityExport>(
        "/v1/admin/catalog/exports/bali-identity",
      );
    },
    async adminListCatalogPlaces(params?: {
      category?: string;
      q?: string;
      limit?: number;
      offset?: number;
    }): Promise<PlaceListResponse> {
      return getJson<PlaceListResponse>(
        `/v1/admin/catalog/places${qs({
          category: params?.category,
          q: params?.q,
          limit: params?.limit,
          offset: params?.offset,
        })}`,
      );
    },
    async adminCreateCatalogPlace(body: CreatePlaceRequest): Promise<PlaceAdminSummary> {
      return sendJson<PlaceAdminSummary>("/v1/admin/catalog/places", {
        method: "POST",
        body: JSON.stringify(body),
      });
    },
    async adminGetCatalogPlace(id: string): Promise<PlaceAdmin> {
      return getJson<PlaceAdmin>(
        `/v1/admin/catalog/places/${encodeURIComponent(id)}`,
      );
    },
    async adminUploadPlaceCover(
      id: string,
      input: {
        file: Blob;
        altTextEn: string;
        altTextAr?: string;
        fileName?: string;
      },
    ): Promise<PlaceAdmin> {
      const form = new FormData();
      form.append("file", input.file, input.fileName ?? "cover");
      form.append("altTextEn", input.altTextEn);
      if (input.altTextAr !== undefined) {
        form.append("altTextAr", input.altTextAr);
      }
      const headers = new Headers();
      if (options.accessToken) {
        headers.set("Authorization", `Bearer ${options.accessToken}`);
      }
      const path = `/v1/admin/catalog/places/${encodeURIComponent(id)}/cover`;
      const res = await fetchImpl(`${base}${path}`, {
        method: "POST",
        headers,
        body: form,
      });
      if (!res.ok) throw new Error(`${path} failed: ${res.status}`);
      return (await res.json()) as PlaceAdmin;
    },
    async adminUpdatePlaceCoverAlt(
      id: string,
      body: UpdatePlaceCoverAltRequest,
    ): Promise<PlaceAdmin> {
      return sendJson<PlaceAdmin>(
        `/v1/admin/catalog/places/${encodeURIComponent(id)}/cover`,
        { method: "PATCH", body: JSON.stringify(body) },
      );
    },
    async adminDeletePlaceCover(id: string): Promise<PlaceAdmin> {
      const headers = new Headers();
      if (options.accessToken) {
        headers.set("Authorization", `Bearer ${options.accessToken}`);
      }
      const path = `/v1/admin/catalog/places/${encodeURIComponent(id)}/cover`;
      const res = await fetchImpl(`${base}${path}`, { method: "DELETE", headers });
      if (!res.ok) throw new Error(`${path} failed: ${res.status}`);
      return (await res.json()) as PlaceAdmin;
    },
    async adminTransitionCatalogPlace(
      id: string,
      body: LifecycleTransitionRequest,
    ): Promise<PlaceAdminSummary> {
      return sendJson<PlaceAdminSummary>(
        `/v1/admin/catalog/places/${encodeURIComponent(id)}/transition`,
        { method: "POST", body: JSON.stringify(body) },
      );
    },
    async adminImportCatalog(body: CatalogImportRequest): Promise<CatalogImportResult> {
      return sendJson<CatalogImportResult>("/v1/admin/catalog/import", {
        method: "POST",
        body: JSON.stringify(body),
      });
    },
    async adminListCatalogImportRuns(params?: {
      status?: CatalogImportRunStatus;
      dryRun?: boolean;
      sourceLabel?: string;
      limit?: number;
      offset?: number;
    }): Promise<CatalogImportRunListResponse> {
      return getJson<CatalogImportRunListResponse>(
        `/v1/admin/catalog/import-runs${qs({
          status: params?.status,
          dryRun: params?.dryRun,
          sourceLabel: params?.sourceLabel,
          limit: params?.limit,
          offset: params?.offset,
        })}`,
      );
    },
    async adminGetCatalogImportRun(id: string): Promise<CatalogImportRunDetail> {
      return getJson<CatalogImportRunDetail>(
        `/v1/admin/catalog/import-runs/${encodeURIComponent(id)}`,
      );
    },
    async adminGetCatalogIntakeCsvTemplate(): Promise<ArrayBuffer> {
      if (!options.accessToken) {
        throw new Error("adminGetCatalogIntakeCsvTemplate requires an access token");
      }
      const res = await fetchImpl(`${base}/v1/admin/catalog/intake/templates/csv`, {
        method: "GET",
        headers: { Authorization: `Bearer ${options.accessToken}` },
      });
      if (!res.ok) throw new Error(`/v1/admin/catalog/intake/templates/csv failed: ${res.status}`);
      return res.arrayBuffer();
    },
    async adminGetCatalogIntakeXlsxTemplate(): Promise<ArrayBuffer> {
      if (!options.accessToken) {
        throw new Error("adminGetCatalogIntakeXlsxTemplate requires an access token");
      }
      const res = await fetchImpl(`${base}/v1/admin/catalog/intake/templates/xlsx`, {
        method: "GET",
        headers: { Authorization: `Bearer ${options.accessToken}` },
      });
      if (!res.ok) throw new Error(`/v1/admin/catalog/intake/templates/xlsx failed: ${res.status}`);
      return res.arrayBuffer();
    },
    async adminDryRunCatalogIntake(formData: FormData): Promise<CatalogIntakeDryRunResult> {
      const res = await fetchImpl(`${base}/v1/admin/catalog/intake/dry-run`, {
        method: "POST",
        headers: {
          ...(options.accessToken
            ? { Authorization: `Bearer ${options.accessToken}` }
            : {}),
        },
        body: formData,
      });
      if (!res.ok) {
        throw new Error(`/v1/admin/catalog/intake/dry-run failed: ${res.status}`);
      }
      return (await res.json()) as CatalogIntakeDryRunResult;
    },
    async adminGetCatalogIntakeBatch(batchId: string): Promise<CatalogIntakeBatchDetail> {
      return getJson<CatalogIntakeBatchDetail>(
        `/v1/admin/catalog/intake/batches/${encodeURIComponent(batchId)}`,
      );
    },
    async adminApplyCatalogIntakeBatch(
      batchId: string,
      body: CatalogIntakeApplyRequest = {},
    ): Promise<CatalogIntakeApplyResult> {
      return sendJson<CatalogIntakeApplyResult>(
        `/v1/admin/catalog/intake/batches/${encodeURIComponent(batchId)}/apply`,
        { method: "POST", body: JSON.stringify(body) },
      );
    },
    async adminListEnrichmentPermissions(): Promise<{
      items: components["schemas"]["EnrichmentPermission"][];
    }> {
      return getJson<{ items: components["schemas"]["EnrichmentPermission"][] }>(
        `/v1/admin/catalog/enrichment/permissions`,
      );
    },
    async adminCreateEnrichmentPermission(
      body: components["schemas"]["CreateEnrichmentPermissionRequest"],
    ): Promise<components["schemas"]["EnrichmentPermission"]> {
      return sendJson<components["schemas"]["EnrichmentPermission"]>(
        `/v1/admin/catalog/enrichment/permissions`,
        { method: "POST", body: JSON.stringify(body) },
      );
    },
    async adminListEnrichmentExcerpts(
      id: string,
    ): Promise<{ items: components["schemas"]["EnrichmentExcerpt"][] }> {
      return getJson<{ items: components["schemas"]["EnrichmentExcerpt"][] }>(
        `/v1/admin/catalog/enrichment/permissions/${encodeURIComponent(id)}/excerpts`,
      );
    },
    async adminRevokeEnrichmentPermission(
      id: string,
    ): Promise<{ id: string }> {
      return sendJson<{ id: string }>(
        `/v1/admin/catalog/enrichment/permissions/${encodeURIComponent(id)}/revoke`,
        { method: "POST", body: "{}" },
      );
    },
    async adminCreateEnrichmentExcerpt(
      body: components["schemas"]["CreateEnrichmentExcerptRequest"],
    ): Promise<components["schemas"]["EnrichmentExcerpt"]> {
      return sendJson<components["schemas"]["EnrichmentExcerpt"]>(
        `/v1/admin/catalog/enrichment/excerpts`,
        { method: "POST", body: JSON.stringify(body) },
      );
    },
    async adminPurgeExpiredEnrichmentExcerpts(): Promise<{ purged: number }> {
      return sendJson<{ purged: number }>(
        `/v1/admin/catalog/enrichment/excerpts/purge-expired`,
        { method: "POST", body: "{}" },
      );
    },
    async adminStartEnrichmentJob(
      body: components["schemas"]["StartEnrichmentJobRequest"],
    ): Promise<components["schemas"]["EnrichmentJobReview"]> {
      return sendJson<components["schemas"]["EnrichmentJobReview"]>(
        `/v1/admin/catalog/enrichment/jobs`,
        { method: "POST", body: JSON.stringify(body) },
      );
    },
    async adminGetEnrichmentJob(
      id: string,
    ): Promise<components["schemas"]["EnrichmentJobReview"]> {
      return getJson<components["schemas"]["EnrichmentJobReview"]>(
        `/v1/admin/catalog/enrichment/jobs/${encodeURIComponent(id)}`,
      );
    },
    async adminRetryEnrichmentJob(
      id: string,
    ): Promise<components["schemas"]["EnrichmentJobReview"]> {
      return sendJson<components["schemas"]["EnrichmentJobReview"]>(
        `/v1/admin/catalog/enrichment/jobs/${encodeURIComponent(id)}/retry`,
        { method: "POST", body: "{}" },
      );
    },
  };
}
