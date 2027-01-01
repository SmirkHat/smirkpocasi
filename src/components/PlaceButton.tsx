import { Button } from '@/components/ui/button'
import { IconMapPinFilled } from '@/components/ui/icons'
import { useUiStore } from '../store/uiStore'
import { useWeatherStore } from '../store/weatherStore'
import { formatPlaceName } from '../utils/formatters'

/** The chosen place in the header of a page. A tap opens the picker. */
export function PlaceButton() {
  const openLocationPicker = useUiStore((state) => state.openLocationPicker)
  const name = useWeatherStore((state) => state.location?.name)
  const placeName = formatPlaceName(name) || 'Vybraná poloha'
  return (
    <Button
      variant="secondary"
      size="sm"
      // The title has priority over a name like "Brandýs nad Labem-Stará Boleslav".
      className="max-w-[55vw] sm:max-w-sm"
      onClick={openLocationPicker}
      aria-haspopup="dialog"
      aria-label={`Změnit místo: ${placeName}`}
    >
      <IconMapPinFilled aria-hidden="true" />
      <span className="truncate">{placeName}</span>
    </Button>
  )
}
