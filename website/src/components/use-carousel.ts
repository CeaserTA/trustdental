import { useCallback, useEffect, useRef, useState } from 'react';

export function useCarousel(count: number, initialCentered = 0) {
  const list = useRef<HTMLUListElement>(null);
  const [state, setState] = useState({ start: true, end: true, centered: initialCentered });

  useEffect(() => {
    const element = list.current;
    if (!element) return;
    const update = () => {
      const start = element.scrollLeft <= 2;
      const end = element.scrollLeft + element.clientWidth >= element.scrollWidth - 2;
      const bounds = element.getBoundingClientRect();
      const middle = bounds.left + bounds.width / 2;
      let centered = 0;
      let nearest = Infinity;
      Array.from(element.children).forEach((child, index) => {
        const { left, width } = child.getBoundingClientRect();
        const distance = Math.abs(left + width / 2 - middle);
        if (distance < nearest - 1) {
          nearest = distance;
          centered = index;
        }
      });
      setState((previous) => (
        previous.start === start && previous.end === end && previous.centered === centered
          ? previous
          : { start, end, centered }
      ));
    };
    const observer = new ResizeObserver(update);
    observer.observe(element);
    element.addEventListener('scroll', update, { passive: true });
    return () => {
      observer.disconnect();
      element.removeEventListener('scroll', update);
    };
  }, [count]);

  const move = useCallback((direction: 1 | -1) => {
    const element = list.current;
    const [first, second] = element?.children ?? [];
    if (!element || !first || !second) return;
    const step = second.getBoundingClientRect().left - first.getBoundingClientRect().left;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    element.scrollBy({ left: direction * step, behavior: reduced ? 'auto' : 'smooth' });
  }, []);

  return { list, move, ...state, scrollable: !state.start || !state.end };
}
