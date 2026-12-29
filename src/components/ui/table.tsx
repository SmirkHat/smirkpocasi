import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'
import { part } from './part'

export function Table({ className, ...props }: ComponentProps<'table'>) {
  return (
    <div className="relative w-full overflow-x-auto">
      <table className={cn('w-full text-sm', className)} {...props} />
    </div>
  )
}

export const TableHeader = part('thead', 'table-header', 'border-b')
export const TableBody = part('tbody', 'table-body', 'relative')
export const TableRow = part('tr', 'table-row', 'relative border-b last:border-0 transition-colors duration-(--t-fast) hover:bg-foreground/4')
export const TableHead = part('th', 'table-head', 'h-10 px-2.5 text-left align-middle leading-none font-medium whitespace-nowrap text-muted-foreground')
export const TableCell = part('td', 'table-cell', 'p-2.5 align-middle leading-none whitespace-nowrap')
