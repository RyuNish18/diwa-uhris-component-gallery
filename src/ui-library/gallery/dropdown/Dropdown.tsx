/**
 * Dropdown — Design System Component
 *
 * A controlled floating panel anchored to a trigger button.
 * The consumer owns the open state, trigger content, and panel content.
 *
 * Responsibilities:
 *   - Trigger button with aria-expanded, aria-haspopup, aria-controls
 *   - Floating panel anchored below the trigger
 *   - Close on outside click (mousedown)
 *   - Close on Escape key
 *   - Stable panel ID per instance
 *
 * This component is intentionally presentation-only. It does not:
 *   - Manage selected options
 *   - Impose role="listbox" or role="option" on children
 *   - Handle async data
 *
 * Consumers are responsible for the trigger layout and option semantics.
 * Keyboard navigation within the panel is opt-in via `keyboardNavigation`
 * (see below); without it the component behaves exactly as before.
 *
 * Keyboard navigation (`keyboardNavigation`):
 *   - Opening moves focus to the option marked `aria-current="true"` (the
 *     current selection), otherwise the first enabled option.
 *   - ArrowDown / ArrowUp move between enabled option buttons (wrapping);
 *     Home / End jump to the first / last.
 *   - ArrowDown / ArrowUp on the closed trigger open the panel.
 *   - Tab closes the panel and returns focus to the trigger, so focus is never
 *     stranded in the portaled panel; the next Tab continues from the trigger.
 *   - Enter / Space activate the focused button through its own `onClick`; if
 *     that closes the panel, focus returns to the trigger.
 *   - Keys pressed inside inputs, textareas, selects or a DatePicker popover
 *     are left alone.
 *
 * Usage:
 *   <Dropdown
 *     trigger={<><Filter size={16} /><span>Filter</span><ChevronDown size={14} /></>}
 *     isOpen={open}
 *     onToggle={() => setOpen(!open)}
 *     onClose={() => setOpen(false)}
 *   >
 *     <button onClick={() => select('all')}>All</button>
 *     <button onClick={() => select('active')}>Active</button>
 *   </Dropdown>
 */

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cn, getScrollableAncestor, getTopInsetAt } from '../../../lib/utils';
import {
  computeDropdownPlacement,
  DROPDOWN_MARGIN,
  DROPDOWN_MAX_HEIGHT,
} from './dropdownPosition';

export interface DropdownProps {
  /** Complete trigger content — icons, label, chevron — owned by consumer. */
  trigger: ReactNode;
  /** Whether the panel is open. Owned by the consumer. */
  isOpen: boolean;
  /** Called when the trigger button is clicked. Consumer toggles isOpen. */
  onToggle: () => void;
  /** Called on outside click or Escape press. Consumer sets isOpen to false. */
  onClose: () => void;
  /** Panel content — option buttons or any children. */
  children: ReactNode;
  /** Optional className on the trigger button */
  triggerClassName?: string;
  /** Optional className on the floating panel */
  panelClassName?: string;
  /**
   * Opt in to arrow-key / Home / End / Tab navigation inside the panel and focus
   * on open. Defaults to false so existing consumers are unaffected. Options
   * must be enabled `<button>` elements activated via `onClick`.
   */
  keyboardNavigation?: boolean;
}

const OPTION_SELECTOR = 'button:not(:disabled)';
const NATIVE_INPUT_SELECTOR = 'input, textarea, select, [contenteditable="true"], .pis-datepicker-popover';

export function Dropdown({
  trigger,
  isOpen,
  onToggle,
  onClose,
  children,
  triggerClassName = '',
  panelClassName = '',
  keyboardNavigation = false,
}: DropdownProps) {
  const ref = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const uid = useId();
  const panelId = `${uid.replace(/:/g, '')}-panel`;
  const [panelStyle, setPanelStyle] = useState<React.CSSProperties>({});
  // The panel must be mounted to be measured (for flip/clamp), but rendering it
  // before it's positioned flashes at the body's top-left. So we mount it hidden
  // and reveal it once the position is computed.
  const [positioned, setPositioned] = useState(false);

  // Compute portal panel position from trigger bounding rect. Because the panel
  // is position:fixed, its coordinates must be recomputed on scroll/resize or it
  // stays locked in the viewport while the trigger scrolls away. Placement is
  // viewport-aware: it flips above the trigger when there isn't room below, and
  // clamps to stay on-screen, so a trigger near the bottom edge still shows a
  // reachable panel.
  useEffect(() => {
    if (!isOpen || !triggerRef.current) {
      setPositioned(false);
      return;
    }
    const MARGIN = DROPDOWN_MARGIN;
    const updatePosition = () => {
      if (!triggerRef.current) return;
      const rect = triggerRef.current.getBoundingClientRect();
      // Vertical bounds: clamp to the nearest scrollable ancestor's visible box
      // (its top sits BELOW a sticky app/modal header, its bottom ABOVE a footer)
      // so the panel can't overlap those. Fall back to the viewport when there's
      // no scroll container. Intersect with the viewport so an offscreen/oversized
      // container can't push the panel off-screen.
      const scroller = getScrollableAncestor(triggerRef.current);
      const sr = scroller?.getBoundingClientRect();
      // With a bounded scroll container, its visible top/bottom are the bounds.
      // Without one (document-level scroll), fall back to the viewport but raise
      // the top past any sticky/fixed app header pinned over the trigger's column,
      // so the panel can't render under/over it.
      const boundTop = Math.max(
        0,
        sr ? sr.top : getTopInsetAt(rect.left + rect.width / 2),
      );
      const boundBottom = Math.min(window.innerHeight, sr ? sr.bottom : window.innerHeight);
      // If the trigger has scrolled out of the visible bounds, there's nothing to
      // anchor to — keeping the panel open would strand it. Close instead.
      if (rect.bottom <= boundTop || rect.top >= boundBottom) {
        onClose();
        return;
      }
      // scrollHeight = natural content height (ignores the maxHeight cap we set).
      const naturalHeight = panelRef.current?.scrollHeight ?? DROPDOWN_MAX_HEIGHT;
      const panelWidth = panelRef.current?.offsetWidth ?? Math.max(rect.width, 180);
      // Always anchored to the trigger (below, or flipped above); the panel shrinks
      // to the space available instead of sliding over the trigger.
      const { top, maxHeight } = computeDropdownPlacement(rect, boundTop, boundBottom, naturalHeight);
      const left = Math.max(
        MARGIN,
        Math.min(rect.left, window.innerWidth - panelWidth - MARGIN),
      );
      setPanelStyle({
        position: 'fixed',
        top,
        maxHeight,
        left,
        // Below the DatePicker calendar's z-index (1050 in ui.css) so a calendar
        // the panel spawns paints on top, but above normal page content.
        zIndex: 1000,
        minWidth: Math.max(rect.width, 180),
      });
    };
    updatePosition();
    // A second pass next frame uses the now-mounted panel's real measured height,
    // then reveal the panel to avoid a flash at the pre-positioned location.
    const raf = requestAnimationFrame(() => {
      updatePosition();
      setPositioned(true);
    });
    // capture:true catches scrolls on any ancestor, not just the window.
    window.addEventListener('scroll', updatePosition, true);
    window.addEventListener('resize', updatePosition);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('resize', updatePosition);
    };
  }, [isOpen, onClose]);

  // Close on outside mousedown — return focus to trigger
  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      // The panel is portaled to document.body, so it is NOT a descendant of
      // `ref`. Treat clicks inside the panel itself — and inside a portaled
      // DatePicker calendar it may spawn (also in document.body) — as "inside",
      // or interacting with panel content would dismiss the dropdown.
      if (panelRef.current?.contains(target)) return;
      if ((target as Element).closest?.('.pis-datepicker-popover')) return;
      if (ref.current && !ref.current.contains(target)) {
        onClose();
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [isOpen, onClose]);

  // Close on Escape — return focus to trigger
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Opt-in: once the panel is mounted and visible, move focus to the current
  // option (aria-current) or the first enabled one. Waits for `positioned`.
  useEffect(() => {
    if (!keyboardNavigation || !isOpen || !positioned) return;
    // focus() on an element whose computed visibility is still `hidden` silently does
    // nothing, and option buttons commonly carry `transition-all`, which delays the
    // inherited hidden -> visible change. Retry each frame until focus lands.
    // ponytail: bounded at ~20 frames (~330ms); a longer visibility transition would
    // leave focus on the trigger (the panel still works by mouse and Tab).
    let raf = 0;
    let attempts = 0;
    const tryFocus = () => {
      const options = panelRef.current?.querySelectorAll<HTMLElement>(OPTION_SELECTOR);
      if (!options || options.length === 0) return;
      const target = Array.from(options).find((o) => o.getAttribute('aria-current') === 'true') ?? options[0];
      target.focus();
      if (document.activeElement !== target && ++attempts < 20) raf = requestAnimationFrame(tryFocus);
    };
    raf = requestAnimationFrame(tryFocus);
    return () => cancelAnimationFrame(raf);
  }, [keyboardNavigation, isOpen, positioned]);

  // Opt-in: when an option closes the panel (e.g. Enter on a choice), the focused
  // button unmounts and focus falls to <body>. Return it to the trigger, but only in
  // that case, so a click on another control keeps its own focus.
  const wasOpenRef = useRef(isOpen);
  useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = isOpen;
    if (!keyboardNavigation || !wasOpen || isOpen) return;
    if (!document.activeElement || document.activeElement === document.body) triggerRef.current?.focus();
  }, [keyboardNavigation, isOpen]);

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (!keyboardNavigation || isOpen) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      onToggle();
    }
  };

  const handlePanelKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!keyboardNavigation) return;
    if ((e.target as Element).closest?.(NATIVE_INPUT_SELECTOR)) return;
    if (e.key === 'Tab') {
      // The panel is portaled to <body>, so natural tab order would leave the page
      // region. Close and hand focus back to the trigger instead.
      e.preventDefault();
      onClose();
      triggerRef.current?.focus();
      return;
    }
    const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End'];
    if (!keys.includes(e.key)) return;
    const options = Array.from(panelRef.current?.querySelectorAll<HTMLElement>(OPTION_SELECTOR) ?? []);
    if (options.length === 0) return;
    e.preventDefault();
    const index = options.indexOf(document.activeElement as HTMLElement);
    let next: number;
    if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = options.length - 1;
    else if (e.key === 'ArrowDown') next = index < 0 ? 0 : (index + 1) % options.length;
    else next = index <= 0 ? options.length - 1 : index - 1;
    options[next].focus();
  };

  return (
    <div className="relative inline-block" ref={ref}>
      <button
        ref={triggerRef}
        type="button"
        onClick={onToggle}
        onKeyDown={handleTriggerKeyDown}
        aria-expanded={isOpen}
        aria-haspopup="true"
        aria-controls={isOpen ? panelId : undefined}
        className={cn(
          'inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-bold text-slate-600 transition-all',
          'hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue/30',
          triggerClassName,
        )}
      >
        {trigger}
      </button>

      {/* Panel — rendered via portal to escape overflow:hidden parents */}
      {isOpen && createPortal(
        <div
          id={panelId}
          ref={panelRef}
          onKeyDown={handlePanelKeyDown}
          style={{ ...panelStyle, visibility: positioned ? 'visible' : 'hidden' }}
          className={cn(
            'w-max max-w-[calc(100vw-16px)] max-h-[280px] overflow-y-auto',
            'rounded-xl border border-slate-200 bg-white shadow-lg',
            panelClassName,
          )}
        >
          {children}
        </div>,
        document.body,
      )}
    </div>
  );
}
