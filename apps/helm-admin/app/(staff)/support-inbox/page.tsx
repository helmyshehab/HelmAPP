import Link from "next/link";
import type { SupportThreadDetail, SupportThreadSummary } from "@helm/api-client-ts";
import { SupportConversation } from "../../../components/support/SupportConversation";
import styles from "../../../components/destinations/destinations.module.css";
import { createAuthedHelmClient } from "../../../lib/api/helm-client";
import { requireStaff } from "../../../lib/auth/require-staff";

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export const metadata = { title: "Support Inbox — Helm Admin" };

function preview(text: string | null | undefined): string {
  const value = text?.trim() ?? "";
  if (!value) return "No messages yet";
  return value.length > 120 ? `${value.slice(0, 117)}…` : value;
}

export default async function SupportInboxPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string | string[] }>;
}) {
  const { accessToken } = await requireStaff();
  const params = await searchParams;
  const id = typeof params.id === "string" ? params.id.trim() : "";
  let items: SupportThreadSummary[] = [];
  let detail: SupportThreadDetail | null = null;
  let error: string | null = null;

  if (Array.isArray(params.id) || (id && !uuid.test(id))) {
    error = "Enter a complete support conversation ID.";
  } else {
    try {
      const client = createAuthedHelmClient(accessToken);
      if (id) {
        detail = await client.getStaffSupportThread(id);
        items = [detail];
      } else {
        ({ items } = await client.listStaffSupportThreads());
      }
    } catch {
      error = id
        ? "Could not load that conversation. Try again."
        : "Could not load the support inbox. Try again.";
    }
  }

  return (
    <>
      <h1 className={styles.title}>Support Inbox</h1>
      <p className={styles.subtitle}>
        Booking-linked traveler messages. Conversations with unread traveler
        messages appear first. Open a thread to reply and jump to the booking.
      </p>
      <form className={styles.filters}>
        <label className={styles.field}>
          <span>Conversation ID</span>
          <input className={styles.input} name="id" defaultValue={id} />
        </label>
        <button className={styles.button} type="submit">
          Find conversation
        </button>
        {id ? <Link href="/support-inbox">All conversations</Link> : null}
      </form>
      {error ? (
        <p role="alert" className={styles.errorBox}>
          {error}
        </p>
      ) : items.length === 0 ? (
        <p className={styles.empty}>
          {id ? "No conversation matches that ID." : "No support conversations yet."}
        </p>
      ) : detail ? (
        <SupportConversation key={detail.id} thread={detail} />
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <caption>Support conversations</caption>
            <thead>
              <tr>
                <th scope="col">Conversation</th>
                <th scope="col">Traveler</th>
                <th scope="col">Unread</th>
                <th scope="col">Last message</th>
              </tr>
            </thead>
            <tbody>
              {items.map((thread) => (
                <tr key={thread.id}>
                  <td>
                    <Link
                      className={styles.rowLink}
                      href={`/support-inbox?id=${thread.id}`}
                    >
                      {thread.bookingTitle?.trim() || "Booking support"}{" "}
                      <code>{thread.bookingReference}</code>
                    </Link>
                    <div>{preview(thread.lastMessagePreview)}</div>
                  </td>
                  <td>{thread.travelerLabel}</td>
                  <td>{thread.staffHasUnread ? "Unread" : "Read"}</td>
                  <td>
                    {thread.lastMessageAt ? (
                      <time dateTime={thread.lastMessageAt}>{thread.lastMessageAt}</time>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
