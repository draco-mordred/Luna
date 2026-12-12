import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './AlphaNumericIndex.css';

export interface AlphaNumericIndexEntry {
  label: string;
  targetId: string;
}

export const getAlphaNumericIndexAtPosition = (
  positionWithinRail: number,
  scrollTop: number,
  entryHeight: number,
  entryCount: number
) =>
  Math.max(0, Math.min(entryCount - 1, Math.floor((positionWithinRail + scrollTop) / entryHeight)));

export const getAlphaNumericIndexAtProportion = (
  positionWithinRail: number,
  railHeight: number,
  entryCount: number
) =>
  railHeight > 0 && entryCount > 0
    ? Math.max(
        0,
        Math.min(entryCount - 1, Math.floor((positionWithinRail / railHeight) * entryCount))
      )
    : 0;

export const getAdaptiveIndexRailLayout = (
  contentHeight: number,
  viewportTop: number,
  viewportBottom: number
) => {
  const availableHeight = Math.max(0, viewportBottom - viewportTop);
  const maxRailHeight = availableHeight / 2;
  const height = Math.min(Math.max(0, contentHeight), maxRailHeight);
  return {
    height,
    top: contentHeight > maxRailHeight ? viewportTop + (availableHeight - height) / 2 : viewportTop,
  };
};

const getScrollportContentTop = (scrollContainer: HTMLElement): number => {
  const scrollportTop = scrollContainer.getBoundingClientRect().top + scrollContainer.clientTop;
  const navbarBottom =
    document.querySelector<HTMLElement>('.top-navbar')?.getBoundingClientRect().bottom ??
    scrollportTop;
  return Math.max(scrollportTop, navbarBottom);
};

export const getAlphaNumericLabel = (value: string | number | undefined) => {
  const firstCharacter =
    Array.from(
      String(value ?? '')
        .trim()
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
    )[0] ?? '';
  if (/^[\p{L}\p{N}]$/u.test(firstCharacter)) return firstCharacter.toLocaleUpperCase();
  return firstCharacter === '#' || /^\p{S}$/u.test(firstCharacter) ? '#' : '…';
};

export const buildAlphaNumericIndex = <T,>(
  items: T[],
  getValue: (item: T) => string | number | undefined,
  getTargetId: (item: T, index: number) => string
): AlphaNumericIndexEntry[] => {
  const seenLabels = new Set<string>();
  return items.reduce<AlphaNumericIndexEntry[]>((entries, item, index) => {
    const label = getAlphaNumericLabel(getValue(item));
    const normalizedLabel = label.normalize('NFKC').toLocaleUpperCase();
    if (!seenLabels.has(normalizedLabel)) {
      seenLabels.add(normalizedLabel);
      entries.push({ label, targetId: getTargetId(item, index) });
    }
    return entries;
  }, []);
};

interface AlphaNumericIndexProps {
  entries: AlphaNumericIndexEntry[];
  ariaLabel: string;
  scrollContainerSelector: string;
  viewportFixed?: boolean;
  stickyWithinContainer?: boolean;
  railHeight?: number;
  stickyTop?: number;
  activeTargetId?: string | null;
  onJumpToEntry?: (entry: AlphaNumericIndexEntry) => void;
}

const AlphaNumericIndex = ({
  entries,
  ariaLabel,
  scrollContainerSelector,
  viewportFixed = false,
  stickyWithinContainer = false,
  railHeight,
  stickyTop,
  activeTargetId,
  onJumpToEntry,
}: AlphaNumericIndexProps) => {
  const railRef = useRef<HTMLElement>(null);
  const [internalActiveTargetId, setInternalActiveTargetId] = useState<string | null>(null);
  const currentActiveTargetId = onJumpToEntry ? activeTargetId : internalActiveTargetId;

  useEffect(() => {
    if (!stickyWithinContainer || !currentActiveTargetId) return;
    const rail = railRef.current;
    const activeButton = rail?.querySelector<HTMLElement>('[aria-current="location"]');
    if (!rail || !activeButton) return;

    const railRect = rail.getBoundingClientRect();
    const activeRect = activeButton.getBoundingClientRect();
    const scrollDelta =
      activeRect.top < railRect.top
        ? activeRect.top - railRect.top - 1
        : activeRect.bottom > railRect.bottom
          ? activeRect.bottom - railRect.bottom + 1
          : 0;
    if (scrollDelta !== 0) rail.scrollTop += scrollDelta;
  }, [currentActiveTargetId, railHeight, stickyWithinContainer]);

  useEffect(() => {
    if (entries.length === 0 || onJumpToEntry) return undefined;

    let animationFrame = 0;
    const updateActiveEntry = () => {
      window.cancelAnimationFrame(animationFrame);
      animationFrame = window.requestAnimationFrame(() => {
        const scrollContainer = document.querySelector<HTMLElement>(scrollContainerSelector);
        const containerTop = scrollContainer ? getScrollportContentTop(scrollContainer) : 0;
        let activeEntry = entries[0];

        for (const entry of entries) {
          const target = document.getElementById(entry.targetId);
          if (target && target.getBoundingClientRect().top <= containerTop) {
            activeEntry = entry;
          } else {
            break;
          }
        }
        setInternalActiveTargetId(activeEntry.targetId);
      });
    };

    updateActiveEntry();
    document.addEventListener('scroll', updateActiveEntry, true);
    window.addEventListener('resize', updateActiveEntry);
    return () => {
      window.cancelAnimationFrame(animationFrame);
      document.removeEventListener('scroll', updateActiveEntry, true);
      window.removeEventListener('resize', updateActiveEntry);
    };
  }, [entries, onJumpToEntry, scrollContainerSelector]);

  const scrollToEntry = (entry: AlphaNumericIndexEntry) => {
    if (onJumpToEntry) {
      onJumpToEntry(entry);
      return;
    }
    const target = document.getElementById(entry.targetId);
    const scrollContainer = document.querySelector<HTMLElement>(scrollContainerSelector);
    if (!target || !scrollContainer) return;

    const scrollportTop = getScrollportContentTop(scrollContainer);
    scrollContainer.scrollTo({
      top: scrollContainer.scrollTop + target.getBoundingClientRect().top - scrollportTop,
      behavior: 'smooth',
    });
  };

  const scrollToPointerPosition = (clientY: number) => {
    const rail = railRef.current;
    if (!rail || entries.length === 0) return;
    const { top } = rail.getBoundingClientRect();
    const entryHeight = rail.firstElementChild?.getBoundingClientRect().height ?? 0;
    if (!stickyWithinContainer && entryHeight <= 0) return;
    const index = stickyWithinContainer
      ? getAlphaNumericIndexAtProportion(
          clientY - top + rail.scrollTop,
          rail.scrollHeight,
          entries.length
        )
      : getAlphaNumericIndexAtPosition(clientY - top, rail.scrollTop, entryHeight, entries.length);
    scrollToEntry(entries[index]);
  };

  if (entries.length === 0) return null;

  const index = (
    <nav
      className={`alpha-numeric-index ${viewportFixed ? 'alpha-numeric-index--viewport' : ''} ${stickyWithinContainer ? 'alpha-numeric-index--sticky' : ''}`}
      aria-label={ariaLabel}
      ref={railRef}
      style={
        stickyWithinContainer
          ? { height: railHeight, top: stickyTop }
          : viewportFixed
            ? undefined
            : { height: `min(88vh, ${Math.max(120, Math.min(entries.length * 19, 620))}px)` }
      }
      onPointerDown={(event) => {
        if (event.pointerType !== 'mouse') return;
        event.currentTarget.setPointerCapture(event.pointerId);
        scrollToPointerPosition(event.clientY);
      }}
      onPointerMove={(event) => {
        if (event.pointerType === 'mouse' && event.buttons === 1) {
          scrollToPointerPosition(event.clientY);
        }
      }}
    >
      {entries.map((entry) => (
        <button
          key={`${entry.label}-${entry.targetId}`}
          className={`alpha-numeric-index-button ${currentActiveTargetId === entry.targetId ? 'active' : ''}`}
          type='button'
          aria-label={`Jump to ${entry.label}${entry.label === '#' ? ' symbols' : entry.label === '…' ? ' other characters' : ''}`}
          aria-current={currentActiveTargetId === entry.targetId ? 'location' : undefined}
          onClick={() => scrollToEntry(entry)}
        >
          {entry.label}
        </button>
      ))}
    </nav>
  );

  return viewportFixed ? createPortal(index, document.body) : index;
};

export default AlphaNumericIndex;
