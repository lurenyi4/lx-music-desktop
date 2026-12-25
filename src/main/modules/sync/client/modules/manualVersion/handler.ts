import { toMD5 } from '@common/utils/nodejs'
import { getLocalManualVersionData, handleRemoteManualVersionAction, setLocalManualVersionData } from '@main/modules/sync/manualVersionEvent'
import log from '@main/modules/sync/log'
import { registerEvent, unregisterEvent } from './localEvent'

const logInfo = (eventName: string) => {
  log.info(`[${eventName}]${eventName.replace('manualVersion:sync:', '').replace(/_/g, ' ')}`)
}

const handler: LX.Sync.ClientSyncHandlerManualVersionActions<LX.Sync.Client.Socket> = {
  async onManualVersionSyncAction(socket, action) {
    if (!socket.moduleReadys?.manualVersion) return
    await handleRemoteManualVersionAction(action)
  },

  async manual_version_sync_get_md5() {
    logInfo('manualVersion:sync:manual_version_sync_get_md5')
    return toMD5(JSON.stringify(await getLocalManualVersionData()))
  },

  async manual_version_sync_get_data() {
    logInfo('manualVersion:sync:manual_version_sync_get_data')
    return getLocalManualVersionData()
  },

  async manual_version_sync_set_data(socket, data) {
    logInfo('manualVersion:sync:manual_version_sync_set_data')
    await setLocalManualVersionData(data)
  },

  async manual_version_sync_finished(socket) {
    logInfo('manualVersion:sync:finished')
    socket.moduleReadys.manualVersion = true
    registerEvent(socket)
    socket.onClose(() => {
      unregisterEvent()
    })
  },
}

export default handler
