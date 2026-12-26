import { useEffect, useRef } from "react";
import {
  AnimatePresence,
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
} from "motion/react";

const ease = [0.22, 1, 0.36, 1];
const motionElements = {
  article: motion.article,
  div: motion.div,
  section: motion.section,
};

const staggerContainer = {
  hidden: {},
  visible: {
    transition: { delayChildren: 0.035, staggerChildren: 0.055 },
  },
};

const staggerItem = {
  hidden: { opacity: 0, y: 12 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.36, ease } },
};

export const RouteTransition = ({ children, routeKey }) => {
  const reduceMotion = useReducedMotion();
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={routeKey}
        className="route-transition"
        initial={reduceMotion ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        exit={reduceMotion ? { opacity: 1 } : { opacity: 0, y: -4 }}
        transition={{ duration: reduceMotion ? 0 : 0.18, ease }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
};

export const ScrollReveal = ({
  as = "div",
  children,
  className = "",
  delay = 0,
  ...props
}) => {
  const Element = motionElements[as] || motion.div;
  const reduceMotion = useReducedMotion();
  return (
    <Element
      className={className}
      initial={reduceMotion ? false : { opacity: 0, y: 14 }}
      whileInView={reduceMotion ? undefined : { opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.12 }}
      transition={{ duration: reduceMotion ? 0 : 0.42, delay, ease }}
      {...props}
    >
      {children}
    </Element>
  );
};

export const StaggerGroup = ({ children, className = "", ...props }) => {
  const reduceMotion = useReducedMotion();
  return (
    <motion.div
      className={className}
      variants={staggerContainer}
      initial={reduceMotion ? false : "hidden"}
      whileInView={reduceMotion ? undefined : "visible"}
      viewport={{ once: true, amount: 0.1 }}
      {...props}
    >
      {children}
    </motion.div>
  );
};

export const StaggerItem = ({
  as = "div",
  children,
  className = "",
  ...props
}) => {
  const Element = motionElements[as] || motion.div;
  return (
    <Element className={className} variants={staggerItem} {...props}>
      {children}
    </Element>
  );
};

export const AnimatedCounter = ({ value, formatValue, ...props }) => {
  const reduceMotion = useReducedMotion();
  const count = useMotionValue(0);
  const formatRef = useRef(formatValue);
  formatRef.current = formatValue;
  const display = useTransform(count, (current) =>
    formatRef.current
      ? formatRef.current(current)
      : Math.round(current).toLocaleString()
  );
  const target = Number(value);
  const numericTarget = Number.isFinite(target) ? target : 0;

  useEffect(() => {
    if (reduceMotion) {
      count.set(numericTarget);
      return undefined;
    }
    const controls = animate(count, numericTarget, {
      duration: 0.62,
      ease,
    });
    return () => controls.stop();
  }, [count, numericTarget, reduceMotion]);

  return (
    <motion.span aria-live="off" {...props}>
      {display}
    </motion.span>
  );
};

export const ToastNotification = ({
  toast,
  onClick,
  onDismiss,
  label,
}) => {
  const reduceMotion = useReducedMotion();
  return (
    <AnimatePresence initial={false}>
      {toast && (
        <motion.button
          key={toast.id || toast._id || `${toast.title}-${toast.message}`}
          className="toast-card"
          onClick={onClick}
          type="button"
          initial={reduceMotion ? false : { opacity: 0, x: 18, y: 10 }}
          animate={{ opacity: 1, x: 0, y: 0 }}
          exit={reduceMotion ? { opacity: 1 } : { opacity: 0, x: 18, y: 8 }}
          transition={{ duration: reduceMotion ? 0 : 0.2, ease }}
        >
          <span className="toast-kicker">{label}</span>
          <strong>{toast.title}</strong>
          <span>{toast.message}</span>
          <span
            className="toast-close"
            onClick={(event) => {
              event.stopPropagation();
              onDismiss();
            }}
          >
            ×
          </span>
        </motion.button>
      )}
    </AnimatePresence>
  );
};
