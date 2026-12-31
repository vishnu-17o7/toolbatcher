/** A T that is also a hammer. The same drawing is in public/icon.svg. */
export const Mark = ({ className }) => (
  <svg viewBox="0 0 32 32" aria-hidden="true" className={className}>
    <rect width="32" height="32" rx="6" fill="#ffd21e" />
    <path d="M4.5 6h5v1.3H21c3.9 0 6.3 1.7 7 5.4-2-1.5-4.2-2.1-7-2.1h-1.5v15.9h-7V13.7h-3V15h-5z" />
  </svg>
);

/** Beside text they stand on its line, as high as its figures. */
const Icon = ({ children, className = 'size-[0.85em] align-[-0.07em]' }) => (
  <svg viewBox="0 0 12 12" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" className={`inline-block shrink-0 ${className}`}>{children}</svg>
);

export const Cross = () => <Icon className="size-3"><path d="m2 2 8 8M10 2l-8 8" /></Icon>;
export const Alarm = () => <Icon><path fill="currentColor" stroke="none" d="M6 .6 12 11.4H0z" /></Icon>;
/** The quieter one: not in the tool itself, but in something that comes along with it. */
export const Hint = () => <Icon><path strokeLinejoin="round" strokeWidth="1.4" d="M6 1.9 11 10.7H1z" /></Icon>;
export const Checked = () => <Icon><path d="M1.5 6.5 4.5 9.5 10.5 2.5" /></Icon>;
export const Unchecked = () => <Icon><circle cx="6" cy="6" r="4.7" strokeDasharray="2.2 1.5" /></Icon>;
