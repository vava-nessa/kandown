/**
 * @file Shared category chip component
 * @description Renders a category name as a chip. When `ui.categoryChips` is
 * on (default), the chip carries a stable hash-derived background color and a
 * matching small icon (see src/lib/category-color.ts), so the same category
 * always renders the same color everywhere with nothing stored. When the
 * option is off, it falls back to the previous monochrome accent chip.
 *
 * 📖 Renders a `<button>` when `onClick` is provided (the drawer and editor
 * headers let the user edit the category), a `<span>` otherwise (the "All
 * tasks" section header, which sits inside its own toggle button, so a nested
 * button would be invalid HTML).
 *
 * @exports CategoryChip
 * @see src/lib/category-color.ts
 * @see src/components/Drawer.tsx
 * @see src/components/TaskWorkspace.tsx
 */

import { categoryChipLook } from '../lib/chip-styles';
import { DEFAULT_CHIP_FAMILIES } from '../lib/chip-style-config';
import { useChipOrder } from '../lib/chip-order';
import type React from 'react';
import { useStore } from '../lib/store';

export interface CategoryChipProps {
  /** The category name, e.g. `WEB` or `CLI`. Rendered uppercase. */
  category: string;
  /** When provided the chip is a button and this runs on click. */
  onClick?: () => void;
  /** Extra classes appended to the chip (for layout contexts). */
  className?: string;
  /** 📖 'sm': the small chip under a card title. */
  size?: 'md' | 'sm';
}

export function CategoryChip({ category, onClick, className = '', size = 'md' }: CategoryChipProps) {
  const chips = useStore(s => s.config.ui.categoryChips !== false);
  // 📖 Color and symbol: Settings → Colors, else automatic (blue tones) (chip-styles.ts).
  const styles = useStore(s => s.config.board.categoryStyles);
  const family = useStore(s => s.config.board.chipFamilies?.category ?? DEFAULT_CHIP_FAMILIES.category);
  const order = useChipOrder('category');
  // 📖 Family step light → dark in A–Z order, own color/symbol from Settings → Colors.
  const look = categoryChipLook(category, styles, family, order);
  const Icon = chips ? look.icon : null;

  const classes = chips
    ? `family-chip inline-flex items-center rounded-md font-semibold uppercase tracking-wide ${
        size === 'sm' ? 'gap-1 px-1.5 py-px text-[9.5px]' : 'gap-1.5 px-2 py-0.5 text-[11px]'
      } ${className}`
    : `font-mono uppercase bg-accent/15 rounded text-accent-foreground font-semibold ${
        size === 'sm' ? 'px-1 py-px text-[10px]' : 'px-1.5 py-0.5 text-[12px]'
      } ${className}`;

  const content = (
    <>
      {Icon ? <Icon size={size === 'sm' ? 10 : 12} stroke={2.2} aria-hidden="true" /> : null}
      <span className="truncate">{chips ? category : `[${category}]`}</span>
    </>
  );

  // 📖 The chip ships the hashed hue/sat as CSS variables; the tint fill and
  // the mode-aware label color live in globals.css (.category-chip), so the
  // same hash reads correctly in light and dark without a mode prop.
  const style = chips
    ? (() => {
        return { '--chip-bg': look.background } as React.CSSProperties;
      })()
    : undefined;

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`${classes} hover:opacity-85 active:opacity-70 transition-opacity`}
        style={style}
        title="Click to edit category"
      >
        {content}
      </button>
    );
  }
  return (
    <span className={classes} style={style} title={category}>
      {content}
    </span>
  );
}
