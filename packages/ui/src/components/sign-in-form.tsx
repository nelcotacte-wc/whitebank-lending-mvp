'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { ProblemCode } from '@whitebank-lending-mvp/core/api';
import { LoaderCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { cn } from '../lib/cn';
import { Alert } from '../primitives/alert';
import { Button } from '../primitives/button';
import { Card, CardContent, CardDescription, CardHeader } from '../primitives/card';
import { Input } from '../primitives/input';
import { Label } from '../primitives/label';
import { INLINE_LINK_CLASS } from '../primitives/link-class';
import { FieldErrorStatus } from './field-error-status';
import { PrototypeLabel } from './prototype-label';
import { type SignInFailure, type SignInFormValues, signInFormSchema } from '../sign-in-schema';

const UNEXPECTED_FAILURE_MESSAGE = 'Sign-in could not be completed. Try again shortly.';

/** The first http(s) address in a message, at the start or after a space, up to the next space. */
const WEB_ADDRESS = /(?<=^|\s)https?:\/\/\S+/i;

/**
 * From 640 px up the address wraps as a whole, before it, and is cut inside a word only when it is longer than the
 * line. Below that it can break anywhere, so a long address never overflows the card at phone width.
 */
const ADDRESS_WRAP_CLASS = 'sm:break-normal sm:wrap-anywhere';

/**
 * The message as shown. For a wrong-console refusal the address it names becomes a link inside the same
 * sentence, so the visible text does not change. Only an http or https address is linked, and a full stop that
 * ends the sentence stays outside the link. Anything else is plain text.
 */
function RefusalText({ message, code }: { readonly message: string; readonly code: string | undefined }) {
  const found = code === ProblemCode.ConsoleNotAllowed ? WEB_ADDRESS.exec(message) : null;
  if (found === null) {
    return <>{message}</>;
  }
  const address = found[0].replace(/\.$/, '');
  const start = found.index;
  return (
    <>
      {message.slice(0, start)}
      <a className={cn(INLINE_LINK_CLASS, ADDRESS_WRAP_CLASS)} href={address}>
        {address}
      </a>
      {message.slice(start + address.length)}
    </>
  );
}

function secondsText(seconds: number): string {
  return seconds === 1 ? '1 second' : `${seconds} seconds`;
}

interface Refusal {
  readonly message: string;
  readonly code?: string | undefined;
  readonly retryAfterSeconds?: number | undefined;
}

export interface SignInFormProps {
  /** "Staff console" or "Admin console". */
  readonly title: string;
  /**
   * The console's sign-in Server Action. On success it redirects, and Next.js then resolves the
   * call to `undefined` in the browser; only a failure carries a value.
   */
  readonly action: (values: SignInFormValues) => Promise<SignInFailure | undefined>;
  /** A fixed message about why the user is here, e.g. the session expired. */
  readonly notice?: string | undefined;
  /** Which kind of account the subtitle names: "staff" (default) or "admin". */
  readonly accountLabel?: 'staff' | 'admin' | undefined;
}

export function SignInForm({ title, action, notice, accountLabel = 'staff' }: SignInFormProps) {
  const [formError, setFormError] = useState<Refusal | undefined>(undefined);
  // Stays true after a successful sign-in, so the button stays disabled until the page changes.
  const [navigating, setNavigating] = useState(false);
  const submitRef = useRef<HTMLButtonElement>(null);
  const wasPending = useRef(false);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<SignInFormValues>({
    resolver: zodResolver(signInFormSchema),
    defaultValues: { email: '', password: '' },
  });

  const pending = isSubmitting || navigating;

  // A disabled button drops focus; give it back to the submit button when a failed attempt ends.
  useEffect(() => {
    if (wasPending.current && !pending && document.activeElement === document.body) {
      submitRef.current?.focus();
    }
    wasPending.current = pending;
  }, [pending]);

  async function submit(values: SignInFormValues): Promise<void> {
    setFormError(undefined);
    try {
      const failure = await action(values);
      if (failure === undefined) {
        setNavigating(true);
        return;
      }
      setFormError({ message: failure.message, code: failure.code, retryAfterSeconds: failure.retryAfterSeconds });
      for (const { field, message } of failure.fieldErrors) {
        if (field === 'email' || field === 'password') {
          setError(field, { message });
        }
      }
    } catch {
      setFormError({ message: UNEXPECTED_FAILURE_MESSAGE });
    }
  }

  return (
    <Card className="w-full max-w-md p-1 sm:p-2">
      <CardHeader className="items-start gap-2.5">
        <h1 className="font-display text-3xl font-bold leading-tight">{title}</h1>
        <PrototypeLabel />
        <CardDescription>Sign in with your WhiteBank {accountLabel} account.</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          noValidate
          className="flex flex-col gap-5"
          aria-label={`${title} sign-in`}
          onSubmit={(event) => void handleSubmit(submit)(event)}
        >
          <FieldErrorStatus count={(errors.email ? 1 : 0) + (errors.password ? 1 : 0)} />
          {notice ? <Alert>{notice}</Alert> : null}
          {formError ? (
            <Alert variant="destructive">
              {formError.retryAfterSeconds === undefined ? (
                <RefusalText message={formError.message} code={formError.code} />
              ) : (
                <>
                  <p>{formError.message}</p>
                  <p>Try again in {secondsText(formError.retryAfterSeconds)}.</p>
                </>
              )}
            </Alert>
          ) : null}

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="email" className="font-bold">Email</Label>
            <Input
              id="email"
              type="email"
              autoComplete="username"
              aria-invalid={errors.email ? true : undefined}
              aria-describedby={errors.email ? 'email-error' : undefined}
              {...register('email')}
            />
            {errors.email ? (
              <p id="email-error" className="text-sm font-bold text-destructive">
                {errors.email.message}
              </p>
            ) : null}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="password" className="font-bold">Password</Label>
            <Input
              id="password"
              type="password"
              autoComplete="current-password"
              aria-invalid={errors.password ? true : undefined}
              aria-describedby={errors.password ? 'password-error' : undefined}
              {...register('password')}
            />
            {errors.password ? (
              <p id="password-error" className="text-sm font-bold text-destructive">
                {errors.password.message}
              </p>
            ) : null}
          </div>

          <Button ref={submitRef} type="submit" disabled={pending}>
            {pending ? <LoaderCircle aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" /> : null}
            {pending ? 'Signing in…' : 'Sign in'}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
