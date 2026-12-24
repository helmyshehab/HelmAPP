import Link from "next/link";
import type { HotelBookingQueue } from "@helm/api-client-ts";
import styles from "../../../../components/destinations/destinations.module.css";
import { createAuthedHelmClient } from "../../../../lib/api/helm-client";
import { requireStaff } from "../../../../lib/auth/require-staff";
import { queueStatusLabels } from "../../../../lib/bookings/hotel-reservation-form";

export const metadata = { title: "Awaiting hotel booking — Helm Admin" };

export default async function HotelBookingQueuePage() {
  const { accessToken } = await requireStaff();
  let items: HotelBookingQueue["items"] = [];
  let error: string | null = null;
  try {
    ({ items } = await createAuthedHelmClient(accessToken).listHotelBookingQueue());
  } catch {
    error = "Could not load the hotel booking queue. Try again.";
  }

  return (
    <>
      <header className={styles.pageHeader}>
        <div>
          <p className={styles.kicker}>
            <Link href="/demo-bookings">Bookings</Link>
          </p>
          <h1 className={styles.title}>Awaiting hotel booking</h1>
          <p className={styles.subtitle}>
            Paid stays that Operations books with the hotel outside HELM. Record the reservation, attach the voucher,
            and confirm the stay. No supplier is contacted and no payment is taken here.
          </p>
        </div>
      </header>
      {error ? (
        <p role="alert" className={styles.errorBox}>{error}</p>
      ) : items.length === 0 ? (
        <p className={styles.empty}>No stays are waiting for a hotel booking.</p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <caption>Stays awaiting a hotel booking, oldest first</caption>
            <thead>
              <tr>
                <th scope="col">Stay</th>
                <th scope="col">Dates</th>
                <th scope="col">Guests</th>
                <th scope="col">Status</th>
                <th scope="col">Booked</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.serviceId}>
                  <td>
                    <Link className={styles.rowLink} href={`/demo-bookings/hotel-queue/${item.serviceId}`}>
                      {item.propertyName}
                    </Link>
                    <div className={styles.muted}>{item.title || "Bali stay"}</div>
                  </td>
                  <td>{item.checkIn} → {item.checkOut}</td>
                  <td>
                    {item.guests.adults} adults{item.guests.children ? `, ${item.guests.children} children` : ""}
                  </td>
                  <td>
                    <span className={`${styles.badge} ${styles.badgePending}`}>{queueStatusLabels[item.queueStatus]}</span>
                  </td>
                  <td>
                    <time dateTime={item.bookedAt}>{item.bookedAt.slice(0, 10)}</time>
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
