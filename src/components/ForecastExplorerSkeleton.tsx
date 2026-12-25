import { Card, CardHeader, CardPanel, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

/** Lives apart from ForecastExplorer so showing it does not pull in the chart library. */
export function ForecastExplorerSkeleton() {
  return (
    <Card aria-busy="true" aria-label="Načítání předpovědi na týden">
      <CardHeader className="px-4 pb-1! sm:px-6">
        <CardTitle>Týden</CardTitle>
      </CardHeader>
      <CardPanel className="px-4 pb-2 sm:px-6">
        <div aria-hidden="true">
          {Array.from({ length: 7 }, (_, index) => (
            <div
              key={index}
              className="grid min-h-14 grid-cols-[4.75rem_2rem_2.75rem_minmax(0,1fr)_1rem] items-center gap-x-2 border-t border-border/70 first:border-0 sm:grid-cols-[8rem_2.25rem_3.5rem_minmax(0,1fr)_1.25rem] sm:gap-x-3"
            >
              <span className="space-y-1.5">
                <Skeleton className="h-4 w-14" />
                <Skeleton className="h-3 w-16" />
              </span>
              <Skeleton className="size-8 rounded-full" />
              <Skeleton className="ml-auto h-4 w-8" />
              <Skeleton className="h-4 w-full" />
            </div>
          ))}
        </div>
      </CardPanel>
    </Card>
  );
}
