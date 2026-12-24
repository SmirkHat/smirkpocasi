import { cn } from "@/lib/utils";

export function Skeleton(
  {
    className,
    ...props
  }
) {
  return (
    <div
      className={cn(
        "animate-skeleton rounded-sm bg-muted",
        className
      )}
      data-slot="skeleton"
      {...props} />
  );
}
