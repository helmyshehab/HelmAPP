import { Inject, Injectable, Optional } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { AppException } from '../../common/errors/app.exception';
import {
  DRIZZLE,
  type DrizzleClient,
} from '../../infrastructure/adapters/drizzle/drizzle.client';

type DbExecutor = Pick<DrizzleClient, 'execute'>;

const MESSAGE_MAX = 4000;
const CLIENT_KEY_MIN = 8;
const CLIENT_KEY_MAX = 128;

export type SupportSenderRole = 'traveler' | 'staff';

export type SupportMessage = {
  id: string;
  threadId: string;
  senderUserId: string;
  senderRole: SupportSenderRole;
  senderLabel: string;
  body: string;
  createdAt: string;
};

export type SupportThreadSummary = {
  id: string;
  bookingId: string;
  bookingTitle: string | null;
  bookingReference: string;
  travelerUserId: string;
  travelerLabel: string;
  createdAt: string;
  updatedAt: string;
  lastMessageAt: string | null;
  lastMessagePreview: string | null;
  travelerHasUnread: boolean;
  staffHasUnread: boolean;
  messageCount: number;
};

export type SupportThreadDetail = SupportThreadSummary & {
  messages: SupportMessage[];
};

type ThreadRow = {
  id: string;
  booking_id: string;
  booking_title: string | null;
  traveler_user_id: string;
  traveler_email: string | null;
  created_at: string;
  updated_at: string;
  last_message_at: string | null;
  traveler_has_unread: boolean;
  staff_has_unread: boolean;
  message_count: string | number;
  last_message_preview: string | null;
};

type MessageRow = {
  id: string;
  thread_id: string;
  sender_user_id: string;
  sender_role: SupportSenderRole;
  sender_email: string | null;
  body: string;
  created_at: string;
};

function labelFromEmail(email: string | null | undefined, fallback: string): string {
  const trimmed = email?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : fallback;
}

function mapThread(row: ThreadRow): SupportThreadSummary {
  return {
    id: row.id,
    bookingId: row.booking_id,
    bookingTitle: row.booking_title,
    bookingReference: row.booking_id,
    travelerUserId: row.traveler_user_id,
    travelerLabel: labelFromEmail(row.traveler_email, 'Traveler'),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastMessageAt: row.last_message_at,
    lastMessagePreview: row.last_message_preview,
    travelerHasUnread: Boolean(row.traveler_has_unread),
    staffHasUnread: Boolean(row.staff_has_unread),
    messageCount: Number(row.message_count ?? 0),
  };
}

function mapMessage(row: MessageRow): SupportMessage {
  const fallback = row.sender_role === 'staff' ? 'Helm staff' : 'Traveler';
  return {
    id: row.id,
    threadId: row.thread_id,
    senderUserId: row.sender_user_id,
    senderRole: row.sender_role,
    senderLabel: labelFromEmail(row.sender_email, fallback),
    body: row.body,
    createdAt: row.created_at,
  };
}

function normalizeBody(raw: string): string {
  const body = raw.replace(/\r\n/g, '\n').trim();
  if (!body) {
    throw AppException.validation('Message body is required');
  }
  if (body.length > MESSAGE_MAX) {
    throw AppException.validation(`Message body must be at most ${MESSAGE_MAX} characters`);
  }
  return body;
}

function normalizeClientKey(raw: string): string {
  const key = raw.trim();
  if (key.length < CLIENT_KEY_MIN || key.length > CLIENT_KEY_MAX) {
    throw AppException.validation(
      `clientRequestKey must be between ${CLIENT_KEY_MIN} and ${CLIENT_KEY_MAX} characters`,
    );
  }
  return key;
}

const threadSelect = sql`
  t.id::text as id,
  t.booking_id::text as booking_id,
  b.title as booking_title,
  t.traveler_user_id::text as traveler_user_id,
  a.primary_email::text as traveler_email,
  t.created_at::text as created_at,
  t.updated_at::text as updated_at,
  t.last_message_at::text as last_message_at,
  t.traveler_has_unread,
  t.staff_has_unread,
  (
    select count(*)::text
    from bookings.support_messages m
    where m.thread_id = t.id
  ) as message_count,
  (
    select m.body
    from bookings.support_messages m
    where m.thread_id = t.id
    order by m.created_at desc, m.id desc
    limit 1
  ) as last_message_preview
`;

@Injectable()
export class BookingSupportService {
  constructor(
    @Optional() @Inject(DRIZZLE) private readonly db?: DrizzleClient,
  ) {}

  private requireDb(): DrizzleClient {
    if (!this.db) throw AppException.validation('Support inbox database is not configured');
    return this.db;
  }

  async listForTraveler(userId: string): Promise<{ items: SupportThreadSummary[] }> {
    const rows = await this.requireDb().execute<ThreadRow>(sql`
      select ${threadSelect}
      from bookings.support_threads t
      join bookings.demo_trip_bookings b on b.id = t.booking_id
      left join identity.user_accounts a on a.id = t.traveler_user_id
      where t.traveler_user_id = ${userId}::uuid
      order by
        t.traveler_has_unread desc,
        t.last_message_at desc nulls last,
        t.updated_at desc,
        t.id desc
    `);
    return { items: rows.map(mapThread) };
  }

  async listForStaff(): Promise<{ items: SupportThreadSummary[] }> {
    const rows = await this.requireDb().execute<ThreadRow>(sql`
      select ${threadSelect}
      from bookings.support_threads t
      join bookings.demo_trip_bookings b on b.id = t.booking_id
      left join identity.user_accounts a on a.id = t.traveler_user_id
      order by
        t.staff_has_unread desc,
        t.last_message_at desc nulls last,
        t.updated_at desc,
        t.id desc
    `);
    return { items: rows.map(mapThread) };
  }

  async getByBookingForTraveler(
    userId: string,
    bookingId: string,
  ): Promise<SupportThreadDetail> {
    await this.requireOwnedBooking(userId, bookingId);
    const thread = await this.findThreadByBooking(bookingId);
    if (!thread || thread.traveler_user_id !== userId) {
      throw AppException.notFound('Support conversation not found');
    }
    return this.getThreadDetail(thread.id, { markTravelerRead: true, travelerUserId: userId });
  }

  async getForTraveler(userId: string, threadId: string): Promise<SupportThreadDetail> {
    const thread = await this.requireThread(threadId);
    if (thread.traveler_user_id !== userId) {
      throw AppException.notFound('Support conversation not found');
    }
    return this.getThreadDetail(threadId, { markTravelerRead: true, travelerUserId: userId });
  }

  async getForStaff(threadId: string): Promise<SupportThreadDetail> {
    await this.requireThread(threadId);
    return this.getThreadDetail(threadId, { markStaffRead: true });
  }

  async postTravelerMessage(input: {
    userId: string;
    bookingId: string;
    body: string;
    clientRequestKey: string;
  }): Promise<SupportThreadDetail> {
    const body = normalizeBody(input.body);
    const clientRequestKey = normalizeClientKey(input.clientRequestKey);
    await this.requireOwnedBooking(input.userId, input.bookingId);

    return this.requireDb().transaction(async (tx) => {
      let thread = await this.findThreadByBooking(input.bookingId, tx);
      if (!thread) {
        const inserted = await tx.execute<{ id: string }>(sql`
          insert into bookings.support_threads (booking_id, traveler_user_id)
          values (${input.bookingId}::uuid, ${input.userId}::uuid)
          on conflict (booking_id) do nothing
          returning id::text as id
        `);
        if (inserted[0]) {
          thread = await this.requireThread(inserted[0].id, tx);
        } else {
          thread = await this.requireThreadByBooking(input.bookingId, tx);
        }
      }
      if (thread.traveler_user_id !== input.userId) {
        throw AppException.notFound('Support conversation not found');
      }

      await this.insertMessageIdempotent(tx, {
        threadId: thread.id,
        senderUserId: input.userId,
        senderRole: 'traveler',
        body,
        clientRequestKey,
        markStaffUnread: true,
        markTravelerRead: true,
      });

      return this.getThreadDetail(thread.id, {
        tx,
        markTravelerRead: true,
        travelerUserId: input.userId,
      });
    });
  }

  async postStaffMessage(input: {
    staffUserId: string;
    threadId: string;
    body: string;
    clientRequestKey: string;
  }): Promise<SupportThreadDetail> {
    const body = normalizeBody(input.body);
    const clientRequestKey = normalizeClientKey(input.clientRequestKey);
    await this.requireThread(input.threadId);

    return this.requireDb().transaction(async (tx) => {
      await this.insertMessageIdempotent(tx, {
        threadId: input.threadId,
        senderUserId: input.staffUserId,
        senderRole: 'staff',
        body,
        clientRequestKey,
        markTravelerUnread: true,
        markStaffRead: true,
      });
      return this.getThreadDetail(input.threadId, { tx, markStaffRead: true });
    });
  }

  private async insertMessageIdempotent(
    tx: DbExecutor,
    input: {
      threadId: string;
      senderUserId: string;
      senderRole: SupportSenderRole;
      body: string;
      clientRequestKey: string;
      markTravelerUnread?: boolean;
      markStaffUnread?: boolean;
      markTravelerRead?: boolean;
      markStaffRead?: boolean;
    },
  ): Promise<void> {
    const existing = await tx.execute<{ id: string }>(sql`
      select id::text as id
      from bookings.support_messages
      where thread_id = ${input.threadId}::uuid
        and sender_user_id = ${input.senderUserId}::uuid
        and client_request_key = ${input.clientRequestKey}
      limit 1
    `);
    if (existing[0]) return;

    try {
      await tx.execute(sql`
        insert into bookings.support_messages (
          thread_id, sender_user_id, sender_role, body, client_request_key
        ) values (
          ${input.threadId}::uuid,
          ${input.senderUserId}::uuid,
          ${input.senderRole},
          ${input.body},
          ${input.clientRequestKey}
        )
      `);
    } catch (err) {
      const code = typeof err === 'object' && err && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
      if (code !== '23505') throw err;
      return;
    }

    await tx.execute(sql`
      update bookings.support_threads
      set
        updated_at = clock_timestamp(),
        last_message_at = clock_timestamp(),
        traveler_has_unread = case
          when ${Boolean(input.markTravelerUnread)} then true
          when ${Boolean(input.markTravelerRead)} then false
          else traveler_has_unread
        end,
        staff_has_unread = case
          when ${Boolean(input.markStaffUnread)} then true
          when ${Boolean(input.markStaffRead)} then false
          else staff_has_unread
        end,
        traveler_last_read_at = case
          when ${Boolean(input.markTravelerRead)} then clock_timestamp()
          else traveler_last_read_at
        end,
        staff_last_read_at = case
          when ${Boolean(input.markStaffRead)} then clock_timestamp()
          else staff_last_read_at
        end
      where id = ${input.threadId}::uuid
    `);
  }

  private async getThreadDetail(
    threadId: string,
    opts: {
      tx?: DbExecutor;
      markTravelerRead?: boolean;
      markStaffRead?: boolean;
      travelerUserId?: string;
    } = {},
  ): Promise<SupportThreadDetail> {
    const db = opts.tx ?? this.requireDb();

    if (opts.markTravelerRead && opts.travelerUserId) {
      await db.execute(sql`
        update bookings.support_threads
        set traveler_has_unread = false,
            traveler_last_read_at = clock_timestamp(),
            updated_at = clock_timestamp()
        where id = ${threadId}::uuid
          and traveler_user_id = ${opts.travelerUserId}::uuid
      `);
    }
    if (opts.markStaffRead) {
      await db.execute(sql`
        update bookings.support_threads
        set staff_has_unread = false,
            staff_last_read_at = clock_timestamp(),
            updated_at = clock_timestamp()
        where id = ${threadId}::uuid
      `);
    }

    const threads = await db.execute<ThreadRow>(sql`
      select ${threadSelect}
      from bookings.support_threads t
      join bookings.demo_trip_bookings b on b.id = t.booking_id
      left join identity.user_accounts a on a.id = t.traveler_user_id
      where t.id = ${threadId}::uuid
      limit 1
    `);
    const thread = threads[0];
    if (!thread) throw AppException.notFound('Support conversation not found');

    const messages = await db.execute<MessageRow>(sql`
      select
        m.id::text as id,
        m.thread_id::text as thread_id,
        m.sender_user_id::text as sender_user_id,
        m.sender_role,
        a.primary_email::text as sender_email,
        m.body,
        m.created_at::text as created_at
      from bookings.support_messages m
      left join identity.user_accounts a on a.id = m.sender_user_id
      where m.thread_id = ${threadId}::uuid
      order by m.created_at asc, m.id asc
    `);

    return {
      ...mapThread(thread),
      messages: messages.map(mapMessage),
    };
  }

  private async requireOwnedBooking(userId: string, bookingId: string): Promise<void> {
    const rows = await this.requireDb().execute<{ id: string }>(sql`
      select id::text as id
      from bookings.demo_trip_bookings
      where id = ${bookingId}::uuid and user_id = ${userId}::uuid
      limit 1
    `);
    if (!rows[0]) throw AppException.notFound('Demo booking not found');
  }

  private async findThreadByBooking(
    bookingId: string,
    tx?: DbExecutor,
  ): Promise<ThreadRow | null> {
    const db = tx ?? this.requireDb();
    const rows = await db.execute<ThreadRow>(sql`
      select ${threadSelect}
      from bookings.support_threads t
      join bookings.demo_trip_bookings b on b.id = t.booking_id
      left join identity.user_accounts a on a.id = t.traveler_user_id
      where t.booking_id = ${bookingId}::uuid
      limit 1
    `);
    return rows[0] ?? null;
  }

  private async requireThreadByBooking(
    bookingId: string,
    tx?: DbExecutor,
  ): Promise<ThreadRow> {
    const thread = await this.findThreadByBooking(bookingId, tx);
    if (!thread) throw AppException.notFound('Support conversation not found');
    return thread;
  }

  private async requireThread(threadId: string, tx?: DbExecutor): Promise<ThreadRow> {
    const db = tx ?? this.requireDb();
    const rows = await db.execute<ThreadRow>(sql`
      select ${threadSelect}
      from bookings.support_threads t
      join bookings.demo_trip_bookings b on b.id = t.booking_id
      left join identity.user_accounts a on a.id = t.traveler_user_id
      where t.id = ${threadId}::uuid
      limit 1
    `);
    if (!rows[0]) throw AppException.notFound('Support conversation not found');
    return rows[0];
  }
}
