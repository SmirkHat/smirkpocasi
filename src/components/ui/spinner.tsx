import { Loader2Icon } from "lucide-react";
import { cn } from "@/lib/utils";

export function Spinner(
  {
    className,
    ...props
  }: any
) {
  return (
    <Loader2Icon
      aria-label="Načítání"
      className={cn("animate-spin", className)}
      role="status"
      {...props} />
  );
}
