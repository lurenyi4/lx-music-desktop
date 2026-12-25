import { toMD5 } from '@common/utils/nodejs'
import { getLocalSettingData } from '@main/modules/sync/settingEvent'

let syncingId: string | null = null
const wait = async(time = 1000) => await new Promise((resolve) => setTimeout(resolve, time))

const syncSetting = async(socket: LX.Sync.Server.Socket) => {
  if (!socket.feature.setting) throw new Error('setting feature options not available')
  const [remoteMd5, localData] = await Promise.all([
    socket.remoteQueueSetting.setting_sync_get_md5(),
    getLocalSettingData(),
  ])
  const localMd5 = toMD5(JSON.stringify(localData))
  if (remoteMd5 === localMd5) return

  await socket.remoteQueueSetting.setting_sync_set_data(localData)
}

export const sync = async(socket: LX.Sync.Server.Socket) => {
  let disconnected = false
  socket.onClose(() => {
    disconnected = true
    if (syncingId == socket.keyInfo.clientId) syncingId = null
  })

  while (true) {
    if (disconnected) throw new Error('disconnected')
    if (!syncingId) break
    await wait()
  }

  syncingId = socket.keyInfo.clientId
  await syncSetting(socket).then(async() => {
    await socket.remoteQueueSetting.setting_sync_finished()
    socket.moduleReadys.setting = true
  }).finally(() => {
    syncingId = null
  })
}
