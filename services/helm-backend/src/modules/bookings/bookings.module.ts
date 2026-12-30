import { Module, forwardRef } from '@nestjs/common';
import { PlannerModule } from '../planner/planner.module';
import {
  BookingSupportController,
  BookingSupportStaffController,
} from './booking-support.controller';
import { BookingSupportService } from './booking-support.service';
import { BreathtakingController } from './breathtaking.controller';
import { DemoTripBookingsController, DemoTripBookingStaffController } from './demo-trip-bookings.controller';
import { DemoTripBookingsService } from './demo-trip-bookings.service';
import { ManualHotelBookingsAdminController, ManualHotelChangeController } from './manual-hotel-bookings.controller';
import { ManualHotelBookingsService } from './manual-hotel-bookings.service';
import { StaffStayQuotesAdminController, StaffStayQuotesTravelerController } from './staff-stay-quotes.controller';
import { StaffStayQuotesService } from './staff-stay-quotes.service';
import { PhuketCheckoutController } from './phuket-checkout.controller';
import { PaymentRefundsAdminController } from './payment-refunds-admin.controller';
import { PaymentRefundsService } from './payment-refunds.service';
import { PhuketCheckoutService } from './phuket-checkout.service';
import { SupplierBookingsAdminController } from './supplier-bookings-admin.controller';
import { SupplierBookingsService } from './supplier-bookings.service';
import { ThailandStayCancellationService } from './thailand-stay-cancellation.service';

@Module({
  imports: [forwardRef(() => PlannerModule)],
  controllers: [
    DemoTripBookingsController,
    DemoTripBookingStaffController,
    BookingSupportController,
    BookingSupportStaffController,
    PhuketCheckoutController,
    BreathtakingController,
    SupplierBookingsAdminController,
    PaymentRefundsAdminController,
    ManualHotelBookingsAdminController,
    ManualHotelChangeController,
    StaffStayQuotesAdminController,
    StaffStayQuotesTravelerController,
  ],
  providers: [
    DemoTripBookingsService, BookingSupportService, PhuketCheckoutService, SupplierBookingsService, PaymentRefundsService,
    ManualHotelBookingsService,
    StaffStayQuotesService,
    ThailandStayCancellationService,
  ],
  exports: [DemoTripBookingsService, PhuketCheckoutService],
})
export class BookingsModule {}
