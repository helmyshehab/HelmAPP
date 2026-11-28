"use client";

import Link from "next/link";
import { useRef, useState, useTransition, type FormEvent } from "react";
import type { SupportThreadDetail } from "@helm/api-client-ts";
import styles from "../destinations/destinations.module.css";
import { postStaffSupportReplyAction } from "../../app/(staff)/support-inbox/actions";

type SupportConversationProps = {
  thread: SupportThreadDetail;
};

function formatWhen(iso: string): string {
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

export function SupportConversation({ thread }: SupportConversationProps) {
  const [sentThread, setSentThread] = useState<SupportThreadDetail | null>(null);
  const attemptedReply = useRef<{ body: string; key: string } | null>(null);
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = body.trim();
    if (!trimmed) {
      setError("Enter a reply before sending.");
      return;
    }
    setError(null);
    startTransition(async () => {
      try {
        if (attemptedReply.current?.body !== trimmed) {
          const bytes = crypto.getRandomValues(new Uint8Array(16));
          const key = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
          attemptedReply.current = { body: trimmed, key };
        }
        const result = await postStaffSupportReplyAction({
          threadId: thread.id,
          body: trimmed,
          clientRequestKey: attemptedReply.current.key,
        });
        if (!result.ok) {
          setError(result.error);
          return;
        }
        attemptedReply.current = null;
        setBody("");
        setSentThread(result.thread);
      } catch {
        setError("Could not send that reply. Try again.");
      }
    });
  }

  return (
    <section className={styles.panel} aria-labelledby="support-thread-title">
      <header className={styles.panelHeader}>
        <div>
          <h2 id="support-thread-title" className={styles.panelTitle}>
            {thread.bookingTitle?.trim() || "Booking support"}
          </h2>
          <p className={styles.subtitle}>
            Booking reference <code>{thread.bookingReference}</code>
            {" · "}
            Traveler {thread.travelerLabel}
          </p>
        </div>
        <p>
          <Link className={styles.rowLink} href={`/demo-bookings?id=${thread.bookingId}`}>
            Open linked booking
          </Link>
        </p>
      </header>

      <ol className={styles.messageList}>
        {(sentThread ?? thread).messages.map((message) => (
          <li key={message.id} className={styles.messageItem}>
            <p className={styles.messageMeta}>
              <strong>{message.senderLabel}</strong>
              {" · "}
              <span>{message.senderRole === "staff" ? "Staff" : "Traveler"}</span>
              {" · "}
              <time dateTime={message.createdAt}>{formatWhen(message.createdAt)}</time>
            </p>
            <p className={styles.messageBody}>{message.body}</p>
          </li>
        ))}
      </ol>

      <form className={styles.formStack} onSubmit={onSubmit}>
        <label className={styles.field}>
          <span>Reply</span>
          <textarea
            className={styles.textarea}
            name="body"
            rows={4}
            maxLength={4000}
            value={body}
            onChange={(event) => setBody(event.target.value)}
            disabled={pending}
            required
          />
        </label>
        {error ? (
          <p role="alert" className={styles.errorBox}>
            {error}
          </p>
        ) : null}
        <button className={styles.button} type="submit" disabled={pending}>
          {pending ? "Sending…" : "Send reply"}
        </button>
      </form>
    </section>
  );
}
