/**
 * @file Card context menu (right click on a board card)
 * @description Small floating menu at the pointer with five actions (t91):
 * rank top, rank bottom, clone, (un)select and open in a new browser tab.
 * With a multi-selection that contains the right-clicked card, every action
 * applies to all selected tasks; otherwise only to the clicked card
 * (src/lib/card-context-actions.ts).
 *
 * 📖 Rendered through a portal into document.body with `position: fixed`, so
 * column scroll containers never clip it. Closes on Escape, on a click outside,
 * on scroll and after any action.
 *
 * @functions
 *  → CardContextMenu: the menu itself
 *
 * @exports CardContextMenu
 * @see src/components/Card.tsx
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { IconArrowUp, IconArrowDown, IconCopy, IconSquareCheck, IconExternalLink } from '@tabler/icons-react';
import { useStore } from '../lib/store';
import { contextTargets } from '../lib/card-context-actions';
import { buildTaskUrl } from '../lib/task-url';

interface CardContextMenuProps {
  taskId: string;
  /** Pointer position (client coordinates) where the menu opens. */
  x: number;
  y: number;
  /** Visible task ids of the card's column (for the selection anchor). */
  columnIds: string[];
  onClose: () => void;
}

export function CardContextMenu({ taskId, x, y, columnIds, onClose }: CardContextMenuProps) {
  const { t } = useTranslation();
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const selectedTaskIds = useStore(s => s.selectedTaskIds);
  const targets = contextTargets(taskId, selectedTaskIds);
  const isSelected = selectedTaskIds.includes(taskId);

  // 📖 Keep the menu inside the window (open to the left / upwards near the edges).
  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    setPos({
      left: Math.max(4, Math.min(x, window.innerWidth - width - 4)),
      top: Math.max(4, Math.min(y, window.innerHeight - height - 4)),
    });
  }, [x, y]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    const onScroll = () => onClose();
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('blur', onClose);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('blur', onClose);
    };
  }, [onClose]);

  const run = (action: () => void | Promise<void>) => {
    onClose();
    void action();
  };

  const suffix = targets.length > 1 ? ` ${t('card.contextMenu.countSuffix', { count: targets.length })}` : '';
  const itemClass = 'w-full flex items-center gap-2 px-2.5 py-1.5 text-left text-[13px] rounded-md hover:bg-primary/10 text-fg';

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label={t('card.contextMenu.menuLabel')}
      data-card-context-menu
      onContextMenu={(e) => e.preventDefault()}
      className="fixed z-[1000] min-w-[220px] p-1 rounded-lg border border-border bg-card shadow-lg"
      style={{ left: pos.left, top: pos.top }}
    >
      <button type="button" role="menuitem" className={itemClass}
        onClick={() => run(() => useStore.getState().rankTasksToEdge(targets, 'top'))}>
        <IconArrowUp size={15} stroke={1.75} />{t('card.contextMenu.rankTop')}{suffix}
      </button>
      <button type="button" role="menuitem" className={itemClass}
        onClick={() => run(() => useStore.getState().rankTasksToEdge(targets, 'bottom'))}>
        <IconArrowDown size={15} stroke={1.75} />{t('card.contextMenu.rankBottom')}{suffix}
      </button>
      <button type="button" role="menuitem" className={itemClass}
        onClick={() => run(() => useStore.getState().cloneTasks(targets))}>
        <IconCopy size={15} stroke={1.75} />{t('card.contextMenu.clone')}{suffix}
      </button>
      <button type="button" role="menuitem" className={itemClass}
        onClick={() => run(() => useStore.getState().clickTaskSelection(taskId, 'toggle', columnIds))}>
        <IconSquareCheck size={15} stroke={1.75} />{isSelected ? t('card.contextMenu.unselect') : t('card.contextMenu.select')}
      </button>
      <button type="button" role="menuitem" className={itemClass}
        onClick={() => run(() => {
          const project = useStore.getState().projectName;
          for (const id of targets) window.open(buildTaskUrl(id, project), '_blank', 'noopener');
        })}>
        <IconExternalLink size={15} stroke={1.75} />{t('card.contextMenu.openInNewTab')}{suffix}
      </button>
    </div>,
    document.body,
  );
}
