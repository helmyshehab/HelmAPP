import { Module } from '@nestjs/common';
import {
  BookingSupportController,
  BookingSupportStaffController,
} from './booking-support.controller';
import { BookingSupportService } from './booking-support.service';
import { DemoTripBookingsController, DemoTripBookingStaffController } from './demo-trip-bookings.controller';
import { DemoTripBookingsService } from './demo-trip-bookings.service';

@Module({
  controllers: [
    DemoTripBookingsController,
    DemoTripBookingStaffController,
    BookingSupportController,
    BookingSupportStaffController,
  ],
  providers: [DemoTripBookingsService, BookingSupportService],
})
export class BookingsModule {}
