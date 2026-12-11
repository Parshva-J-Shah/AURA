import type { Transition, Variants } from 'framer-motion';

export const snappySpring: Transition = {
  type: 'spring',
  stiffness: 420,
  damping: 32,
  mass: 0.8,
};

export const gentleSpring: Transition = {
  type: 'spring',
  stiffness: 220,
  damping: 26,
  mass: 1,
};

export const pageTransitionVariants: Variants = {
  initial: { opacity: 0, y: 10 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.24, ease: [0.22, 1, 0.36, 1] } },
  exit: { opacity: 0, y: -6, transition: { duration: 0.16 } },
};

export const cardInteractionProps = {
  whileHover: { y: -2, transition: { duration: 0.16 } },
  whileTap: { scale: 0.985, transition: { duration: 0.1 } },
};
