"use client";;
import { Tabs as TabsPrimitive } from "@base-ui/react/tabs";
import { cn } from "@/lib/utils";

export function Tabs(
  {
    className,
    ...props
  }: any
) {
  return (
    <TabsPrimitive.Root
      className={cn("flex flex-col gap-2 data-[orientation=vertical]:flex-row", className)}
      data-slot="tabs"
      {...props} />
  );
}

export function TabsList(
  {
    variant = "default",
    className,
    children,
    ...props
  }: any
) {
  return (
    <TabsPrimitive.List
      className={cn(
        "relative z-0 flex w-fit items-center justify-center gap-x-0.5 text-muted-foreground",
        "data-[orientation=vertical]:flex-col",
        variant === "default"
          ? "rounded-lg bg-foreground/7 p-0.5"
          : "data-[orientation=vertical]:px-1 data-[orientation=horizontal]:py-1",
        className
      )}
      data-slot="tabs-list"
      data-variant={variant}
      {...props}>
      {children}
      <TabsPrimitive.Indicator
        className={cn(
          "absolute bottom-0 left-0 h-(--active-tab-height) w-(--active-tab-width) translate-x-(--active-tab-left) -translate-y-(--active-tab-bottom) transition-[transform,width,height] duration-(--t-base) ease-(--ease-snap)",
          variant === "underline"
            ? "z-10 bg-primary data-[orientation=horizontal]:h-0.5 data-[orientation=vertical]:w-0.5 data-[orientation=vertical]:-translate-x-px data-[orientation=horizontal]:translate-y-px"
            : "-z-1 rounded-[calc(var(--radius-lg)-2px)] bg-input"
        )}
        data-slot="tab-indicator" />
    </TabsPrimitive.List>
  );
}

export function TabsTab(
  {
    className,
    ...props
  }: any
) {
  return (
    <TabsPrimitive.Tab
      className={cn(
        "relative flex h-9 shrink-0 grow cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-[calc(var(--radius-lg)-2px)] border border-transparent px-[calc(--spacing(2.5)-1px)] font-medium text-base outline-none transition-[color,background-color,transform] duration-(--t-fast) ease-(--ease-out) active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-ring data-disabled:pointer-events-none data-[orientation=vertical]:w-full data-[orientation=vertical]:justify-start data-active:text-foreground data-disabled:opacity-64 sm:h-8 sm:text-sm [&_svg:not([class*='size-'])]:size-4.5 sm:[&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:-mx-0.5 [&_svg]:shrink-0",
        // Text color only on hover — active chip comes from TabsList Indicator, not hover fill.
        "hover:text-foreground",
        // A finger gets 44 px also where the tab is drawn lower.
        "pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:top-1/2 pointer-coarse:after:h-11 pointer-coarse:after:-translate-y-1/2",
        // The server cannot measure the tabs: until the sliding highlight comes, the chosen tab carries the colour itself.
        "[[data-slot=tabs-list]:has(>[data-slot=tab-indicator][hidden])_&]:data-active:bg-input",
        className
      )}
      data-slot="tabs-tab"
      {...props} />
  );
}

export function TabsPanel(
  {
    className,
    ...props
  }: any
) {
  return (
    <TabsPrimitive.Panel
      className={cn("motion-fade flex-1 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring", className)}
      data-slot="tabs-content"
      {...props} />
  );
}

export { TabsPrimitive, TabsTab as TabsTrigger, TabsPanel as TabsContent };
