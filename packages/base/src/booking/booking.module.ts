import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BookingAttempt } from './booking-attempt.entity';
import { BookingAttemptsRepository } from './booking-attempts.repository';
import { BookingCheck } from './booking-check.entity';
import { BookingChecksRepository } from './booking-checks.repository';
import { BookingRequestKeys } from './booking-request-keys';
import { BookingRequestOutcome } from './booking-request-outcome.entity';
import { BookingRequestOutcomesRepository } from './booking-request-outcomes.repository';
import { Booking } from './booking.entity';
import { BookingsRepository } from './bookings.repository';

@Module({
  imports: [TypeOrmModule.forFeature([Booking, BookingCheck, BookingAttempt, BookingRequestOutcome])],
  providers: [BookingRequestKeys, BookingsRepository, BookingChecksRepository, BookingAttemptsRepository, BookingRequestOutcomesRepository],
  exports: [TypeOrmModule, BookingRequestKeys, BookingsRepository, BookingChecksRepository, BookingAttemptsRepository, BookingRequestOutcomesRepository],
})
export class BookingModule {}
