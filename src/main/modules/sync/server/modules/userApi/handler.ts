import { SYNC_CLOSE_CODE } from '@common/constants_sync'
import { handleRemoteUserApiAction } from '@main/modules/sync/userApiEvent'

const handler: LX.Sync.ServerSyncHandlerUserApiActions<LX.Sync.Server.Socket> = {
  async onUserApiSyncAction(socket, action) {
    if (!socket.moduleReadys.userApi) return
    await handleRemoteUserApiAction(action)
    const currentUserName = socket.userInfo.name
    const currentId = socket.keyInfo.clientId
    socket.broadcast((client) => {
      if (client.keyInfo.clientId == currentId || !client.moduleReadys?.userApi || client.userInfo.name != currentUserName) return
      void client.remoteQueueUserApi.onUserApiSyncAction(action).catch(err => {
        client.close(SYNC_CLOSE_CODE.failed)
        console.log(err.message)
      })
    })
  },
}

export default handler
