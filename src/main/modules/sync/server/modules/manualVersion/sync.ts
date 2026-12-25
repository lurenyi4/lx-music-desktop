import { SYNC_CLOSE_CODE } from '@common/constants_sync'
import { mergeManualVersionPrefsPayloads } from '@common/utils/musicVersion'
import { toMD5 } from '@common/utils/nodejs'
import { getLocalManualVersionData, setLocalManualVersionData } from '@main/modules/sync/manualVersionEvent'

let syncingId: string | null = null
const wait = async(time = 1000) => await new Promise((resolve) => setTimeout(resolve, time))

const broadcastMerge = async(
  socket: LX.Sync.Server.Socket,
  data: LX.Sync.ManualVersion.SyncData,
  excludeIds: string[] = [],
) => {
  const action: LX.Sync.ManualVersion.ActionManualVersion = { action: 'manual_version_merge', data }
  const tasks: Array<Promise<void>> = []
  socket.broadcast((client) => {
    if (excludeIds.includes(client.keyInfo.clientId) || client.userInfo?.name != socket.userInfo.name || !client.moduleReadys?.manualVersion) return
    tasks.push(client.remoteQueueManualVersion.onManualVersionSyncAction(action).catch(err => {
      client.close(SYNC_CLOSE_CODE.failed)
      console.log(err.message)
    }))
  })
  if (tasks.length) await Promise.all(tasks)
}

const syncManualVersion = async(socket: LX.Sync.Server.Socket) => {
  if (!socket.feature.manualVersion) throw new Error('manualVersion feature options not available')
  const [remoteMd5, localData] = await Promise.all([
    socket.remoteQueueManualVersion.manual_version_sync_get_md5(),
    getLocalManualVersionData(),
  ])
  const localMd5 = toMD5(JSON.stringify(localData))
  if (remoteMd5 === localMd5) return

  const remoteData = await socket.remoteQueueManualVersion.manual_version_sync_get_data()
  const { payload: merged, changed } = mergeManualVersionPrefsPayloads(localData, remoteData)
  const mergedMd5 = toMD5(JSON.stringify(merged))

  if (changed || mergedMd5 !== localMd5) {
    await setLocalManualVersionData(merged)
    await broadcastMerge(socket, merged, [socket.keyInfo.clientId])
  }
  if (mergedMd5 !== remoteMd5) {
    await socket.remoteQueueManualVersion.manual_version_sync_set_data(merged)
  }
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
  await syncManualVersion(socket).then(async() => {
    await socket.remoteQueueManualVersion.manual_version_sync_finished()
    socket.moduleReadys.manualVersion = true
  }).finally(() => {
    syncingId = null
  })
}
