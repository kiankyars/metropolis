import { stationTrials } from './stress.js'

self.onmessage = ({ data }) => {
  try {
    for (const result of stationTrials(data)) self.postMessage({ kind: 'result', result })
    self.postMessage({ kind: 'done' })
  } catch (error) {
    self.postMessage({ kind: 'error', message: error instanceof Error ? error.message : String(error) })
  } finally {
    // This is a one-shot worker. Release the network and routing profiles.
    self.close()
  }
}
