import { SYNC_CLOSE_CODE } from '@common/constants_sync'
import { registerUserApiActionEvent } from '@main/modules/sync/userApiEvent'

let unregisterLocalAction: (() => void) | null = null

const sendAction = (wss: LX.Sync.Server.SocketServer, action: LX.Sync.UserApi.ActionUserApi) => {
  for (const client of wss.clients) {
    if (!client.moduleReadys?.userApi) continue
    void client.remoteQueueUserApi.onUserApiSyncAction(action).catch(err => {
      client.close(SYNC_CLOSE_CODE.failed)
      console.log(err.message)
    })
  }
}

export const registerEvent = (wss: LX.Sync.Server.SocketServer) => {
  unregisterEvent()
  unregisterLocalAction = registerUserApiActionEvent((action) => {
    sendAction(wss, action)
  })
}

export const unregisterEvent = () => {
  unregisterLocalAction?.()
  unregisterLocalAction = null
}
