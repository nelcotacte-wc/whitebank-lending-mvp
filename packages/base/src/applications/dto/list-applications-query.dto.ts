import {
  APPLICATION_LIST_VIEWS,
  type ApplicationListView,
  BOOKING_MESSAGES,
  MAX_PAGE_LIMIT,
  PAGINATION_MESSAGES,
  QueryNumber,
} from '@whitebank-lending-mvp/core';
import { IsIn, IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';

/**
 * Query of GET /api/v1/applications. `view` is optional: absent is the role's plain case list, and
 * `booking-exceptions` is the failed bookings and unpaid booked cases within it. `limit` (1 to 100) and `cursor`
 * (the id of the last case of the previous page) page the list (AIM-34); a repeated `cursor` arrives as an array
 * and fails `@IsUUID`. Any other value, and any other query parameter, is refused by the global pipe (422
 * VALIDATION_FAILED). Whether the cursor names a case of the caller's tenant is checked by the read service.
 */
export class ListApplicationsQueryDto {
  @IsOptional()
  @IsIn(APPLICATION_LIST_VIEWS, { message: BOOKING_MESSAGES.listViewInvalid })
  declare readonly view?: ApplicationListView;

  @IsOptional()
  @QueryNumber()
  @IsInt({ message: PAGINATION_MESSAGES.limitInvalid })
  @Min(1, { message: PAGINATION_MESSAGES.limitInvalid })
  @Max(MAX_PAGE_LIMIT, { message: PAGINATION_MESSAGES.limitInvalid })
  declare readonly limit?: number;

  @IsOptional()
  @IsUUID(undefined, { message: PAGINATION_MESSAGES.cursorInvalid })
  declare readonly cursor?: string;
}
