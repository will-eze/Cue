import React, { useState, useRef, useEffect } from 'react';

// Renders heavy children (a live SlidePreview with its overlays) only while they are near the viewport. They go again when
// scrolled well away: a gallery that kept them all held about 250 MB. The placeholder is the same size, so nothing jumps.
export default function LazyVisible({ children, placeholder = null, className = '', rootMargin = '150px' }) {
  const ref = useRef(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const io = new IntersectionObserver((entries) => setShown(entries.at(-1).isIntersecting), { root: ref.current.closest('.overflow-y-auto'), rootMargin }); // the margin only counts from the box that scrolls
    io.observe(ref.current);
    return () => io.disconnect();
  }, [rootMargin]);
  return <div ref={ref} className={className}>{shown ? children : placeholder}</div>;
}
