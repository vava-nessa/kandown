/**
 * @file Element chip
 * @description An Element value as a colored chip without a symbol (the
 * symbol marks Categories). Color: a step of the Element family (default
 * green, Settings → Colors), light → dark in A–Z order, or the value's own
 * color (src/lib/chip-styles.ts).
 *
 * @exports ElementChip
 */

import type React from 'react';
import { useStore } from '../lib/store';
import { elementChipLook } from '../lib/chip-styles';
import { DEFAULT_CHIP_FAMILIES } from '../lib/chip-style-config';
import { useChipOrder } from '../lib/chip-order';

interface ElementChipProps {
  element: string;
  onClick?: () => void;
  className?: string;
  /** 📖 'sm': the small chip under a card title. */
  size?: 'md' | 'sm';
}

export function ElementChip({ element, onClick, className = '', size = 'md' }: ElementChipProps) {
  const styles = useStore(s => s.config.board.elementStyles);
  const family = useStore(s => s.config.board.chipFamilies?.element ?? DEFAULT_CHIP_FAMILIES.element);
  const order = useChipOrder('element');
  const { background } = elementChipLook(element, styles, family, order);
  const style = { '--chip-bg': background } as React.CSSProperties;
  const classes = `family-chip inline-flex items-center rounded-md font-semibold ${
    size === 'sm' ? 'px-1.5 py-px text-[9.5px]' : 'px-2 py-0.5 text-[11px]'
  } ${className}`;
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={`${classes} hover:opacity-85 active:opacity-70 transition-opacity`} style={style}>
        {element}
      </button>
    );
  }
  return <span className={classes} style={style} title={element}>{element}</span>;
}
