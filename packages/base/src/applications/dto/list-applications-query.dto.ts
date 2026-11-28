import { APPLICATION_LIST_VIEWS, type ApplicationListView, BOOKING_MESSAGES } from '@whitebank-lending-mvp/core';
import { IsIn, IsOptional } from 'class-validator';

/**
 * Query of GET /api/v1/applications. `view` is optional: absent is the role's plain case list, and
 * `booking-exceptions` is the failed bookings and unpaid booked cases within it. Any other value, and any other
 * query parameter, is refused by the global pipe (422 VALIDATION_FAILED).
 */
export class ListApplicationsQueryDto {
  @IsOptional()
  @IsIn(APPLICATION_LIST_VIEWS, { message: BOOKING_MESSAGES.listViewInvalid })
  declare readonly view?: ApplicationListView;
}
