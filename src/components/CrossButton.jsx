import { Cross } from './icons.jsx';

/** A small cross that takes something away. "label" says what, because the cross alone does not. */
export default function CrossButton({ label, onClick, className = '' }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} className={`grid size-8 shrink-0 place-items-center rounded text-dim hover:bg-hover hover:text-ink ${className}`}>
      <Cross />
    </button>
  );
}
