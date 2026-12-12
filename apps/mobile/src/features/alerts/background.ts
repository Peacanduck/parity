import * as BackgroundTask from 'expo-background-task'
import * as TaskManager from 'expo-task-manager'

import { readAlerts } from '@/features/alerts/alert-store'
import { checkAlerts } from '@/features/alerts/check-alerts'

const TASK = 'parity-price-alerts'

// Must be defined when the JavaScript loads, so Android can run it while the app is closed.
TaskManager.defineTask(TASK, async () => {
  try {
    await checkAlerts()
    return BackgroundTask.BackgroundTaskResult.Success
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed
  }
})

/** Android decides when to run it, at most every 15 minutes. Only kept while an alert is waiting. */
export async function syncAlertTask() {
  const waiting = readAlerts().some((alert) => alert.firedAt === null)
  const registered = await TaskManager.isTaskRegisteredAsync(TASK)
  if (waiting && !registered) await BackgroundTask.registerTaskAsync(TASK, { minimumInterval: 15 })
  if (!waiting && registered) await BackgroundTask.unregisterTaskAsync(TASK)
}
