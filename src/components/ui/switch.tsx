"use client";;
import { Switch as SwitchPrimitive } from "@base-ui/react/switch";
import { cn } from "@/lib/utils";

export function Switch(
  {
    className,
    ...props
  }: any
) {
  return (
    <SwitchPrimitive.Root
      className={cn(
        "inline-flex h-[calc(var(--thumb-size)+2px)] w-[calc(var(--thumb-size)*2-2px)] shrink-0 items-center rounded-full p-px outline-none transition-[background-color] duration-(--t-fast) ease-(--ease-out) [--thumb-size:--spacing(5)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background data-disabled:cursor-not-allowed data-checked:bg-primary data-unchecked:bg-input data-disabled:opacity-64 sm:[--thumb-size:--spacing(4)]",
        className
      )}
      data-slot="switch"
      {...props}>
      <SwitchPrimitive.Thumb
        className={cn(
          "pointer-events-none block aspect-square h-full origin-left rounded-(--thumb-size) bg-foreground transition-[translate,background-color] duration-(--t-base) ease-(--ease-snap) data-checked:origin-[var(--thumb-size)_50%] data-checked:bg-primary-foreground data-checked:translate-x-[calc(var(--thumb-size)-4px)]"
        )}
        data-slot="switch-thumb" />
    </SwitchPrimitive.Root>
  );
}

export { SwitchPrimitive };
