import { SYNC_CLOSE_CODE } from '@common/constants_sync'
import { registerSettingActionEvent } from '@main/modules/sync/settingEvent'

let unregisterLocalAction: (() => void) | null = null

export const registerEvent = (socket: LX.Sync.Client.Socket) => {
  unregisterEvent()
  unregisterLocalAction = registerSettingActionEvent((action) => {
    if (!socket.moduleReadys?.setting) return
    void socket.remoteQueueSetting.onSettingSyncAction(action).catch(err => {
      socket.moduleReadys.setting = false
      socket.close(SYNC_CLOSE_CODE.failed)
      console.log(err.message)
    })
  })
}

export const unregisterEvent = () => {
  unregisterLocalAction?.()
  unregisterLocalAction = null
}
