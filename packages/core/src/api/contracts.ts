import type { Console } from './consoles';
import type { ProblemCode } from './problem-codes';
import type { Role } from './roles';

/** POST /api/v1/auth/sign-in request body. */
export interface SignInRequest {
  readonly email: string;
  readonly password: string;
  readonly console: Console;
}

export interface SessionUser {
  readonly id: string;
  readonly displayName: string;
  readonly role: Role;
}

/** POST /api/v1/auth/sign-in response body. Only the console's server sees accessToken. */
export interface SignInResponse {
  readonly accessToken: string;
  /** ISO 8601 instant. */
  readonly expiresAt: string;
  readonly user: SessionUser;
}

/** A feature planned for a later backlog item, shown as "Not built yet". */
export interface UpcomingFeature {
  readonly key: string;
  readonly label: string;
  /** Backlog key, e.g. AIM-2. */
  readonly item: string;
}

/** A feature the signed-in role can use now, shown as a link on the landing page. */
export interface AvailableFeature {
  readonly key: string;
  readonly label: string;
  /** Console-relative path, e.g. /cases. */
  readonly href: string;
}

/** GET /api/v1/backoffice/home and GET /api/v1/admin/home response body. */
export interface ConsoleHome {
  readonly user: SessionUser;
  readonly console: Console;
  /** Chosen by the server per role. */
  readonly available: readonly AvailableFeature[];
  readonly upcoming: readonly UpcomingFeature[];
}

export interface FieldError {
  readonly field: string;
  readonly message: string;
}

/** RFC 9457 problem details body with the API's extensions. */
export interface ProblemDetails {
  readonly type: string;
  readonly title: string;
  readonly status: number;
  readonly detail: string;
  readonly instance: string;
  readonly code: ProblemCode;
  readonly requestId: string;
  readonly errors?: readonly FieldError[];
  /** Only on DUPLICATE_OPEN_APPLICATION: the open case, so the console can link to it. */
  readonly openApplicationId?: string;
}
