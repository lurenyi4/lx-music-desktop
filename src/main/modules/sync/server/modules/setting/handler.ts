import { SYNC_CLOSE_CODE } from '@common/constants_sync'
import { handleRemoteSettingAction } from '@main/modules/sync/settingEvent'

const handler: LX.Sync.ServerSyncHandlerSettingActions<LX.Sync.Server.Socket> = {
  async onSettingSyncAction(socket, action) {
    if (!socket.moduleReadys.setting) return
    await handleRemoteSettingAction(action)
    const currentUserName = socket.userInfo.name
    const currentId = socket.keyInfo.clientId
    socket.broadcast((client) => {
      if (client.keyInfo.clientId == currentId || !client.moduleReadys?.setting || client.userInfo.name != currentUserName) return
      void client.remoteQueueSetting.onSettingSyncAction(action).catch(err => {
        client.close(SYNC_CLOSE_CODE.failed)
        console.log(err.message)
      })
    })
  },
}

export default handler
