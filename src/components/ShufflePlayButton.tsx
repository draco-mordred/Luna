import { createPortal } from 'react-dom';
import { useLayoutEffect, useRef, useState } from 'react';
import './ShufflePlayButton.css';

interface ShufflePlayButtonProps {
  className?: string;
  disabled?: boolean;
  onClick: () => void;
}

const ShufflePlayButton = ({
  className = '',
  disabled = false,
  onClick,
}: ShufflePlayButtonProps) => {
  const anchorRef = useRef<HTMLSpanElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [isScrolled, setIsScrolled] = useState(false);
  const [fixedPosition, setFixedPosition] = useState<{ top: number; right: number } | null>(null);
  const [anchorSize, setAnchorSize] = useState<{ width: number; height: number } | null>(null);

  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    const button = buttonRef.current;
    if (!anchor || !button) return undefined;

    const scrollContainer =
      button.closest<HTMLElement>('.page-content') ??
      document.querySelector<HTMLElement>('.page-content');
    const topNavbar = document.querySelector<HTMLElement>('.top-navbar');
    let animationFrame = 0;

    const updatePosition = () => {
      const anchorRect = anchor.getBoundingClientRect();
      const scrollOffset = (scrollContainer?.scrollTop ?? 0) + window.scrollY;
      const nextPosition = {
        top: anchorRect.top + scrollOffset,
        right: window.innerWidth - anchorRect.right,
      };

      setFixedPosition((current) =>
        current &&
        Math.abs(current.top - nextPosition.top) < 1 &&
        Math.abs(current.right - nextPosition.right) < 1
          ? current
          : nextPosition
      );
      setAnchorSize((current) =>
        current &&
        Math.abs(current.width - anchorRect.width) < 1 &&
        Math.abs(current.height - anchorRect.height) < 1
          ? current
          : { width: anchorRect.width, height: anchorRect.height }
      );
      setIsScrolled(scrollOffset > 1);
    };
    const scheduleUpdate = () => {
      window.cancelAnimationFrame(animationFrame);
      animationFrame = window.requestAnimationFrame(updatePosition);
    };

    updatePosition();
    scrollContainer?.addEventListener('scroll', scheduleUpdate, { passive: true });
    window.addEventListener('scroll', scheduleUpdate, { passive: true });
    window.addEventListener('resize', scheduleUpdate);
    window.visualViewport?.addEventListener('resize', scheduleUpdate);
    window.visualViewport?.addEventListener('scroll', scheduleUpdate);
    scrollContainer?.addEventListener('animationend', scheduleUpdate);

    const resizeObserver =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(scheduleUpdate);
    [anchor, button, scrollContainer, topNavbar].forEach((element) => {
      if (element) resizeObserver?.observe(element);
    });

    const app = document.querySelector<HTMLElement>('.app');
    const mutationObserver = new MutationObserver(scheduleUpdate);
    [app, topNavbar].forEach((element) => {
      if (element) {
        mutationObserver.observe(element, {
          attributes: true,
          attributeFilter: ['class', 'style'],
        });
        element.addEventListener('transitionend', scheduleUpdate);
      }
    });

    return () => {
      window.cancelAnimationFrame(animationFrame);
      scrollContainer?.removeEventListener('scroll', scheduleUpdate);
      window.removeEventListener('scroll', scheduleUpdate);
      window.removeEventListener('resize', scheduleUpdate);
      window.visualViewport?.removeEventListener('resize', scheduleUpdate);
      window.visualViewport?.removeEventListener('scroll', scheduleUpdate);
      scrollContainer?.removeEventListener('animationend', scheduleUpdate);
      resizeObserver?.disconnect();
      mutationObserver.disconnect();
      [app, topNavbar].forEach((element) => {
        element?.removeEventListener('transitionend', scheduleUpdate);
      });
    };
  }, []);

  const buttonClassName = [
    'shuffle-play-button',
    className,
    isScrolled ? 'shuffle-play-button--scrolled' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const button = (
    <button
      ref={buttonRef}
      className={buttonClassName}
      type='button'
      disabled={disabled}
      style={
        fixedPosition
          ? {
              position: 'fixed',
              zIndex: 1050,
              margin: 0,
              ...fixedPosition,
              ...(isScrolled
                ? {
                    minWidth: 42,
                    minHeight: 42,
                    padding: 0,
                    gap: 0,
                    borderRadius: 999,
                  }
                : {}),
            }
          : undefined
      }
      onClick={onClick}
    >
      <span className='material-symbols-outlined' aria-hidden='true'>
        shuffle
      </span>
      <span className='shuffle-play-button__label'>Shuffle &amp; Play</span>
    </button>
  );

  return (
    <>
      <span
        ref={anchorRef}
        className='shuffle-play-button-anchor'
        style={anchorSize ?? undefined}
      />
      {createPortal(button, document.body)}
    </>
  );
};

export default ShufflePlayButton;
