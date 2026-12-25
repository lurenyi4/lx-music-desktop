import { SYNC_CLOSE_CODE } from '@common/constants_sync'
import { registerSettingActionEvent } from '@main/modules/sync/settingEvent'

let unregisterLocalAction: (() => void) | null = null

const sendAction = (wss: LX.Sync.Server.SocketServer, action: LX.Sync.Setting.ActionSetting) => {
  for (const client of wss.clients) {
    if (!client.moduleReadys?.setting) continue
    void client.remoteQueueSetting.onSettingSyncAction(action).catch(err => {
      client.close(SYNC_CLOSE_CODE.failed)
      console.log(err.message)
    })
  }
}

export const registerEvent = (wss: LX.Sync.Server.SocketServer) => {
  unregisterEvent()
  unregisterLocalAction = registerSettingActionEvent((action) => {
    sendAction(wss, action)
  })
}

export const unregisterEvent = () => {
  unregisterLocalAction?.()
  unregisterLocalAction = null
}
