/**
 * @file Drag image of a dragged task
 * @description The picture under the pointer while a task is dragged: a copy
 * of the card in light Kandown green, tilted. When several selected tasks are
 * dragged together (src/lib/multi-select.ts), two hinted cards peek out
 * behind it, like a small stack (no count).
 *
 * @functions
 *  → createDragGhost — builds the drag image (caller removes it on drag end)
 * @exports createDragGhost
 */

const LAYER_OFFSET = 6;

function tint(alpha: number): string {
  return `linear-gradient(hsl(var(--primary) / ${alpha}), hsl(var(--primary) / ${alpha})), hsl(var(--card))`;
}

export function createDragGhost(card: HTMLElement, count: number, doc: Document = document): HTMLElement {
  const width = card.offsetWidth;
  const height = card.offsetHeight;
  const copy = card.cloneNode(true) as HTMLElement;
  // 📖 Opaque (green over the card color), so the hinted cards behind do not shine through.
  copy.style.background = tint(0.22);
  copy.style.boxShadow = 'none';
  copy.style.width = `${width}px`;
  copy.style.margin = '0';

  const layers = count > 1 ? 2 : 0;
  const ghost = doc.createElement('div');
  ghost.dataset.kdDragGhost = String(count);
  ghost.style.position = 'absolute';
  ghost.style.top = '-10000px';
  ghost.style.left = '0';
  ghost.style.width = `${width + layers * LAYER_OFFSET}px`;
  ghost.style.height = `${height + layers * LAYER_OFFSET}px`;
  ghost.style.transform = 'rotate(3deg)';
  ghost.style.pointerEvents = 'none';

  // 📖 Hinted cards behind the copy, furthest first.
  for (let i = layers; i >= 1; i--) {
    const layer = doc.createElement('div');
    layer.dataset.kdDragLayer = String(i);
    layer.style.position = 'absolute';
    layer.style.top = `${i * LAYER_OFFSET}px`;
    layer.style.left = `${i * LAYER_OFFSET}px`;
    layer.style.width = `${width}px`;
    layer.style.height = `${height}px`;
    layer.style.borderRadius = '8px';
    layer.style.border = '1px solid hsl(var(--primary) / 0.45)';
    layer.style.background = tint(0.1 + 0.05 * (layers - i));
    ghost.appendChild(layer);
  }
  copy.style.position = 'relative';
  ghost.appendChild(copy);
  doc.body.appendChild(ghost);
  return ghost;
}
