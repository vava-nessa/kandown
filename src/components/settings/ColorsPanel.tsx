/**
 * @file Settings → Colors: color and symbol per Category, color per Element
 * @description Lists every Category and Element of the board with its chip
 * as it looks now. Each row has a color choice ("Automatic" = color from the
 * name: blue tones for Categories, green tones for Elements, or one of the
 * column colors); Categories also have a symbol choice ("Automatic", "None"
 * or one of 17). Saved in the board config (board.categoryStyles /
 * board.elementStyles, src/lib/chip-styles.ts).
 *
 * @functions
 *  → ColorsPanel — the two lists
 * @exports ColorsPanel
 */

import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useStore } from '../../lib/store';
import { boardCategories, boardElements } from '../../lib/category-filter';
import { CHIP_COLOR_NAMES, CHIP_FAMILIES, CHIP_ICON_NAMES, DEFAULT_CHIP_FAMILIES, type ChipFamily, type ChipStyle } from '../../lib/chip-style-config';
import { categoryStyleKey, elementStyleKey } from '../../lib/chip-styles';
import { CategoryChip } from '../CategoryChip';
import { ElementChip } from '../ElementChip';
import type { ColumnColor, KandownConfig } from '../../lib/types';

type Kind = 'categoryStyles' | 'elementStyles';

function withStyle(config: KandownConfig, kind: Kind, key: string, patch: ChipStyle): KandownConfig {
  const current = { ...(config.board[kind] ?? {}) };
  const next: ChipStyle = { ...(current[key] ?? {}), ...patch };
  if (!next.color) delete next.color;
  if (!next.icon) delete next.icon;
  if (next.color || next.icon) current[key] = next;
  else delete current[key];
  return { ...config, board: { ...config.board, [kind]: current } };
}

const selectClass = 'rounded-md border border-border bg-bg-1 px-2 py-1 text-[12.5px] text-fg outline-none focus:border-primary';

export function ColorsPanel() {
  const { t } = useTranslation();
  const columns = useStore(s => s.columns);
  const config = useStore(s => s.config);
  const updateConfig = useStore(s => s.updateConfig);
  const categories = useMemo(() => boardCategories(columns), [columns]);
  const elements = useMemo(() => boardElements(columns), [columns]);

  const set = (kind: Kind, key: string, patch: ChipStyle) => {
    void updateConfig(current => withStyle(current, kind, key, patch));
  };

  const colorSelect = (kind: Kind, key: string, value: ColumnColor | undefined, autoLabel: string) => (
    <select
      data-color-select={key}
      value={value ?? ''}
      onChange={e => set(kind, key, { color: (e.target.value || undefined) as ColumnColor | undefined })}
      className={selectClass}
    >
      <option value="">{autoLabel}</option>
      {CHIP_COLOR_NAMES.map(name => <option key={name} value={name}>{name}</option>)}
    </select>
  );

  const block = (title: string, children: React.ReactNode, empty: boolean) => (
    <div className="overflow-hidden rounded-[8px] border border-border bg-bg-1">
      <div className="border-b border-border px-4 py-2 text-[12px] font-semibold uppercase tracking-wider text-fg-muted">{title}</div>
      {empty ? <div className="px-4 py-3 text-[12.5px] text-fg-muted">{t('colors.none', 'None on this board yet.')}</div> : children}
    </div>
  );

  const families = { ...DEFAULT_CHIP_FAMILIES, ...(config.board.chipFamilies ?? {}) };
  const setFamily = (property: 'category' | 'element' | 'priority', family: ChipFamily) => {
    void updateConfig(current => ({
      ...current,
      board: { ...current.board, chipFamilies: { ...(current.board.chipFamilies ?? {}), [property]: family } },
    }));
  };
  const familyRow = (property: 'category' | 'element' | 'priority', label: string) => (
    <div className="flex items-center gap-3 border-b border-border/60 px-4 py-2 last:border-b-0">
      <div className="min-w-[160px] text-[13px] text-fg">{label}</div>
      <select
        data-family-select={property}
        value={families[property]}
        onChange={e => setFamily(property, e.target.value as ChipFamily)}
        className={selectClass}
      >
        {CHIP_FAMILIES.map(name => <option key={name} value={name}>{t(`colors.family.${name}`, name)}</option>)}
      </select>
    </div>
  );

  return (
    <div className="flex flex-col gap-4" data-colors-panel>
      {/* 📖 Color family per property: values get steps light → dark (A–Z; Priority: P1 strongest). */}
      {block(t('colors.families', 'Color families'), (
        <>
          {familyRow('category', t('colors.categories', 'Categories'))}
          {familyRow('element', t('colors.elements', 'Elements'))}
          {familyRow('priority', t('colors.priority', 'Priority'))}
        </>
      ), false)}
      {block(t('colors.categories', 'Categories'), categories.map(category => {
        const key = categoryStyleKey(category.label);
        const style = config.board.categoryStyles?.[key];
        return (
          <div key={key} data-category-style={key} className="flex items-center gap-3 border-b border-border/60 px-4 py-2 last:border-b-0">
            <div className="min-w-[160px]"><CategoryChip category={category.label} /></div>
            <label className="flex items-center gap-1.5 text-[12px] text-fg-muted">
              {t('colors.color', 'Color')}
              {colorSelect('categoryStyles', key, style?.color, t('colors.autoFamily', 'Automatic (family)'))}
            </label>
            <label className="flex items-center gap-1.5 text-[12px] text-fg-muted">
              {t('colors.symbol', 'Symbol')}
              <select
                data-icon-select={key}
                value={style?.icon ?? ''}
                onChange={e => set('categoryStyles', key, { icon: e.target.value || undefined })}
                className={selectClass}
              >
                <option value="">{t('colors.auto', 'Automatic')}</option>
                <option value="none">{t('colors.noSymbol', 'None')}</option>
                {CHIP_ICON_NAMES.map(name => <option key={name} value={name}>{name}</option>)}
              </select>
            </label>
          </div>
        );
      }), categories.length === 0)}
      {block(t('colors.elements', 'Elements'), elements.map(element => {
        const key = elementStyleKey(element.label);
        const style = config.board.elementStyles?.[key];
        return (
          <div key={key} data-element-style={key} className="flex items-center gap-3 border-b border-border/60 px-4 py-2 last:border-b-0">
            <div className="min-w-[160px]"><ElementChip element={element.label} /></div>
            <label className="flex items-center gap-1.5 text-[12px] text-fg-muted">
              {t('colors.color', 'Color')}
              {colorSelect('elementStyles', key, style?.color, t('colors.autoFamily', 'Automatic (family)'))}
            </label>
          </div>
        );
      }), elements.length === 0)}
    </div>
  );
}
