import { apiUrl } from '@/lib/apiBase'
import { badAnswer } from '@/utils/loadFailure'
export async function fetchMeteostatHistory(location) {
  const response = await fetch(apiUrl(`/api/meteostat?lat=${location.lat}&lon=${location.lon}`));
  if (response.status === 501) {
    return { disabled: true, days: [], station: null, attribution: null };
  }
  if (!response.ok) throw badAnswer(response);
  return response.json();
}
