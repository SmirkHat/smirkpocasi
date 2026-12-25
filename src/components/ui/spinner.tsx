/** A sign that something is going on, without anything moving. */
export function Spinner({ className, ...props }: any) {
  return (
    <span role="status" aria-label="Načítání" className={className} {...props}>
      …
    </span>
  );
}
