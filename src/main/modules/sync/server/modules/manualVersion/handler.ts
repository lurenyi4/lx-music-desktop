import { SYNC_CLOSE_CODE } from '@common/constants_sync'
import { handleRemoteManualVersionAction } from '@main/modules/sync/manualVersionEvent'

const handler: LX.Sync.ServerSyncHandlerManualVersionActions<LX.Sync.Server.Socket> = {
  async onManualVersionSyncAction(socket, action) {
    if (!socket.moduleReadys.manualVersion) return
    await handleRemoteManualVersionAction(action)
    const currentUserName = socket.userInfo.name
    const currentId = socket.keyInfo.clientId
    socket.broadcast((client) => {
      if (client.keyInfo.clientId == currentId || !client.moduleReadys?.manualVersion || client.userInfo.name != currentUserName) return
      void client.remoteQueueManualVersion.onManualVersionSyncAction(action).catch(err => {
        client.close(SYNC_CLOSE_CODE.failed)
        console.log(err.message)
      })
    })
  },
}

export default handler
