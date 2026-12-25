import { toMD5 } from '@common/utils/nodejs'
import { getLocalSettingData, handleRemoteSettingAction, setLocalSettingData } from '@main/modules/sync/settingEvent'
import log from '@main/modules/sync/log'
import { registerEvent, unregisterEvent } from './localEvent'

const logInfo = (eventName: string) => {
  log.info(`[${eventName}]${eventName.replace('setting:sync:', '').replace(/_/g, ' ')}`)
}

const handler: LX.Sync.ClientSyncHandlerSettingActions<LX.Sync.Client.Socket> = {
  async onSettingSyncAction(socket, action) {
    if (!socket.moduleReadys?.setting) return
    await handleRemoteSettingAction(action)
  },

  async setting_sync_get_md5() {
    logInfo('setting:sync:setting_sync_get_md5')
    return toMD5(JSON.stringify(await getLocalSettingData()))
  },

  async setting_sync_get_data() {
    logInfo('setting:sync:setting_sync_get_data')
    return getLocalSettingData()
  },

  async setting_sync_set_data(socket, data) {
    logInfo('setting:sync:setting_sync_set_data')
    await setLocalSettingData(data)
  },

  async setting_sync_finished(socket) {
    logInfo('setting:sync:finished')
    socket.moduleReadys.setting = true
    registerEvent(socket)
    socket.onClose(() => {
      unregisterEvent()
    })
  },
}

export default handler
