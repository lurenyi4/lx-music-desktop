import { SYNC_CLOSE_CODE } from '@common/constants_sync'
import { registerUserApiActionEvent } from '@main/modules/sync/userApiEvent'

let unregisterLocalAction: (() => void) | null = null

export const registerEvent = (socket: LX.Sync.Client.Socket) => {
  unregisterEvent()
  unregisterLocalAction = registerUserApiActionEvent((action) => {
    if (!socket.moduleReadys?.userApi) return
    void socket.remoteQueueUserApi.onUserApiSyncAction(action).catch(err => {
      socket.moduleReadys.userApi = false
      socket.close(SYNC_CLOSE_CODE.failed)
      console.log(err.message)
    })
  })
}

export const unregisterEvent = () => {
  unregisterLocalAction?.()
  unregisterLocalAction = null
}
