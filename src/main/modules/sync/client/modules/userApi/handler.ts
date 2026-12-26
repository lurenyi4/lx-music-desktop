import { toMD5 } from '@common/utils/nodejs'
import { getLocalUserApiData, handleRemoteUserApiAction, setLocalUserApiData } from '@main/modules/sync/userApiEvent'
import log from '@main/modules/sync/log'
import { registerEvent, unregisterEvent } from './localEvent'

const logInfo = (eventName: string) => {
  log.info(`[${eventName}]${eventName.replace('userApi:sync:', '').replace(/_/g, ' ')}`)
}

const handler: LX.Sync.ClientSyncHandlerUserApiActions<LX.Sync.Client.Socket> = {
  async onUserApiSyncAction(socket, action) {
    if (!socket.moduleReadys?.userApi) return
    await handleRemoteUserApiAction(action)
  },

  async user_api_sync_get_md5() {
    logInfo('userApi:sync:user_api_sync_get_md5')
    return toMD5(JSON.stringify(await getLocalUserApiData()))
  },

  async user_api_sync_get_data() {
    logInfo('userApi:sync:user_api_sync_get_data')
    return getLocalUserApiData()
  },

  async user_api_sync_set_data(socket, data) {
    logInfo('userApi:sync:user_api_sync_set_data')
    await setLocalUserApiData(data)
  },

  async user_api_sync_finished(socket) {
    logInfo('userApi:sync:finished')
    socket.moduleReadys.userApi = true
    registerEvent(socket)
    socket.onClose(() => {
      unregisterEvent()
    })
  },
}

export default handler
