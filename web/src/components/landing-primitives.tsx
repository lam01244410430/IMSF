import type { ComponentPropsWithoutRef, ReactNode } from 'react'
import * as AccordionPrimitive from '@radix-ui/react-accordion'
import { Slot } from '@radix-ui/react-slot'

// Adapted from https://ui.shadcn.com (MIT; see shadcn-LICENSE.md).
export function Button({
  asChild = false,
  variant = 'accent',
  className = '',
  ...props
}: ComponentPropsWithoutRef<'button'> & {
  asChild?: boolean
  variant?: 'accent' | 'link' | 'outline' | 'inverse'
}) {
  const Comp = asChild ? Slot : 'button'
  return <Comp className={`showcase-button showcase-button-${variant} ${className}`} {...props} />
}

export const Accordion = AccordionPrimitive.Root

export function AccordionItem({
  value,
  question,
  children,
}: { value: string; question: ReactNode; children: ReactNode }) {
  return (
    <AccordionPrimitive.Item value={value} className="showcase-faq-item">
      <AccordionPrimitive.Header>
        <AccordionPrimitive.Trigger className="showcase-faq-trigger">
          {question}
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
            <path d="m6 9 6 6 6-6" stroke="currentColor" strokeWidth="1.5" />
          </svg>
        </AccordionPrimitive.Trigger>
      </AccordionPrimitive.Header>
      <AccordionPrimitive.Content className="showcase-faq-content">
        <p>{children}</p>
      </AccordionPrimitive.Content>
    </AccordionPrimitive.Item>
  )
}
