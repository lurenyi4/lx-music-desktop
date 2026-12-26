import { SYNC_CLOSE_CODE } from '@common/constants_sync'
import { registerManualVersionActionEvent } from '@main/modules/sync/manualVersionEvent'

let unregisterLocalAction: (() => void) | null = null

const sendAction = (wss: LX.Sync.Server.SocketServer, action: LX.Sync.ManualVersion.ActionManualVersion) => {
  for (const client of wss.clients) {
    if (!client.moduleReadys?.manualVersion) continue
    void client.remoteQueueManualVersion.onManualVersionSyncAction(action).catch(err => {
      client.close(SYNC_CLOSE_CODE.failed)
      console.log(err.message)
    })
  }
}

export const registerEvent = (wss: LX.Sync.Server.SocketServer) => {
  unregisterEvent()
  unregisterLocalAction = registerManualVersionActionEvent((action) => {
    sendAction(wss, action)
  })
}

export const unregisterEvent = () => {
  unregisterLocalAction?.()
  unregisterLocalAction = null
}
