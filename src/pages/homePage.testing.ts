import { homeFields, type HomeStage } from '../utils/homeFields'

/** What `useHomeBundle` returns once it holds this answer. */
export function answeredWith(bundle, stage: HomeStage = 'ready') {
  return { ...homeFields(bundle), stage, error: null, refresh: async () => undefined }
}
