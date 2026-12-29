/** Shared with the script that draws the page before the app has loaded: any difference would be seen as a jump. */
export const HOME_GRID_CLASS =
  'mx-auto grid w-full max-w-6xl grid-cols-1 items-start gap-3 px-3 pt-3 sm:gap-4 sm:px-6 sm:pt-4 lg:grid-cols-[7fr_5fr] lg:px-8'
/** Two columns on a wide screen, each as long as it is. On a phone they dissolve and `order` puts their parts in a row. */
export const COLUMN_CLASS = 'contents lg:flex lg:min-w-0 lg:flex-col lg:gap-4'
