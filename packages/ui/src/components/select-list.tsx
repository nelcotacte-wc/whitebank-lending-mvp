'use client';

import * as SelectPrimitive from '@radix-ui/react-select';
import { forwardRef } from 'react';
import { cn } from '../lib/cn';
import { FIELD_CLASS } from '../primitives/field-class';

export interface SelectListOption {
  readonly value: string;
  readonly label: string;
}

export interface SelectListProps {
  readonly id?: string;
  /** In a form, Radix adds a hidden native select, named by this, so the form submits the chosen value. */
  readonly name?: string;
  readonly value?: string;
  readonly defaultValue?: string;
  readonly onValueChange?: (value: string) => void;
  readonly onBlur?: () => void;
  readonly options: readonly SelectListOption[];
  readonly placeholder: string;
  readonly required?: boolean;
  readonly disabled?: boolean;
  readonly 'aria-invalid'?: boolean | undefined;
  readonly 'aria-describedby'?: string | undefined;
  readonly className?: string;
}

function Chevron() {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 16 16" className="size-4 shrink-0 text-muted-foreground" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 6l4 4 4-4" />
    </svg>
  );
}

function Check() {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 8.5l3.5 3.5L13 4.5" />
    </svg>
  );
}

/**
 * A styled single-choice list in place of the operating system's own. The closed field looks like the other fields;
 * the open list is a card. The label names the trigger through its id, and the empty value shows the placeholder.
 */
export const SelectList = forwardRef<HTMLButtonElement, SelectListProps>(function SelectList(
  { id, name, value, defaultValue, onValueChange, onBlur, options, placeholder, required, disabled, className, ...aria },
  ref,
) {
  return (
    <SelectPrimitive.Root
      name={name}
      // The empty string means nothing is chosen, and shows the placeholder.
      value={value}
      defaultValue={defaultValue}
      onValueChange={onValueChange}
      required={required}
      disabled={disabled}
    >
      <SelectPrimitive.Trigger
        ref={ref}
        id={id}
        onBlur={onBlur}
        className={cn(FIELD_CLASS, 'flex items-center justify-between gap-2 text-left data-[placeholder]:text-muted-foreground', className)}
        {...aria}
      >
        <SelectPrimitive.Value placeholder={placeholder} />
        <SelectPrimitive.Icon asChild>
          <Chevron />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          position="popper"
          sideOffset={4}
          className="z-50 max-h-[min(20rem,var(--radix-select-content-available-height))] w-[var(--radix-select-trigger-width)] min-w-[12rem] overflow-hidden rounded-md border border-border bg-card text-foreground shadow-card"
        >
          <SelectPrimitive.Viewport className="p-1">
            {options.map((option) => (
              <SelectPrimitive.Item
                key={option.value}
                value={option.value}
                className="relative flex min-h-touch cursor-pointer select-none items-center rounded-sm py-2 pl-3 pr-9 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 data-[highlighted]:bg-muted data-[state=checked]:font-bold"
              >
                <SelectPrimitive.ItemText>{option.label}</SelectPrimitive.ItemText>
                <SelectPrimitive.ItemIndicator className="absolute right-3 inline-flex items-center text-accent-text">
                  <Check />
                </SelectPrimitive.ItemIndicator>
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
});
