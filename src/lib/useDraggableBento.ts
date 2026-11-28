import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';

export interface CardBox {
  origLeft: number;
  origTop: number;
  width: number;
  height: number;
  dx: number;
  dy: number;
}

export interface FrozenBentoLayout {
  containerWidth: number;
  containerHeight: number;
  cards: Record<string, CardBox>;
}

const DRAG_THRESHOLD_PX = 6;
const MIN_GAP_PX = 12;
const RETURN_DURATION_MS = 250;

const INTERACTIVE_SELECTOR =
  'button, a, input, textarea, label, select, [role="button"], [role="radio"], [data-drag-ignore="true"]';

export function hasMovedCards(layout: FrozenBentoLayout | null): boolean {
  if (!layout) return false;
  return Object.values(layout.cards).some(
    (box) => Math.abs(box.dx) > 0.5 || Math.abs(box.dy) > 0.5,
  );
}

export function useDesktopBentoCapabilities(): {
  enabled: boolean;
  reducedMotion: boolean;
} {
  const getEnabled = () => {
    if (typeof window === 'undefined') return false;
    return (
      window.innerWidth >= 1024 &&
      window.matchMedia('(pointer: fine)').matches
    );
  };

  const getReducedMotion = () => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  };

  const [enabled, setEnabled] = useState<boolean>(getEnabled);
  const [reducedMotion, setReducedMotion] = useState<boolean>(getReducedMotion);

  useEffect(() => {
    const finePointerMq = window.matchMedia('(pointer: fine)');
    const reducedMotionMq = window.matchMedia('(prefers-reduced-motion: reduce)');

    const updateEnabled = () => {
      setEnabled(window.innerWidth >= 1024 && finePointerMq.matches);
    };
    const updateReducedMotion = () => {
      setReducedMotion(reducedMotionMq.matches);
    };

    updateEnabled();
    updateReducedMotion();

    window.addEventListener('resize', updateEnabled);
    finePointerMq.addEventListener('change', updateEnabled);
    reducedMotionMq.addEventListener('change', updateReducedMotion);

    return () => {
      window.removeEventListener('resize', updateEnabled);
      finePointerMq.removeEventListener('change', updateEnabled);
      reducedMotionMq.removeEventListener('change', updateReducedMotion);
    };
  }, []);

  return { enabled, reducedMotion };
}

interface ActiveDragState {
  cardId: string;
  dx: number;
  dy: number;
  isInvalid: boolean;
}

interface ReturningCardState {
  cardId: string;
  dx: number;
  dy: number;
}

interface UseDraggableBentoOptions {
  cardIds: readonly string[];
  layout: FrozenBentoLayout | null;
  onLayoutChange: (next: FrozenBentoLayout | null) => void;
  enabled: boolean;
  reducedMotion: boolean;
  resetSignal: number;
}

export function useDraggableBento({
  cardIds,
  layout,
  onLayoutChange,
  enabled,
  reducedMotion,
  resetSignal,
}: UseDraggableBentoOptions) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const cardElsRef = useRef<Record<string, HTMLElement | null>>({});
  const layoutRef = useRef<FrozenBentoLayout | null>(layout);
  layoutRef.current = layout;

  const [activeDrag, setActiveDrag] = useState<ActiveDragState | null>(null);
  const [returningCard, setReturningCard] = useState<ReturningCardState | null>(null);
  const [isResetting, setIsResetting] = useState(false);

  const suppressClickUntilRef = useRef(0);
  const returnTimerRef = useRef<number | null>(null);
  const resetTimerRef = useRef<number | null>(null);
  const lastResetSignalRef = useRef(resetSignal);

  const clearTimers = useCallback(() => {
    if (returnTimerRef.current !== null) {
      window.clearTimeout(returnTimerRef.current);
      returnTimerRef.current = null;
    }
    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearTimers();
      document.body.classList.remove('bento-dragging-body');
    };
  }, [clearTimers]);

  // Clear transient drag state if disabled (e.g., resized < 1024px)
  useEffect(() => {
    if (!enabled) {
      clearTimers();
      setActiveDrag(null);
      setReturningCard(null);
      setIsResetting(false);
      document.body.classList.remove('bento-dragging-body');
    }
  }, [enabled, clearTimers]);

  // Handle "RESET LAYOUT" signal from header
  useEffect(() => {
    if (resetSignal === lastResetSignalRef.current) return;
    lastResetSignalRef.current = resetSignal;

    const current = layoutRef.current;
    if (!current) return;

    clearTimers();
    setActiveDrag(null);
    setReturningCard(null);
    document.body.classList.remove('bento-dragging-body');

    if (reducedMotion) {
      setIsResetting(false);
      onLayoutChange(null);
      return;
    }

    const zeroedCards: Record<string, CardBox> = {};
    for (const [id, box] of Object.entries(current.cards)) {
      zeroedCards[id] = { ...box, dx: 0, dy: 0 };
    }
    setIsResetting(true);
    onLayoutChange({
      containerWidth: current.containerWidth,
      containerHeight: current.containerHeight,
      cards: zeroedCards,
    });

    resetTimerRef.current = window.setTimeout(() => {
      resetTimerRef.current = null;
      setIsResetting(false);
      onLayoutChange(null);
    }, RETURN_DURATION_MS + 15);
  }, [resetSignal, reducedMotion, onLayoutChange, clearTimers]);

  const registerCardRef = useCallback(
    (cardId: string) => (el: HTMLElement | null) => {
      cardElsRef.current[cardId] = el;
    },
    [],
  );

  const measureAndFreezeLayout = useCallback((): FrozenBentoLayout | null => {
    const container = containerRef.current;
    if (!container) return null;

    const containerRect = container.getBoundingClientRect();
    const cards: Record<string, CardBox> = {};

    for (const id of cardIds) {
      const el = cardElsRef.current[id];
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      cards[id] = {
        origLeft: rect.left - containerRect.left,
        origTop: rect.top - containerRect.top,
        width: rect.width,
        height: rect.height,
        dx: 0,
        dy: 0,
      };
    }

    return {
      containerWidth: containerRect.width,
      containerHeight: containerRect.height,
      cards,
    };
  }, [cardIds]);

  const checkSpotInvalid = useCallback(
    (
      cardId: string,
      candidateDx: number,
      candidateDy: number,
      frozen: FrozenBentoLayout,
    ): boolean => {
      const container = containerRef.current;
      const box = frozen.cards[cardId];
      if (!container || !box) return true;

      const containerRect = container.getBoundingClientRect();
      const cardEl = cardElsRef.current[cardId];
      const liveWidth = cardEl ? cardEl.offsetWidth : box.width;
      const liveHeight = cardEl ? cardEl.offsetHeight : box.height;

      const candLeft = box.origLeft + candidateDx;
      const candTop = box.origTop + candidateDy;
      const candRight = candLeft + liveWidth;
      const candBottom = candTop + liveHeight;

      // Viewport boundary checks (below sticky header, inside visible viewport)
      const headerEl = document.querySelector<HTMLElement>('header[data-app-header]');
      const headerBottom = headerEl ? headerEl.getBoundingClientRect().bottom : 68;
      const viewportWidth = document.documentElement.clientWidth;
      const viewportHeight = window.innerHeight;

      const vpLeft = containerRect.left + candLeft;
      const vpTop = containerRect.top + candTop;
      const vpRight = vpLeft + liveWidth;
      const vpBottom = vpTop + liveHeight;

      if (
        vpLeft < 0 ||
        vpRight > viewportWidth ||
        vpTop < headerBottom ||
        vpBottom > viewportHeight
      ) {
        return true;
      }

      // Collision checks against every other card with 12px minimum gap
      for (const [otherId, otherBox] of Object.entries(frozen.cards)) {
        if (otherId === cardId) continue;
        const otherEl = cardElsRef.current[otherId];
        const otherWidth = otherEl ? otherEl.offsetWidth : otherBox.width;
        const otherHeight = otherEl ? otherEl.offsetHeight : otherBox.height;

        const otherLeft = otherBox.origLeft + otherBox.dx;
        const otherTop = otherBox.origTop + otherBox.dy;
        const otherRight = otherLeft + otherWidth;
        const otherBottom = otherTop + otherHeight;

        const overlaps =
          candLeft < otherRight + MIN_GAP_PX &&
          candRight > otherLeft - MIN_GAP_PX &&
          candTop < otherBottom + MIN_GAP_PX &&
          candBottom > otherTop - MIN_GAP_PX;

        if (overlaps) return true;
      }

      return false;
    },
    [],
  );

  const handleCardPointerDown = useCallback(
    (cardId: string, e: ReactPointerEvent<HTMLElement>) => {
      if (!enabled || isResetting) return;
      if (e.button !== 0 || e.pointerType === 'touch') return;

      const cardEl = cardElsRef.current[cardId];
      if (!cardEl) return;

      const target = e.target as HTMLElement | null;
      if (target) {
        const interactive = target.closest(INTERACTIVE_SELECTOR);
        if (interactive && cardEl.contains(interactive) && interactive !== cardEl) {
          return;
        }
      }

      const pointerId = e.pointerId;
      const startClientX = e.clientX;
      const startClientY = e.clientY;
      let hasStartedDrag = false;
      let frozenSnapshot: FrozenBentoLayout | null = layoutRef.current;
      let baseDx = frozenSnapshot?.cards[cardId]?.dx ?? 0;
      let baseDy = frozenSnapshot?.cards[cardId]?.dy ?? 0;
      let latestDx = baseDx;
      let latestDy = baseDy;
      let latestInvalid = false;

      const onPointerMove = (moveEvent: PointerEvent) => {
        if (moveEvent.pointerId !== pointerId) return;

        const deltaX = moveEvent.clientX - startClientX;
        const deltaY = moveEvent.clientY - startClientY;

        if (!hasStartedDrag) {
          if (Math.hypot(deltaX, deltaY) <= DRAG_THRESHOLD_PX) return;

          hasStartedDrag = true;
          clearTimers();
          setReturningCard(null);

          if (!frozenSnapshot) {
            const measured = measureAndFreezeLayout();
            if (!measured || !measured.cards[cardId]) {
              cleanup();
              return;
            }
            frozenSnapshot = measured;
            layoutRef.current = measured;
            onLayoutChange(measured);
            baseDx = 0;
            baseDy = 0;
          } else {
            baseDx = frozenSnapshot.cards[cardId]?.dx ?? 0;
            baseDy = frozenSnapshot.cards[cardId]?.dy ?? 0;
          }

          try {
            cardEl.setPointerCapture(pointerId);
          } catch {
            // Pointer may already be released in edge cases
          }
          window.getSelection()?.removeAllRanges();
          document.body.classList.add('bento-dragging-body');
        }

        if (!frozenSnapshot) return;

        latestDx = baseDx + deltaX;
        latestDy = baseDy + deltaY;
        latestInvalid = checkSpotInvalid(cardId, latestDx, latestDy, frozenSnapshot);

        setActiveDrag({
          cardId,
          dx: latestDx,
          dy: latestDy,
          isInvalid: latestInvalid,
        });
      };

      const finishDrag = (cancelled: boolean) => {
        cleanup();

        if (!hasStartedDrag || !frozenSnapshot) return;

        suppressClickUntilRef.current = performance.now() + 140;

        try {
          if (cardEl.hasPointerCapture(pointerId)) {
            cardEl.releasePointerCapture(pointerId);
          }
        } catch {
          // Ignore release failures
        }
        document.body.classList.remove('bento-dragging-body');

        const finalInvalid =
          cancelled || checkSpotInvalid(cardId, latestDx, latestDy, frozenSnapshot);

        if (finalInvalid) {
          setActiveDrag(null);
          const alreadyMovedElsewhere = hasMovedCards(frozenSnapshot);

          if (reducedMotion) {
            if (!alreadyMovedElsewhere) {
              onLayoutChange(null);
            }
            return;
          }

          setReturningCard({ cardId, dx: baseDx, dy: baseDy });
          returnTimerRef.current = window.setTimeout(() => {
            returnTimerRef.current = null;
            setReturningCard(null);
            if (!alreadyMovedElsewhere) {
              onLayoutChange(null);
            }
          }, RETURN_DURATION_MS + 15);
        } else {
          const updated: FrozenBentoLayout = {
            containerWidth: frozenSnapshot.containerWidth,
            containerHeight: frozenSnapshot.containerHeight,
            cards: {
              ...frozenSnapshot.cards,
              [cardId]: {
                ...frozenSnapshot.cards[cardId],
                dx: latestDx,
                dy: latestDy,
              },
            },
          };
          layoutRef.current = updated;
          onLayoutChange(updated);
          setActiveDrag(null);
        }
      };

      const onPointerUp = (upEvent: PointerEvent) => {
        if (upEvent.pointerId !== pointerId) return;
        finishDrag(false);
      };

      const onPointerCancel = (cancelEvent: PointerEvent) => {
        if (cancelEvent.pointerId !== pointerId) return;
        finishDrag(true);
      };

      const cleanup = () => {
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerCancel);
      };

      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerCancel);
    },
    [
      enabled,
      isResetting,
      clearTimers,
      measureAndFreezeLayout,
      onLayoutChange,
      checkSpotInvalid,
      reducedMotion,
    ],
  );

  const shouldSuppressClick = useCallback(() => {
    return performance.now() < suppressClickUntilRef.current;
  }, []);

  const isFrozen = enabled && layout !== null;

  const containerStyle: CSSProperties | undefined = isFrozen
    ? {
        width: `${layout.containerWidth}px`,
        height: `${layout.containerHeight}px`,
      }
    : undefined;

  const getCardInteractionProps = (cardId: string) => {
    const isDragging = activeDrag?.cardId === cardId;
    const isReturning = returningCard?.cardId === cardId;
    const box = isFrozen ? layout.cards[cardId] : undefined;

    let style: CSSProperties | undefined;
    if (isFrozen && box) {
      const renderDx = isDragging
        ? activeDrag.dx
        : isReturning
          ? returningCard.dx
          : box.dx;
      const renderDy = isDragging
        ? activeDrag.dy
        : isReturning
          ? returningCard.dy
          : box.dy;

      const scaleSuffix = isDragging && !reducedMotion ? ' scale(1.02)' : '';
      const transitionValue = reducedMotion
        ? 'none'
        : isDragging
          ? 'box-shadow 150ms ease, outline-color 150ms ease'
          : isReturning || isResetting
            ? `transform ${RETURN_DURATION_MS}ms ease-out, box-shadow 200ms ease, outline-color 150ms ease`
            : undefined;

      style = {
        position: 'absolute',
        left: `${box.origLeft}px`,
        top: `${box.origTop}px`,
        width: `${box.width}px`,
        minHeight: `${box.height}px`,
        transform: `translate3d(${renderDx}px, ${renderDy}px, 0)${scaleSuffix}`,
        zIndex: isDragging ? 25 : isReturning || isResetting ? 15 : 1,
        transition: transitionValue,
        willChange: isDragging || isReturning || isResetting ? 'transform' : undefined,
      };
    }

    const extraClasses: string[] = [];
    if (enabled) {
      extraClasses.push('bento-card-grabbable');
    }
    if (isDragging) {
      extraClasses.push('bento-card-dragging');
      extraClasses.push(
        activeDrag.isInvalid ? 'bento-card-invalid' : 'bento-card-valid',
      );
    }

    return {
      ref: registerCardRef(cardId),
      style,
      extraClassName: extraClasses.join(' '),
      onPointerDown: enabled
        ? (e: ReactPointerEvent<HTMLElement>) => handleCardPointerDown(cardId, e)
        : undefined,
    };
  };

  return {
    containerRef,
    isFrozen,
    containerStyle,
    getCardInteractionProps,
    shouldSuppressClick,
  };
}
