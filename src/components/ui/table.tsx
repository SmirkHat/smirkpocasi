import { cn } from "@/lib/utils";

export function Table(
  {
    className,
    ...props
  }: any
) {
  return (
    <div
      className="relative w-full overflow-x-auto"
      data-slot="table-container">
      <table
        className={cn(
          "w-full caption-bottom text-sm",
          className
        )}
        data-slot="table"
        {...props} />
    </div>
  );
}

export function TableHeader(
  {
    className,
    ...props
  }: any
) {
  return (
    <thead
      className={cn("[&_tr]:border-b", className)}
      data-slot="table-header"
      {...props} />
  );
}

export function TableBody(
  {
    className,
    ...props
  }: any
) {
  return (
    <tbody
      className={cn(
        "relative [&_tr:last-child]:border-0",
        className
      )}
      data-slot="table-body"
      {...props} />
  );
}

export function TableFooter(
  {
    className,
    ...props
  }: any
) {
  return (
    <tfoot
      className={cn(
        "border-t bg-[color-mix(in_srgb,var(--card),var(--color-black)_2%)] font-medium dark:bg-[color-mix(in_srgb,var(--card),var(--color-white)_2%)] [&>tr]:last:border-b-0",
        className
      )}
      data-slot="table-footer"
      {...props} />
  );
}

export function TableRow(
  {
    className,
    ...props
  }: any
) {
  return (
    <tr
      className={cn(
        "relative border-b hover:bg-[color-mix(in_srgb,var(--background),var(--color-black)_2%)] data-[state=selected]:bg-[color-mix(in_srgb,var(--background),var(--color-black)_4%)] dark:data-[state=selected]:bg-[color-mix(in_srgb,var(--background),var(--color-white)_4%)] dark:hover:bg-[color-mix(in_srgb,var(--background),var(--color-white)_2%)]",
        className
      )}
      data-slot="table-row"
      {...props} />
  );
}

export function TableHead(
  {
    className,
    ...props
  }: any
) {
  return (
    <th
      className={cn(
        "h-10 whitespace-nowrap px-2.5 text-left align-middle font-medium text-muted-foreground leading-none has-[[role=checkbox]]:w-px last:has-[[role=checkbox]]:ps-0 first:has-[[role=checkbox]]:pe-0",
        className
      )}
      data-slot="table-head"
      {...props} />
  );
}

export function TableCell(
  {
    className,
    ...props
  }: any
) {
  return (
    <td
      className={cn(
        "whitespace-nowrap bg-clip-padding p-2.5 in-data-[slot=table-footer]:py-3.5 align-middle leading-none has-[[role=checkbox]]:w-px last:has-[[role=checkbox]]:ps-0 first:has-[[role=checkbox]]:pe-0",
        className
      )}
      data-slot="table-cell"
      {...props} />
  );
}

export function TableCaption(
  {
    className,
    ...props
  }: any
) {
  return (
    <caption
      className={cn(
        "mt-4 text-muted-foreground text-sm",
        className
      )}
      data-slot="table-caption"
      {...props} />
  );
}
