# Traveler account deletion and privacy

## Traveler flow

Profile offers **Delete account** to a signed-in traveler. Confirming sends a request for that session’s user. The screen shows that HELM will review it. Submitting again returns the same request. Requesting deletion does not close access or immediately cancel a trip.

Profile also offers **Privacy policy** before and after sign-in. Set `HELM_PRIVACY_POLICY_URL` to HELM’s approved public HTTPS policy using a Flutter `--dart-define` in the release build. Without that URL, the link opens brief in-app privacy information. Use a real public policy URL for the store listing.

## Administrator flow

1. Review `GET /v1/admin/account-deletions`. It lists pending or processing references oldest first. The routes require an administrator or super-administrator session.
2. For an eligible account, call `POST /v1/admin/account-deletions/{userId}/fulfill` after staff review. The service blocks outstanding JWTs in HELM, removes the account and its dependent data in Postgres, then removes its Supabase Auth identity with the backend-only service credential.
3. A 409 leaves the request pending and the account unchanged. Refer booking, payment, or other protected records for approved retention and de-identification review. An issued quote also requires review.
4. A 503 during auth removal leaves the request in processing. Retry the same request. A confirmed missing Auth user allows completion. Completion records timestamps and the initiating administrator, and a repeated fulfillment returns the same status.

Confirm the privacy and retention policy, the owner and response timeline for the queue, and the published account-deletion request URL needed outside the app before store submission. Saved files or photos on the device are outside this server operation.
