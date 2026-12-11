export function Back({ onClick, light }: { onClick: () => void; light?: boolean }) {
  return (
    <button className={light ? "round glass" : "round grey"} onClick={onClick} aria-label="Back">
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3L5 8l5 5" stroke={light ? "#fff" : "#232023"} strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
    </button>
  );
}
