import { useMemo } from 'react'
import { LiScreenerDataService, type DataService } from '@/api/common/data.service'

/**
 * DataService для warmup-свечей реплея (Alor).
 */
export function useDataService(): DataService {
  return useMemo(() => new LiScreenerDataService(), [])
}
