/** Shared motion constants. Durations in ms.
 *
 * Animate only: list/row entrance (fade + 4px rise), hero number count-up,
 * chat messages arriving, upload/processing progress. Everything else is
 * instant or a plain CSS transition. Respect prefers-reduced-motion. */
import type { Easing } from 'framer-motion';

export const DURATION_FAST = 150;
export const DURATION_BASE = 250;

export const EASE: Easing = [0.2, 0, 0, 1];
