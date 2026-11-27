'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { LoaderCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Alert } from '../primitives/alert';
import { Button } from '../primitives/button';
import { Card, CardContent, CardDescription, CardHeader } from '../primitives/card';
import { Input } from '../primitives/input';
import { Label } from '../primitives/label';
import { PrototypeLabel } from './prototype-label';
import { type SignInFailure, type SignInFormValues, signInFormSchema } from '../sign-in-schema';

const UNEXPECTED_FAILURE_MESSAGE = 'Sign-in could not be completed. Try again shortly.';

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
}

export function SignInForm({ title, action, notice }: SignInFormProps) {
  const [formError, setFormError] = useState<string | undefined>(undefined);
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
      setFormError(failure.message);
      for (const { field, message } of failure.fieldErrors) {
        if (field === 'email' || field === 'password') {
          setError(field, { message });
        }
      }
    } catch {
      setFormError(UNEXPECTED_FAILURE_MESSAGE);
    }
  }

  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <h1 className="text-xl font-semibold leading-tight">{title}</h1>
        <PrototypeLabel />
        <CardDescription>Sign in with your WhiteBank staff account.</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          noValidate
          className="flex flex-col gap-4"
          aria-label={`${title} sign-in`}
          onSubmit={(event) => void handleSubmit(submit)(event)}
        >
          {notice ? <Alert>{notice}</Alert> : null}
          {formError ? <Alert variant="destructive">{formError}</Alert> : null}

          <div className="flex flex-col gap-2">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              type="email"
              autoComplete="username"
              aria-invalid={errors.email ? true : undefined}
              aria-describedby={errors.email ? 'email-error' : undefined}
              {...register('email')}
            />
            {errors.email ? (
              <p id="email-error" className="text-sm text-destructive">
                {errors.email.message}
              </p>
            ) : null}
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="password">Password</Label>
            <Input
              id="password"
              type="password"
              autoComplete="current-password"
              aria-invalid={errors.password ? true : undefined}
              aria-describedby={errors.password ? 'password-error' : undefined}
              {...register('password')}
            />
            {errors.password ? (
              <p id="password-error" className="text-sm text-destructive">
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
