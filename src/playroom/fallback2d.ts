import type { GameRegistryEntry } from '../games/registry';
import styles from './playroom.module.css';

export interface Fallback2DOptions {
  readonly entries: readonly GameRegistryEntry[];
  readonly onEnter: (gameId: string) => void;
  readonly reason?: 'unavailable' | 'context-lost';
}

const PREVIEW_TILES: readonly ('miss' | 'near' | 'hit')[] = [
  'miss',
  'near',
  'hit',
  'near',
  'hit',
];

function cls(...names: ReadonlyArray<string | undefined>): string {
  return names.filter(Boolean).join(' ');
}

/**
 * Renders a static same-palette 2D fallback of the desk-and-window playroom
 * when WebGL is unavailable or its context is temporarily lost.
 */
export function createFallback2DView(options: Fallback2DOptions): HTMLElement {
  const { entries, onEnter, reason = 'unavailable' } = options;

  const root = document.createElement('div');
  root.className = cls(styles.fallbackRoot);
  root.dataset.playroomFallback = reason;

  const wall = document.createElement('div');
  wall.className = cls(styles.fallbackWall);
  wall.setAttribute('aria-hidden', 'true');

  const arch = document.createElement('div');
  arch.className = cls(styles.fallbackArch);
  wall.appendChild(arch);

  const shelfWrap = document.createElement('div');
  shelfWrap.className = cls(styles.fallbackShelfWrap);
  const shelfProps = document.createElement('div');
  shelfProps.className = cls(styles.fallbackShelfProps);
  for (const propClass of [
    styles.fallbackPropTall,
    styles.fallbackPropMid,
    styles.fallbackPropCup,
  ]) {
    const item = document.createElement('span');
    item.className = cls(propClass);
    shelfProps.appendChild(item);
  }
  const shelfPlank = document.createElement('div');
  shelfPlank.className = cls(styles.fallbackShelfPlank);
  shelfWrap.append(shelfProps, shelfPlank);
  wall.appendChild(shelfWrap);

  const desk = document.createElement('div');
  desk.className = cls(styles.fallbackDesk);

  const nav = document.createElement('nav');
  nav.className = cls(styles.fallbackNav);
  nav.setAttribute('aria-label', '桌面游戏入口');

  for (const entry of entries) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = cls(styles.fallbackCard);
    button.dataset.entryId = entry.entryId;
    button.setAttribute('aria-label', `进入游戏：${entry.name}`);

    const top = document.createElement('div');
    top.className = cls(styles.fallbackCardTop);

    const titleWrap = document.createElement('span');
    titleWrap.className = cls(styles.fallbackCardTitleWrap);

    const bookmark = document.createElement('span');
    bookmark.className = cls(styles.fallbackBookmark);
    bookmark.setAttribute('aria-hidden', 'true');

    const title = document.createElement('span');
    title.className = cls(styles.fallbackCardTitle);
    title.textContent = entry.name;

    titleWrap.append(bookmark, title);

    const action = document.createElement('span');
    action.className = cls(styles.fallbackCardAction);
    action.setAttribute('aria-hidden', 'true');
    action.textContent = '翻开 ›';

    top.append(titleWrap, action);

    const cluePreview = document.createElement('div');
    cluePreview.className = cls(styles.fallbackCluePreview);
    cluePreview.setAttribute('aria-hidden', 'true');
    for (const kind of PREVIEW_TILES) {
      const tile = document.createElement('span');
      tile.className =
        kind === 'hit'
          ? cls(styles.fallbackTile, styles.fallbackTileHit)
          : kind === 'near'
            ? cls(styles.fallbackTile, styles.fallbackTileNear)
            : cls(styles.fallbackTile);
      cluePreview.appendChild(tile);
    }

    button.append(top, cluePreview);
    button.addEventListener('click', () => onEnter(entry.id));
    nav.appendChild(button);
  }

  const hint = document.createElement('p');
  hint.className = cls(styles.fallbackHint);
  hint.textContent =
    reason === 'context-lost'
      ? '图形画面恢复中，当前可直接从桌面手账进入游戏。'
      : '当前以静态桌面呈现，点击手账即可开始游玩。';

  desk.append(nav, hint);
  root.append(wall, desk);

  return root;
}
