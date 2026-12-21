'use client';

import { type KeyboardEvent, type MouseEvent, type ReactNode, type ToggleEvent, useId, useRef } from 'react';

interface Props {
  /** Content of the button that opens the menu. */
  trigger: ReactNode;
  /** Name of the button, if its content does not say it. */
  label?: string;
  className?: string;
  /** Side of the button that the menu lines up with. */
  align?: 'start' | 'end';
  width?: string;
  children: ReactNode;
}

const GAP = 4;
const EDGE = 8;

/**
 * A button with a small panel. The browser closes it on Escape or a click elsewhere, and gives the focus
 * back to the button. Arrow keys move between its links and buttons.
 */
export function Menu({ trigger, label, className = 'button', align = 'end', width = 'w-56', children }: Props) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  function place(event: ToggleEvent<HTMLDivElement>) {
    const element = panel.current;
    if (!element || !button.current) return;
    if (event.newState !== 'open') {
      delete element.dataset.placed;
      return;
    }
    const at = button.current.getBoundingClientRect();
    const size = element.getBoundingClientRect();
    const left = align === 'end' ? at.right - size.width : at.left;
    const below = at.bottom + GAP;
    const top = below + size.height + EDGE > window.innerHeight ? at.top - GAP - size.height : below;
    element.style.left = `${Math.max(EDGE, Math.min(left, window.innerWidth - size.width - EDGE))}px`;
    element.style.top = `${Math.max(EDGE, top)}px`;
    element.dataset.placed = '';
    element.querySelector<HTMLElement>('[data-autofocus]')?.focus();
  }

  function move(event: KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step || event.target instanceof HTMLTextAreaElement || (event.target as HTMLInputElement).type === 'radio') return;
    const items = [...event.currentTarget.querySelectorAll<HTMLElement>('a, button:not(:disabled), input')];
    if (!items.length) return;
    event.preventDefault();
    items[(items.indexOf(document.activeElement as HTMLElement) + step + items.length) % items.length]!.focus();
  }

  function closeAfterLink(event: MouseEvent<HTMLDivElement>) {
    if ((event.target as Element).closest('a')) event.currentTarget.hidePopover();
  }

  return (
    <>
      <button ref={button} type="button" className={className} aria-label={label} title={label} popoverTarget={id}>
        {trigger}
      </button>
      <div ref={panel} id={id} popover="auto" className={`fixed ${width} max-w-[calc(100vw-16px)]`} onToggle={place} onKeyDown={move} onClick={closeAfterLink}>
        {children}
      </div>
    </>
  );
}
